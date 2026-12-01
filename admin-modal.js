/**
 * Admin Modal & Input Module (Stage 2: KEI 평가지침, 계약정보, species.json, 엑셀 출력 연동)
 */

class AdminModalManager {
  constructor(dataStore, mapCtrl, branchMgr, analyticsMgr) {
    this.ds = dataStore;
    this.mapCtrl = mapCtrl;
    this.branchMgr = branchMgr;
    this.analyticsMgr = analyticsMgr;
    this.isPickingLocation = false;
    this.locationPickTarget = 'project'; // 'project' | 'activity'
    this.selectedPhotos = []; // Max 5 compressed WebP photos with phase ('before'|'during'|'after')
    this.editingProjectId = null;
  }

  init() {
    this.renderProjectSpeciesCheckboxes();
    this.bindButtons();
    this.bindFormEvents();
    this.bindPhotoUploader();
    this.bindYearRollover();
    this.renderLegacyV5Banner();
  }

  /**
   * data/species.json 기반으로 사업 모달의 대상종 체크박스 동적 생성
   * - 분류군 및 구분(고시 교란종 / 기타 제거대상 / 확인 필요) 표시
   * - 가시대나무는 숨기지 않고 '확인 필요' 배지와 함께 표시
   */
  renderProjectSpeciesCheckboxes() {
    const container = document.getElementById('proj-species-dynamic-container');
    if (!container) return;

    const list = (this.ds.species || []).filter(s => s.category !== '묶음 기록');
    if (list.length === 0) {
      container.innerHTML = '<div style="font-size:0.74rem; color:#94a3b8;">종 목록(data/species.json)을 불러오는 중입니다.</div>';
      return;
    }

    const groups = [
      { title: '🌿 식물 (고시 교란종)', filter: s => s.taxon === '식물' && s.category === '고시 교란종' },
      { title: '🐟 어류 · 🐢 양서류·파충류 · 🦞 갑각류 · 🦫 포유류 (고시 교란종)', filter: s => s.taxon !== '식물' && s.taxon !== '곤충류' && s.category === '고시 교란종' },
      { title: '🪲 곤충류 (고시 교란종)', filter: s => s.taxon === '곤충류' && s.category === '고시 교란종' },
      { title: '📌 기타 제거대상 및 확인 필요', filter: s => s.category === '기타 제거대상' || s.category === '확인 필요' }
    ];

    container.innerHTML = groups.map((g, gi) => {
      const items = list.filter(g.filter);
      if (items.length === 0) return '';
      return `
        <div class="species-cat-title" style="${gi > 0 ? 'margin-top:8px;' : ''}">${g.title}</div>
        <div class="species-checkbox-grid">
          ${items.map(sp => {
            let tag = '';
            if (sp.category === '확인 필요') {
              tag = ' <span class="needs-check-badge" style="font-size:0.6rem; padding:0 4px;">확인 필요</span>';
            } else if (sp.category === '기타 제거대상') {
              tag = ' <span style="font-size:0.6rem; color:#94a3b8;">(기타)</span>';
            }
            return `<label><input type="checkbox" name="proj-species" value="${sp.name}"> ${sp.name}${tag}</label>`;
          }).join('')}
        </div>
      `;
    }).join('');
  }

  /**
   * 작업일지 종별 실적 드롭다운 HTML 생성 (묶음 기록 포함)
   */
  buildSpeciesSelectOptionsHtml(selectedName = '') {
    const all = this.ds.species || [];
    const grouped = [
      { label: '고시 교란종 (식물)', items: all.filter(s => s.category === '고시 교란종' && s.taxon === '식물') },
      { label: '고시 교란종 (동물)', items: all.filter(s => s.category === '고시 교란종' && s.taxon !== '식물') },
      { label: '기타 제거대상', items: all.filter(s => s.category === '기타 제거대상') },
      { label: '확인 필요', items: all.filter(s => s.category === '확인 필요') },
      { label: '묶음 기록 (기존 일지)', items: all.filter(s => s.category === '묶음 기록') }
    ];

    let html = '<option value="">대상종 선택...</option>';
    grouped.forEach(g => {
      if (g.items.length === 0) return;
      html += `<optgroup label="${g.label}">`;
      g.items.forEach(sp => {
        const suffix = sp.category === '확인 필요' ? ' [확인 필요]' : (sp.unit_type === '개체수·kg' ? ' (동물)' : '');
        const sel = sp.name === selectedName ? 'selected' : '';
        html += `<option value="${sp.name}" data-unit="${sp.unit_type}" ${sel}>${sp.name}${suffix}</option>`;
      });
      html += '</optgroup>';
    });
    return html;
  }

  addActivitySpeciesRow(initialSpecies = '', initialKg = '', initialCount = '') {
    const container = document.getElementById('act-species-rows-container');
    if (!container) return;

    const row = document.createElement('div');
    row.className = 'act-species-row';
    row.innerHTML = `
      <select class="form-input act-sp-select" style="flex: 1.5; height: 34px; font-size: 0.76rem;">
        ${this.buildSpeciesSelectOptionsHtml(initialSpecies)}
      </select>
      <input type="number" min="0" step="0.1" class="form-input act-sp-kg" style="width: 96px; height: 34px; font-size: 0.76rem;" placeholder="수거량(kg)" value="${initialKg}">
      <input type="number" min="0" step="1" class="form-input act-sp-count" style="width: 96px; height: 34px; font-size: 0.76rem;" placeholder="개체수(동물)" value="${initialCount}">
      <button type="button" class="btn-tactical secondary act-sp-remove" style="padding: 4px 8px; height: 34px; color: #f87171;" title="행 삭제">&times;</button>
    `;

    const selEl = row.querySelector('.act-sp-select');
    const kgEl = row.querySelector('.act-sp-kg');
    const cntEl = row.querySelector('.act-sp-count');
    const rmBtn = row.querySelector('.act-sp-remove');

    const updateAnimalFieldState = () => {
      const spName = selEl.value;
      const isAnimal = this.ds.isAnimalSpecies(spName);
      cntEl.placeholder = isAnimal ? '개체수(마리)*' : '개체수(선택)';
      cntEl.style.borderColor = isAnimal ? 'rgba(251, 191, 36, 0.55)' : '';
    };

    selEl.addEventListener('change', () => {
      updateAnimalFieldState();
      this.updateActivityHarvestPreview();
    });
    kgEl.addEventListener('input', () => this.updateActivityHarvestPreview());
    rmBtn.addEventListener('click', () => {
      row.remove();
      this.updateActivityHarvestPreview();
    });

    updateAnimalFieldState();
    container.appendChild(row);
    this.updateActivityHarvestPreview();
  }

  updateActivityHarvestPreview() {
    const previewEl = document.getElementById('act-total-harvest-preview');
    if (!previewEl) return;
    let total = 0;
    document.querySelectorAll('#act-species-rows-container .act-sp-kg').forEach(inp => {
      const val = parseFloat(inp.value);
      if (!isNaN(val) && val > 0) total += val;
    });
    previewEl.textContent = total.toLocaleString();
  }

  renderLegacyV5Banner() {
    const banner = document.getElementById('legacy-v5-banner');
    const countSpan = document.getElementById('legacy-v5-count');
    if (!banner || !countSpan) return;

    const count = this.ds.getLegacyV5Count();
    if (count > 0) {
      countSpan.textContent = count;
      banner.style.display = 'flex';
    } else {
      banner.style.display = 'none';
    }
  }

  openLegacyV5Modal() {
    const modal = document.getElementById('modal-legacy-v5');
    if (!modal) return;
    this.renderLegacyV5ModalList();
    modal.classList.add('active');
  }

  renderLegacyV5ModalList() {
    const container = document.getElementById('legacy-v5-list-container');
    if (!container) return;

    const projs = this.ds.legacyV5Candidates.projects || [];
    const acts = this.ds.legacyV5Candidates.activities || [];

    if (projs.length === 0 && acts.length === 0) {
      container.innerHTML = `
        <div style="text-align:center; padding: 24px; color: #94a3b8; font-size: 0.8rem;">
          가져올 이전 로컬 자료(v5)가 남아 있지 않습니다.
        </div>
      `;
      this.renderLegacyV5Banner();
      return;
    }

    let html = '';
    if (projs.length > 0) {
      html += `<div style="font-size:0.78rem; font-weight:700; color:#38bdf8; margin-bottom:6px;">📁 이전 로컬 사업 (${projs.length}건)</div>`;
      html += projs.map(p => `
        <div class="legacy-item-row">
          <div style="flex:1; min-width:0;">
            <div style="font-size:0.8rem; font-weight:700; color:#f8fafc;">${p.title || p.id}</div>
            <div style="font-size:0.71rem; color:#94a3b8;">${p.branch_name || p.branch_id || ''} · ID: ${p.id}</div>
          </div>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn-tactical emerald" style="padding:4px 8px; font-size:0.72rem;" onclick="window.adminModal.handleImportLegacyV5('projects', '${p.id}')">가져오기</button>
            <button type="button" class="btn-tactical secondary" style="padding:4px 8px; font-size:0.72rem;" onclick="window.adminModal.handleDismissLegacyV5('projects', '${p.id}')">제외</button>
          </div>
        </div>
      `).join('');
    }

    if (acts.length > 0) {
      html += `<div style="font-size:0.78rem; font-weight:700; color:#34d399; margin:12px 0 6px;">📋 이전 로컬 작업일지 (${acts.length}건)</div>`;
      html += acts.map(a => `
        <div class="legacy-item-row ${a.deleted ? 'is-deleted' : ''}">
          <div style="flex:1; min-width:0;">
            <div style="font-size:0.78rem; font-weight:700; color:#f8fafc;">
              ${a.date || '일자 미상'} · ${a.project_title || a.project_id || a.id}
              ${a.deleted ? '<span class="needs-check-badge" style="margin-left:6px;">deleted: true (구 필터 대상)</span>' : ''}
            </div>
            <div style="font-size:0.71rem; color:#94a3b8;">
              ${a.work_type || ''} · 면적 ${a.area_m2 ?? '미입력'}㎡ · 수거 ${a.harvest_kg ?? '미입력'}kg · ID: ${a.id}
            </div>
          </div>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn-tactical emerald" style="padding:4px 8px; font-size:0.72rem;" onclick="window.adminModal.handleImportLegacyV5('activities', '${a.id}')">가져오기</button>
            <button type="button" class="btn-tactical secondary" style="padding:4px 8px; font-size:0.72rem;" onclick="window.adminModal.handleDismissLegacyV5('activities', '${a.id}')">제외</button>
          </div>
        </div>
      `).join('');
    }

    container.innerHTML = html;
    this.renderLegacyV5Banner();
  }

  handleImportLegacyV5(type, id) {
    if (type === 'projects') {
      const item = this.ds.importLegacyV5Project(id);
      if (item) this.showToast(`✅ 이전 로컬 사업 '${item.title || id}'을(를) 가져왔습니다.`);
    } else if (type === 'activities') {
      const item = this.ds.importLegacyV5Activity(id);
      if (item) {
        const msg = item.deleted
          ? `ℹ️ '${id}' 항목을 deleted: true 상태로 가져왔습니다 (집계 제외).`
          : `✅ 이전 로컬 작업일지 '${item.date || id}'을(를) 가져와 자동 합산했습니다.`;
        this.showToast(msg);
      }
    }
    this.refreshAllUI();
    this.renderLegacyV5ModalList();
  }

  handleDismissLegacyV5(type, id) {
    this.ds.dismissLegacyV5Item(type, id);
    this.renderLegacyV5ModalList();
    this.showToast(`ℹ️ '${id}' 항목을 가져오기 목록에서 제외했습니다 (원본 v5 키는 유지됨).`);
  }

  openImportJsonModal() {
    const modal = document.getElementById('modal-import-json');
    if (!modal) return;
    this.pendingImportAnalysis = null;
    const fileInp = document.getElementById('import-json-file-input');
    if (fileInp) fileInp.value = '';
    const previewBox = document.getElementById('import-json-preview-box');
    if (previewBox) previewBox.style.display = 'none';
    const applyBtn = document.getElementById('btn-apply-import-json');
    if (applyBtn) applyBtn.disabled = true;
    modal.classList.add('active');
  }

  handleImportJsonFileSelected(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(e.target.result);
        const analysis = this.ds.analyzeJsonBackupImport(parsed);
        this.pendingImportAnalysis = analysis;

        const previewBox = document.getElementById('import-json-preview-box');
        const summaryEl = document.getElementById('import-json-summary');
        const listEl = document.getElementById('import-json-conflicts-list');
        const applyBtn = document.getElementById('btn-apply-import-json');

        if (previewBox) previewBox.style.display = 'block';
        if (summaryEl) {
          summaryEl.textContent =
            `신규 사업 ${analysis.newProjects.length}건 · 신규 작업일지 ${analysis.newActivities.length}건 · 충돌 ${analysis.conflicts.length}건 · 동일(건너뜀) ${analysis.unchangedCount}건`;
        }

        if (listEl) {
          if (analysis.conflicts.length === 0) {
            listEl.innerHTML = `<div style="font-size:0.75rem; color:#34d399; padding:8px; background:rgba(16,185,129,0.08); border-radius:6px;">충돌 항목이 없습니다. 바로 병합 적용할 수 있습니다.</div>`;
          } else {
            listEl.innerHTML = analysis.conflicts.map(c => {
              const key = `${c.type}:${c.id}`;
              const typeBadge = c.type === 'project' ? '사업' : '작업일지';
              return `
                <div class="legacy-item-row">
                  <div style="flex:1; min-width:0;">
                    <div style="font-size:0.77rem; font-weight:700; color:#f8fafc;">[${typeBadge}] ${c.label}</div>
                    <div style="font-size:0.69rem; color:#94a3b8;">
                      현재 수정일: ${c.existingUpdatedAt} / 파일 수정일: ${c.incomingUpdatedAt}
                    </div>
                  </div>
                  <select class="form-input import-conflict-select" data-conflict-key="${key}" style="width:135px; height:30px; font-size:0.72rem;">
                    <option value="incoming" ${c.recommended === 'incoming' ? 'selected' : ''}>가져온 파일 적용${c.recommended === 'incoming' ? ' (최신)' : ''}</option>
                    <option value="existing" ${c.recommended === 'existing' ? 'selected' : ''}>현재 자료 유지${c.recommended === 'existing' ? ' (최신)' : ''}</option>
                  </select>
                </div>
              `;
            }).join('');
          }
        }

        if (applyBtn) {
          applyBtn.disabled = (analysis.newProjects.length === 0 && analysis.newActivities.length === 0 && analysis.conflicts.length === 0);
        }
      } catch (err) {
        alert('JSON 파일을 읽는 중 오류가 발생했습니다: ' + err.message);
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  handleApplyImportJson() {
    if (!this.pendingImportAnalysis) return;
    const resolutions = {};
    document.querySelectorAll('#import-json-conflicts-list .import-conflict-select').forEach(sel => {
      resolutions[sel.dataset.conflictKey] = sel.value;
    });

    const result = this.ds.applyJsonBackupImport(this.pendingImportAnalysis, resolutions);
    this.pendingImportAnalysis = null;
    this.refreshAllUI();
    this.closeAllModals();
    this.showToast(
      `✅ 병합 완료: 신규 사업 +${result.addedProjects}건, 신규 일지 +${result.addedActivities}건, 충돌 반영 ${result.updatedConflicts}건 (유지 ${result.keptConflicts}건)`
    );
  }

  openExcelModal() {
    const modal = document.getElementById('modal-excel-export');
    if (!modal) return;

    const projSelect = document.getElementById('excel-project-select');
    if (projSelect) {
      projSelect.innerHTML = this.ds.projects.map(p =>
        `<option value="${p.id}">[${p.branch_name || ''}] ${p.title}</option>`
      ).join('');
    }

    const monthSelect = document.getElementById('excel-month-select');
    if (monthSelect) {
      const months = Array.from(new Set(
        this.ds.getActiveActivities()
          .map(a => (a.date || '').slice(0, 7))
          .filter(m => /^\d{4}-\d{2}$/.test(m))
      )).sort();
      monthSelect.innerHTML = `<option value="all">전체 기간</option>` +
        months.map(m => `<option value="${m}">${m}</option>`).join('');
    }

    modal.classList.add('active');
  }

  bindButtons() {
    const btnNewProj = document.getElementById('btn-open-new-project-modal');
    if (btnNewProj) btnNewProj.addEventListener('click', () => this.openNewProjectModal());

    const btnNewAct = document.getElementById('btn-open-activity-modal');
    if (btnNewAct) btnNewAct.addEventListener('click', () => this.openActivityModal());

    const btnExcel = document.getElementById('btn-open-excel-modal');
    if (btnExcel) btnExcel.addEventListener('click', () => this.openExcelModal());

    const btnExport = document.getElementById('btn-export-json');
    if (btnExport) {
      btnExport.addEventListener('click', () => {
        const yearSelect = document.getElementById('year-dropdown-select');
        const yr = yearSelect ? yearSelect.value : '2026';
        this.ds.exportDataJson(yr);
        this.showToast('✅ 전체 사업 및 일지 데이터가 JSON 백업 파일로 다운로드되었습니다.');
      });
    }

    const btnImportJson = document.getElementById('btn-open-import-json-modal');
    if (btnImportJson) {
      btnImportJson.addEventListener('click', () => this.openImportJsonModal());
    }

    const importFileInput = document.getElementById('import-json-file-input');
    if (importFileInput) {
      importFileInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) this.handleImportJsonFileSelected(file);
      });
    }

    const btnApplyImport = document.getElementById('btn-apply-import-json');
    if (btnApplyImport) {
      btnApplyImport.addEventListener('click', () => this.handleApplyImportJson());
    }

    const btnRollover = document.getElementById('btn-open-rollover-modal');
    if (btnRollover) {
      btnRollover.addEventListener('click', () => {
        const modal = document.getElementById('modal-year-rollover');
        if (modal) modal.classList.add('active');
      });
    }

    // Excel 4 report buttons
    const btnExcelMonthly = document.getElementById('btn-excel-monthly');
    if (btnExcelMonthly) {
      btnExcelMonthly.addEventListener('click', () => {
        if (!window.excelExporter) return;
        const projId = document.getElementById('excel-project-select')?.value;
        const month = document.getElementById('excel-month-select')?.value || 'all';
        if (window.excelExporter.exportMonthlyProjectLog(projId, month)) {
          this.showToast('📊 사업별 월간 작업실적표 엑셀 파일이 다운로드되었습니다.');
        }
      });
    }

    const btnExcelSummary = document.getElementById('btn-excel-project-summary');
    if (btnExcelSummary) {
      btnExcelSummary.addEventListener('click', () => {
        if (!window.excelExporter) return;
        const projId = document.getElementById('excel-project-select')?.value;
        if (window.excelExporter.exportProjectResultSummary(projId)) {
          this.showToast('📊 사업별 결과 요약표 엑셀 파일이 다운로드되었습니다.');
        }
      });
    }

    const btnExcelAnnual = document.getElementById('btn-excel-annual-rollup');
    if (btnExcelAnnual) {
      btnExcelAnnual.addEventListener('click', () => {
        if (!window.excelExporter) return;
        if (window.excelExporter.exportAnnualBranchRollup()) {
          this.showToast('📊 지부별·전국 연간 집계표 엑셀 파일이 다운로드되었습니다.');
        }
      });
    }

    const btnExcelEval = document.getElementById('btn-excel-eval-guideline');
    if (btnExcelEval) {
      btnExcelEval.addEventListener('click', () => {
        if (!window.excelExporter) return;
        if (window.excelExporter.exportEvaluationGuidelineSummary()) {
          this.showToast('📊 평가지침 양식 요약 엑셀 파일이 다운로드되었습니다.');
        }
      });
    }

    // Storage status modal
    const statusPill = document.getElementById('header-live-sync-pill');
    if (statusPill) {
      statusPill.style.cursor = 'pointer';
      statusPill.addEventListener('click', () => {
        const modal = document.getElementById('modal-cloud-sync');
        if (modal) {
          const statProj = document.getElementById('cloud-stat-projects');
          const statAct = document.getElementById('cloud-stat-activities');
          const statTime = document.getElementById('cloud-stat-time');
          if (statProj) statProj.textContent = `${this.ds.projects.length}건`;
          if (statAct) statAct.textContent = `${this.ds.getActiveActivities().length}건`;
          if (statTime) {
            statTime.textContent = (window.cloudSync && window.cloudSync.lastSyncTime)
              ? window.cloudSync.lastSyncTime.toLocaleTimeString('ko-KR')
              : '로컬 저장 모드 (클라우드 미연동)';
          }
          modal.classList.add('active');
        }
      });
    }

    const btnOpenLegacyV5 = document.getElementById('btn-open-legacy-v5-modal');
    if (btnOpenLegacyV5) {
      btnOpenLegacyV5.addEventListener('click', () => this.openLegacyV5Modal());
    }

    const btnForceSync = document.getElementById('btn-force-cloud-sync');
    if (btnForceSync) {
      btnForceSync.addEventListener('click', async () => {
        if (window.cloudSync && window.cloudSync.status === 'connected') {
          btnForceSync.disabled = true;
          btnForceSync.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>클라우드 동기화 전송 중...</span>';
          await window.cloudSync.syncAll(this.ds.projects, this.ds.activities);
          setTimeout(() => {
            btnForceSync.disabled = false;
            btnForceSync.innerHTML = '<i class="fa-solid fa-download"></i> <span>JSON 백업 파일 내보내기 (공유용)</span>';
            this.showToast('✅ 클라우드 DB 일괄 동기화가 완료되었습니다.');
          }, 600);
        } else {
          const yearSelect = document.getElementById('year-dropdown-select');
          const yr = yearSelect ? yearSelect.value : '2026';
          this.ds.exportDataJson(yr);
          this.showToast('💾 로컬 저장 모드입니다. 공유용 JSON 백업 파일을 다운로드했습니다.');
        }
      });
    }

    // Modal Close Buttons
    document.querySelectorAll('.modal-close-btn, .modal-backdrop').forEach(el => {
      el.addEventListener('click', (e) => {
        if (e.target.classList.contains('modal-backdrop') || e.target.classList.contains('modal-close-btn') || e.target.closest('.modal-close-btn')) {
          this.closeAllModals();
        }
      });
    });
  }

  bindFormEvents() {
    const formProj = document.getElementById('form-new-project');
    if (formProj) {
      formProj.addEventListener('submit', (e) => {
        e.preventDefault();
        if (this.editingProjectId) {
          this.handleUpdateProject();
        } else {
          this.handleCreateProject();
        }
      });
    }

    const btnDelProj = document.getElementById('btn-delete-project-modal');
    if (btnDelProj) {
      btnDelProj.addEventListener('click', () => {
        if (this.editingProjectId) {
          this.handleDeleteProject(this.editingProjectId);
        }
      });
    }

    const formAct = document.getElementById('form-new-activity');
    if (formAct) {
      formAct.addEventListener('submit', (e) => {
        e.preventDefault();
        this.handleCreateActivity();
      });
    }

    const actBranchSelect = document.getElementById('act-branch-select');
    if (actBranchSelect) {
      actBranchSelect.addEventListener('change', () => {
        this.populateActivityProjectOptions(actBranchSelect.value);
      });
    }

    const actProjSelect = document.getElementById('act-project-select');
    const actDateInput = document.getElementById('act-date-input');
    const syncAutoRound = () => {
      const pid = actProjSelect ? actProjSelect.value : '';
      const dStr = actDateInput ? actDateInput.value : '';
      const roundInp = document.getElementById('act-round-input');
      if (roundInp && pid) {
        roundInp.value = this.ds.getNextRoundForProject(pid, dStr);
      }
    };
    if (actProjSelect) actProjSelect.addEventListener('change', syncAutoRound);
    if (actDateInput) actDateInput.addEventListener('change', syncAutoRound);

    const btnAddSpRow = document.getElementById('btn-add-species-row');
    if (btnAddSpRow) {
      btnAddSpRow.addEventListener('click', () => this.addActivitySpeciesRow());
    }

    const btnPickLoc = document.getElementById('btn-pick-map-loc');
    if (btnPickLoc) btnPickLoc.addEventListener('click', () => this.startLocationPicker('project'));

    const btnPickActLoc = document.getElementById('btn-pick-act-map-loc');
    if (btnPickActLoc) btnPickActLoc.addEventListener('click', () => this.startLocationPicker('activity'));
  }

  bindPhotoUploader() {
    const dropZone = document.getElementById('photo-drop-zone');
    const fileInput = document.getElementById('act-photos-input');
    if (!dropZone || !fileInput) return;

    dropZone.addEventListener('click', () => fileInput.click());
    dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('dragover'); });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
      if (e.dataTransfer.files && e.dataTransfer.files.length) {
        this.handlePhotoFiles(Array.from(e.dataTransfer.files));
      }
    });
    fileInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length) {
        this.handlePhotoFiles(Array.from(e.target.files));
      }
    });
  }

  async handlePhotoFiles(files) {
    const validImageFiles = files.filter(f => f.type.startsWith('image/'));
    if (validImageFiles.length === 0) return;

    const remainingSlots = 5 - this.selectedPhotos.length;
    if (remainingSlots <= 0) {
      alert('대표 사진은 최대 5장까지만 등록 가능합니다.');
      return;
    }

    const filesToProcess = validImageFiles.slice(0, remainingSlots);
    for (const file of filesToProcess) {
      try {
        const compressed = await this.compressImage(file, 1200, 0.75);
        this.selectedPhotos.push({
          name: file.name,
          dataUrl: compressed.dataUrl,
          sizeKb: compressed.sizeKb,
          originalSizeKb: Math.round(file.size / 1024),
          phase: 'during' // 'before' | 'during' | 'after'
        });
      } catch (err) {
        console.error('Photo compress error:', err);
      }
    }
    this.renderPhotoPreviews();
  }

  compressImage(file, maxDim = 1200, quality = 0.75) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w > h) { h = Math.round((h * maxDim) / w); w = maxDim; }
            else { w = Math.round((w * maxDim) / h); h = maxDim; }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          let dataUrl = canvas.toDataURL('image/webp', quality);
          if (!dataUrl.startsWith('data:image/webp')) {
            dataUrl = canvas.toDataURL('image/jpeg', quality);
          }
          const sizeKb = Math.round((dataUrl.length * 3) / 4 / 1024);
          resolve({ dataUrl, sizeKb });
        };
        img.onerror = reject;
        img.src = e.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  renderPhotoPreviews() {
    const grid = document.getElementById('photo-preview-grid');
    if (!grid) return;

    grid.innerHTML = '';
    this.selectedPhotos.forEach((photo, idx) => {
      const card = document.createElement('div');
      card.className = `photo-preview-card ${idx === 0 ? 'rep' : ''}`;
      card.innerHTML = `
        <img src="${photo.dataUrl}" alt="${photo.name}">
        <span class="photo-preview-badge">${idx === 0 ? '★ 대표' : '#' + (idx + 1)} (${photo.sizeKb}KB)</span>
        <select class="photo-phase-select" title="사진 구분 (작업 전/중/후)">
          <option value="before" ${photo.phase === 'before' ? 'selected' : ''}>작업 전</option>
          <option value="during" ${photo.phase === 'during' ? 'selected' : ''}>작업 중</option>
          <option value="after" ${photo.phase === 'after' ? 'selected' : ''}>작업 후</option>
        </select>
        <button type="button" class="photo-remove-btn" title="삭제">&times;</button>
      `;

      card.querySelector('.photo-phase-select').addEventListener('change', (e) => {
        photo.phase = e.target.value;
      });
      card.querySelector('.photo-remove-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectedPhotos.splice(idx, 1);
        this.renderPhotoPreviews();
      });

      grid.appendChild(card);
    });
  }

  bindYearRollover() {
    const btnBackup = document.getElementById('btn-rollover-backup');
    if (btnBackup) {
      btnBackup.addEventListener('click', () => {
        this.ds.archiveCurrentSeason('2026');
        this.showToast('✅ 2026년도 전체 데이터 백업 파일이 생성되었습니다.');
      });
    }

    const btnReset = document.getElementById('btn-rollover-reset');
    if (btnReset) {
      btnReset.addEventListener('click', () => {
        const confirmed = confirm(
          '⚠️ [2027년도 신규 시즌 시작 및 실적 초기화]\n\n' +
          '1) 9개 지부 및 사업지 기본 좌표·구역 인프라는 100% 보존됩니다.\n' +
          '2) 2026년도 실적은 자동으로 백업 저장됩니다.\n' +
          '3) 회차별 작업일지 및 누적 실적(면적/수거량)이 0으로 초기화됩니다.\n\n' +
          '신규 연도 시즌으로 초기화하시겠습니까?'
        );
        if (confirmed) {
          this.ds.resetForNewSeason('2027');
          this.refreshAllUI();
          this.closeAllModals();
          const yearSelect = document.getElementById('year-dropdown-select');
          if (yearSelect) {
            yearSelect.innerHTML = `
              <option value="2027" selected>📅 2027년도 (진행)</option>
              <option value="2026">📁 2026년도 (아카이브)</option>
              <option value="2025">📁 2025년도 (아카이브)</option>
            `;
          }
          this.showToast('🚀 2027년도 신규 시즌이 시작되었습니다.');
        }
      });
    }

    const yearSelect = document.getElementById('year-dropdown-select');
    if (yearSelect) {
      yearSelect.addEventListener('change', (e) => {
        const selYear = e.target.value;
        if (selYear === '2025' || selYear === '2026') {
          const loaded = this.ds.loadArchivedYear(selYear);
          if (loaded) {
            this.refreshAllUI();
            this.showToast(`📁 ${selYear}년도 아카이브 데이터를 불러왔습니다.`);
          } else {
            this.showToast(`ℹ️ ${selYear}년도 현재 데이터가 표시 중입니다.`);
          }
        } else {
          this.ds.loadInitialData().then(() => {
            this.refreshAllUI();
            this.showToast(`📅 ${selYear}년도 활성 관제 모드로 전환되었습니다.`);
          });
        }
      });
    }
  }

  openNewProjectModal() {
    this.editingProjectId = null;
    const modal = document.getElementById('modal-new-project');
    if (!modal) return;

    this.renderProjectSpeciesCheckboxes();

    const titleEl = document.getElementById('modal-project-title-text');
    if (titleEl) titleEl.innerHTML = '<i class="fa-solid fa-seedling text-cyan"></i> 신규 생태계교란생물 제거사업 등록';
    const submitBtn = document.getElementById('btn-submit-project');
    if (submitBtn) submitBtn.innerHTML = '<i class="fa-solid fa-check"></i> 신규 사업 개설 완료';
    const delBtn = document.getElementById('btn-delete-project-modal');
    if (delBtn) delBtn.style.display = 'none';

    const branchSelect = document.getElementById('proj-branch-select');
    if (branchSelect) {
      const nonHqBranches = this.ds.branches.filter(b => !b.is_hq);
      const curBranch = this.branchMgr.activeBranchId !== 'all' ? this.branchMgr.activeBranchId : 'daejeon-chungnam-sejong';
      branchSelect.innerHTML = nonHqBranches.map(b =>
        `<option value="${b.id}" ${b.id === curBranch ? 'selected' : ''}>${b.name}</option>`
      ).join('');
    }

    document.getElementById('proj-status-select').value = 'ongoing';
    document.getElementById('proj-client-type-select').value = '유역·지방환경청';
    document.getElementById('proj-budget-type-select').value = '';
    document.getElementById('proj-title-input').value = '';
    document.getElementById('proj-client-input').value = '기후부';
    document.getElementById('proj-loc-name-input').value = '';
    document.getElementById('proj-lat-input').value = '';
    document.getElementById('proj-lng-input').value = '';
    document.getElementById('proj-period-start-input').value = '';
    document.getElementById('proj-period-end-input').value = '';
    document.getElementById('proj-contract-date-input').value = '';
    document.getElementById('proj-contract-amount-input').value = '';
    document.getElementById('proj-contract-method-select').value = '';
    document.getElementById('proj-site-area-input').value = '';
    document.getElementById('proj-target-area-input').value = '';
    document.getElementById('proj-target-harvest-input').value = '';
    document.getElementById('proj-target-animal-input').value = '';
    document.getElementById('proj-drone-url-input').value = '';
    const customInput = document.getElementById('proj-custom-species-input');
    if (customInput) customInput.value = '';

    document.querySelectorAll('input[name="proj-species"]').forEach(cb => {
      cb.checked = ['가시박', '환삼덩굴'].includes(cb.value);
    });

    modal.classList.add('active');
  }

  openEditProjectModal(projectId) {
    const project = this.ds.projects.find(p => p.id === projectId);
    if (!project) {
      alert('수정할 사업을 찾을 수 없습니다.');
      return;
    }

    this.editingProjectId = projectId;
    const modal = document.getElementById('modal-new-project');
    if (!modal) return;

    this.renderProjectSpeciesCheckboxes();

    const titleEl = document.getElementById('modal-project-title-text');
    if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-pen-to-square text-cyan"></i> 사업 정보 수정 (${project.title})`;
    const submitBtn = document.getElementById('btn-submit-project');
    if (submitBtn) submitBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> 사업 정보 수정 저장';
    const delBtn = document.getElementById('btn-delete-project-modal');
    if (delBtn) delBtn.style.display = 'inline-flex';

    const branchSelect = document.getElementById('proj-branch-select');
    if (branchSelect) {
      const nonHqBranches = this.ds.branches.filter(b => !b.is_hq);
      branchSelect.innerHTML = nonHqBranches.map(b =>
        `<option value="${b.id}" ${b.id === project.branch_id ? 'selected' : ''}>${b.name}</option>`
      ).join('');
    }

    document.getElementById('proj-status-select').value = project.status || 'ongoing';
    document.getElementById('proj-client-type-select').value = project.client_type || '';
    document.getElementById('proj-budget-type-select').value = project.budget_type || '';
    document.getElementById('proj-title-input').value = project.title || '';
    document.getElementById('proj-client-input').value = project.client || '기후부';
    document.getElementById('proj-loc-name-input').value = project.location_name || '';
    document.getElementById('proj-lat-input').value = project.lat !== undefined ? project.lat : '';
    document.getElementById('proj-lng-input').value = project.lng !== undefined ? project.lng : '';
    document.getElementById('proj-period-start-input').value = /^\d{4}-\d{2}-\d{2}$/.test(project.period_start || '') ? project.period_start : '';
    document.getElementById('proj-period-end-input').value = /^\d{4}-\d{2}-\d{2}$/.test(project.period_end || '') ? project.period_end : '';
    document.getElementById('proj-contract-date-input').value = project.contract_date || '';
    document.getElementById('proj-contract-amount-input').value = project.contract_amount || '';
    document.getElementById('proj-contract-method-select').value = project.contract_method || '';
    document.getElementById('proj-site-area-input').value = project.site_area_m2 || '';
    document.getElementById('proj-target-area-input').value = project.target_area_m2 || '';
    document.getElementById('proj-target-harvest-input').value = project.target_harvest_kg || '';
    document.getElementById('proj-target-animal-input').value = project.target_animal_count || '';
    document.getElementById('proj-drone-url-input').value = project.live_dashboard_url || '';

    const targetSpecies = project.target_species || [];
    const knownSpecies = [];
    document.querySelectorAll('input[name="proj-species"]').forEach(cb => {
      knownSpecies.push(cb.value);
      cb.checked = targetSpecies.includes(cb.value);
    });

    const customList = targetSpecies.filter(s => !knownSpecies.includes(s));
    const customInput = document.getElementById('proj-custom-species-input');
    if (customInput) customInput.value = customList.join(', ');

    modal.classList.add('active');
  }

  handleDeleteProject(projectId) {
    const proj = this.ds.projects.find(p => p.id === projectId);
    if (!proj) return;

    const confirmed = confirm(
      `⚠️ [사업 삭제 확인]\n\n'${proj.title}' (${proj.branch_name}) 사업을 삭제하시겠습니까?\n- 관련 통계가 자동으로 재집계됩니다.`
    );
    if (confirmed) {
      this.ds.deleteProject(projectId);
      this.refreshAllUI();
      this.closeAllModals();
      this.showToast(`🗑️ [${proj.title}] 사업이 삭제되었습니다.`);
    }
  }

  openActivityModal() {
    const modal = document.getElementById('modal-new-activity');
    if (!modal) return;

    this.selectedPhotos = [];
    this.renderPhotoPreviews();

    const branchSelect = document.getElementById('act-branch-select');
    if (branchSelect) {
      const nonHq = this.ds.branches.filter(b => !b.is_hq);
      branchSelect.innerHTML = `
        <option value="" disabled selected>지부를 선택하세요</option>
        ${nonHq.map(b => `<option value="${b.id}">${b.name}</option>`).join('')}
      `;
    }

    const dateInput = document.getElementById('act-date-input');
    if (dateInput) dateInput.value = new Date().toISOString().slice(0, 10);

    document.getElementById('act-round-input').value = '';
    document.getElementById('act-type-input').value = '';
    document.getElementById('act-start-time-input').value = '';
    document.getElementById('act-end-time-input').value = '';
    document.getElementById('act-work-hours-input').value = '';
    document.getElementById('act-worker-input').value = '';
    document.getElementById('act-area-input').value = '';
    document.getElementById('act-source-input').value = '';
    document.getElementById('act-lat-input').value = '';
    document.getElementById('act-lng-input').value = '';
    document.getElementById('act-safety-checked').checked = false;
    document.getElementById('act-bycatch-occurred').checked = false;
    document.getElementById('act-bycatch-action').value = '';
    document.getElementById('act-summary-input').value = '';

    const rowsContainer = document.getElementById('act-species-rows-container');
    if (rowsContainer) {
      rowsContainer.innerHTML = '';
      this.addActivitySpeciesRow();
    }

    const projSelect = document.getElementById('act-project-select');
    if (projSelect) {
      projSelect.innerHTML = `<option value="">지부를 먼저 선택해 주세요</option>`;
    }

    modal.classList.add('active');
  }

  populateActivityProjectOptions(branchId) {
    const projSelect = document.getElementById('act-project-select');
    if (!projSelect) return;

    const branchProjects = this.ds.projects.filter(p => p.branch_id === branchId);
    if (branchProjects.length === 0) {
      projSelect.innerHTML = `<option value="">등록된 사업이 없습니다 (지부 공통 일지)</option>`;
      return;
    }

    projSelect.innerHTML = branchProjects.map(p => `<option value="${p.id}">${p.title}</option>`).join('');
    const dateVal = document.getElementById('act-date-input')?.value || '';
    const roundInp = document.getElementById('act-round-input');
    if (roundInp && branchProjects[0]) {
      roundInp.value = this.ds.getNextRoundForProject(branchProjects[0].id, dateVal);
    }
  }

  closeAllModals() {
    document.querySelectorAll('.modal-overlay').forEach(m => m.classList.remove('active'));
    this.isPickingLocation = false;
    this.editingProjectId = null;
  }

  startLocationPicker(target = 'project') {
    this.locationPickTarget = target;
    const savedEditingId = this.editingProjectId;
    document.querySelectorAll('.modal-overlay').forEach(m => m.classList.remove('active'));
    this.editingProjectId = savedEditingId;
    this.isPickingLocation = true;
    this.showToast('📍 지도 위에서 위치를 클릭해 주세요 (십진수 위도·경도 자동 입력).');

    const map = this.mapCtrl.map;
    const clickHandler = (e) => {
      if (!this.isPickingLocation) return;
      const { lng, lat } = e.lngLat;

      if (this.locationPickTarget === 'activity') {
        const latInput = document.getElementById('act-lat-input');
        const lngInput = document.getElementById('act-lng-input');
        if (latInput) latInput.value = lat.toFixed(6);
        if (lngInput) lngInput.value = lng.toFixed(6);
        this.isPickingLocation = false;
        map.off('click', clickHandler);
        const modal = document.getElementById('modal-new-activity');
        if (modal) modal.classList.add('active');
      } else {
        const latInput = document.getElementById('proj-lat-input');
        const lngInput = document.getElementById('proj-lng-input');
        if (latInput) latInput.value = lat.toFixed(6);
        if (lngInput) lngInput.value = lng.toFixed(6);
        this.isPickingLocation = false;
        map.off('click', clickHandler);
        const modal = document.getElementById('modal-new-project');
        if (modal) modal.classList.add('active');
      }
      this.showToast(`✅ 좌표 설정 완료: ${lat.toFixed(6)}° N, ${lng.toFixed(6)}° E`);
    };

    map.once('click', clickHandler);
  }

  readProjectFormValues(existing = null) {
    const branchId = document.getElementById('proj-branch-select').value;
    const branch = this.ds.branches.find(b => b.id === branchId);
    const title = document.getElementById('proj-title-input').value.trim();
    const client = document.getElementById('proj-client-input').value.trim();
    const clientType = document.getElementById('proj-client-type-select').value;
    const budgetType = document.getElementById('proj-budget-type-select').value;
    const status = document.getElementById('proj-status-select').value || 'ongoing';
    const locName = document.getElementById('proj-loc-name-input').value.trim();
    const latRaw = document.getElementById('proj-lat-input').value.trim();
    const lngRaw = document.getElementById('proj-lng-input').value.trim();
    const lat = latRaw !== '' ? parseFloat(latRaw) : (existing ? existing.lat : (branch ? branch.lat : null));
    const lng = lngRaw !== '' ? parseFloat(lngRaw) : (existing ? existing.lng : (branch ? branch.lng : null));

    if (latRaw !== '' && (isNaN(lat) || lat < 33 || lat > 39)) {
      alert('위도는 33 ~ 39 범위의 십진수여야 합니다.');
      return null;
    }
    if (lngRaw !== '' && (isNaN(lng) || lng < 124 || lng > 132)) {
      alert('경도는 124 ~ 132 범위의 십진수여야 합니다.');
      return null;
    }

    const periodStart = document.getElementById('proj-period-start-input').value || (existing ? existing.period_start : '');
    const periodEnd = document.getElementById('proj-period-end-input').value || (existing ? existing.period_end : '');
    const contractDate = document.getElementById('proj-contract-date-input').value || '';
    const contractAmountRaw = document.getElementById('proj-contract-amount-input').value.trim();
    const contractAmount = contractAmountRaw !== '' ? Number(contractAmountRaw) : null;
    const contractMethod = document.getElementById('proj-contract-method-select').value || '';
    const siteAreaRaw = document.getElementById('proj-site-area-input').value.trim();
    const siteArea = siteAreaRaw !== '' ? Number(siteAreaRaw) : null;
    const targetAreaRaw = document.getElementById('proj-target-area-input').value.trim();
    const targetArea = targetAreaRaw !== '' ? Number(targetAreaRaw) : null;
    const targetHarvestRaw = document.getElementById('proj-target-harvest-input').value.trim();
    const targetHarvest = targetHarvestRaw !== '' ? Number(targetHarvestRaw) : null;
    const targetAnimalRaw = document.getElementById('proj-target-animal-input').value.trim();
    const targetAnimal = targetAnimalRaw !== '' ? Number(targetAnimalRaw) : null;
    const droneUrl = document.getElementById('proj-drone-url-input').value.trim();

    const species = [];
    document.querySelectorAll('input[name="proj-species"]:checked').forEach(cb => species.push(cb.value));
    const customSpeciesInput = document.getElementById('proj-custom-species-input');
    if (customSpeciesInput && customSpeciesInput.value.trim()) {
      species.push(...customSpeciesInput.value.split(',').map(s => s.trim()).filter(Boolean));
    }

    if (!title) {
      alert('사업명을 입력해 주세요.');
      return null;
    }

    return {
      branch_id: branchId,
      branch_name: branch ? branch.name : (existing ? existing.branch_name : ''),
      title,
      client: client || '기후부',
      client_type: clientType,
      budget_type: budgetType,
      organizer: `(사)야생생물관리협회 ${branch ? branch.short_name : ''}`,
      status,
      target_species: species.length ? species : ['가시박'],
      location_name: locName || (existing ? existing.location_name : `${branch ? branch.short_name : ''} 관할 구역`),
      lat,
      lng,
      period_start: periodStart,
      period_end: periodEnd,
      contract_date: contractDate,
      contract_amount: contractAmount,
      contract_method: contractMethod,
      contract_method_needs_check: !contractMethod && Boolean(contractAmount),
      budget_type_needs_check: !budgetType,
      site_area_m2: siteArea,
      target_area_m2: targetArea,
      target_harvest_kg: targetHarvest,
      target_animal_count: targetAnimal,
      live_dashboard_url: droneUrl || ''
    };
  }

  handleCreateProject() {
    const vals = this.readProjectFormValues(null);
    if (!vals) return;

    const newProject = Object.assign({
      zoom: 16.0,
      status_label: '',
      drone_flights: 0,
      features: ['정기 현장 작업일지 연동', '실적 자동 합산'],
      desc: `${vals.branch_name} 주관 ${vals.title}`
    }, vals);

    this.ds.addProject(newProject);
    this.refreshAllUI();
    this.closeAllModals();

    this.branchMgr.setBranchFilter(newProject.branch_id);
    this.mapCtrl.flyToProject(newProject.id);
    this.showToast(`🎉 [${newProject.title}] 사업이 등록되었습니다.`);
  }

  handleUpdateProject() {
    if (!this.editingProjectId) return;
    const existing = this.ds.projects.find(p => p.id === this.editingProjectId);
    if (!existing) return;

    const vals = this.readProjectFormValues(existing);
    if (!vals) return;

    const updatedProject = Object.assign({}, existing, vals);
    this.ds.updateProject(updatedProject);
    this.refreshAllUI();
    this.closeAllModals();

    this.branchMgr.setBranchFilter(updatedProject.branch_id);
    this.mapCtrl.flyToProject(updatedProject.id);
    this.showToast(`✨ [${updatedProject.title}] 사업 정보가 수정되었습니다.`);
  }

  handleCreateActivity() {
    const branchId = document.getElementById('act-branch-select').value;
    const branch = this.ds.branches.find(b => b.id === branchId);
    const projId = document.getElementById('act-project-select').value;
    const proj = this.ds.projects.find(p => p.id === projId);

    const date = document.getElementById('act-date-input').value;
    const roundRaw = document.getElementById('act-round-input').value.trim();
    const round = roundRaw ? parseInt(roundRaw, 10) : this.ds.getNextRoundForProject(projId, date);
    const workType = document.getElementById('act-type-input').value.trim() || '현장 방제작업';
    const startTime = document.getElementById('act-start-time-input').value || '';
    const endTime = document.getElementById('act-end-time-input').value || '';
    const workHoursRaw = document.getElementById('act-work-hours-input').value.trim();
    const workHours = workHoursRaw !== '' ? parseFloat(workHoursRaw) : null;
    const workers = parseInt(document.getElementById('act-worker-input').value, 10);
    const areaRaw = document.getElementById('act-area-input').value.trim();
    const areaVal = areaRaw !== '' ? parseFloat(areaRaw) : null;
    const source = document.getElementById('act-source-input').value.trim() || '현장 직접 입력';
    const latRaw = document.getElementById('act-lat-input').value.trim();
    const lngRaw = document.getElementById('act-lng-input').value.trim();
    const latVal = latRaw !== '' ? parseFloat(latRaw) : null;
    const lngVal = lngRaw !== '' ? parseFloat(lngRaw) : null;
    const safetyChecked = document.getElementById('act-safety-checked').checked;
    const bycatchOccurred = document.getElementById('act-bycatch-occurred').checked;
    const bycatchAction = document.getElementById('act-bycatch-action').value.trim();
    const summary = document.getElementById('act-summary-input').value.trim();

    // Collect species_results rows
    const speciesResults = [];
    document.querySelectorAll('#act-species-rows-container .act-species-row').forEach(row => {
      const spName = row.querySelector('.act-sp-select')?.value || '';
      const kgRaw = row.querySelector('.act-sp-kg')?.value.trim() || '';
      const cntRaw = row.querySelector('.act-sp-count')?.value.trim() || '';
      if (spName) {
        speciesResults.push({
          species: spName,
          kg: kgRaw !== '' ? parseFloat(kgRaw) : 0,
          count: cntRaw !== '' ? parseInt(cntRaw, 10) : null
        });
      }
    });

    const harvestSum = speciesResults.reduce((acc, r) => acc + (Number(r.kg) || 0), 0);

    const draft = {
      branch_id: branchId,
      branch_name: branch ? branch.name : '지부',
      project_id: projId,
      project_title: proj ? proj.title : '생태계교란생물 제거사업',
      round,
      date,
      start_time: startTime,
      end_time: endTime,
      work_hours: workHours,
      work_type: workType,
      worker_count: workers,
      area_m2: areaVal,
      species_results: speciesResults,
      harvest_kg: harvestSum,
      lat: latVal,
      lng: lngVal,
      safety_checked: safetyChecked,
      bycatch_occurred: bycatchOccurred,
      bycatch_action: bycatchAction,
      location: proj ? proj.location_name : `${branch ? branch.short_name : ''} 관할 사업구역`,
      summary: summary || `${round}차 ${workType} 완료 (인원 ${workers}명${areaVal !== null ? `, 면적 ${areaVal.toLocaleString()}㎡` : ''}, 수거 ${harvestSum.toLocaleString()}kg)`,
      note: bycatchOccurred && bycatchAction ? `혼획 조치: ${bycatchAction}` : '',
      source,
      needs_check: false,
      deleted: false,
      photos_count: this.selectedPhotos.length,
      photos: this.selectedPhotos.map(p => ({
        name: p.name,
        dataUrl: p.dataUrl,
        sizeKb: p.sizeKb,
        phase: p.phase || 'during'
      })),
      status: '완료'
    };

    const validation = this.ds.validateActivityInput(draft, proj);
    if (!validation.valid) {
      alert('입력값을 확인해 주세요:\n- ' + validation.errors.join('\n- '));
      return;
    }
    if (validation.warnings.length > 0) {
      const ok = confirm('⚠️ 사업기간 확인:\n- ' + validation.warnings.join('\n- ') + '\n\n그래도 등록하시겠습니까?');
      if (!ok) return;
    }

    this.ds.addActivity(draft);
    this.refreshAllUI();
    this.closeAllModals();

    const photoMsg = this.selectedPhotos.length > 0 ? ` 및 사진 ${this.selectedPhotos.length}장` : '';
    const areaMsg = areaVal !== null ? `+${areaVal.toLocaleString()}㎡, ` : '';
    this.showToast(`📋 [${draft.project_title}] ${round}차 작업일지${photoMsg} 등록 완료 (${areaMsg}+${harvestSum.toLocaleString()}kg)`);
  }

  refreshAllUI() {
    this.mapCtrl.branches = this.ds.branches;
    this.mapCtrl.projects = this.ds.projects;
    this.mapCtrl.renderMarkers();

    this.branchMgr.branches = this.ds.branches;
    this.branchMgr.projects = this.ds.projects;
    this.branchMgr.renderBranchCards();
    this.branchMgr.renderBranchProjects();

    this.analyticsMgr.init(this.ds.branches, this.ds.projects, this.ds.getActiveActivities());
    this.renderLegacyV5Banner();
  }

  showToast(message) {
    let toast = document.getElementById('admin-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'admin-toast';
      toast.className = 'admin-toast';
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('show');
    setTimeout(() => {
      toast.classList.remove('show');
    }, 3800);
  }
}

window.AdminModalManager = AdminModalManager;
