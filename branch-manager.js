/**
 * Branch & Project Manager Module
 * Manages 9 Official WMA Branches, Multi-Project Navigation, Species Tags, Auto-Rollup & Needs-Check Badges
 */

class BranchManager {
  constructor(mapController) {
    this.mapCtrl = mapController;
    this.branches = [];
    this.projects = [];
    this.activeBranchId = 'all'; // 'all' or specific branch id
    this.stateFilter = 'all'; // 'all' | 'ongoing' | 'completed' | 'standby'
    this.tabsBound = false;
  }

  init(branchesData, projectsData) {
    this.branches = branchesData || [];
    this.projects = projectsData || [];
    if (!this.tabsBound) {
      this.bindFilterTabs();
      this.tabsBound = true;
    }
    this.renderBranchCards();
    this.renderBranchProjects();
  }

  bindFilterTabs() {
    const tabs = document.querySelectorAll('#branch-filter-tabs .branch-filter-tab');
    tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        tabs.forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        this.stateFilter = tab.dataset.filter || 'all';
        this.renderBranchCards();
      });
    });
  }

  setBranchFilter(branchId) {
    this.activeBranchId = branchId;

    document.querySelectorAll('.branch-card').forEach(c => {
      c.classList.toggle('active', c.dataset.id === branchId);
    });

    const dropdown = document.getElementById('branch-dropdown-select');
    if (dropdown && dropdown.value !== branchId) {
      dropdown.value = branchId;
    }

    if (branchId === 'all') {
      this.mapCtrl.flyToNationalOverview();
    } else {
      this.mapCtrl.flyToBranch(branchId);
    }

    this.renderBranchProjects();
  }

  renderBranchCards() {
    const container = document.getElementById('branch-cards-container');
    if (!container) return;

    container.innerHTML = '';

    const nonHqBranches = this.branches.filter(b => !b.is_hq);
    const ongoingCount = nonHqBranches.filter(b => b.status === 'ongoing').length;
    const completedCount = nonHqBranches.filter(b => b.status === 'completed').length;
    const standbyCount = nonHqBranches.filter(b => b.status === 'standby').length;

    const tabAll = document.querySelector('#branch-filter-tabs .branch-filter-tab[data-filter="all"]');
    const tabOngoing = document.querySelector('#branch-filter-tabs .branch-filter-tab[data-filter="ongoing"]');
    const tabCompleted = document.querySelector('#branch-filter-tabs .branch-filter-tab[data-filter="completed"]');
    const tabStandby = document.querySelector('#branch-filter-tabs .branch-filter-tab[data-filter="standby"]');

    if (tabAll) tabAll.textContent = `전체 (${nonHqBranches.length})`;
    if (tabOngoing) tabOngoing.innerHTML = `<span class="tab-dot active"></span> 진행 중 (${ongoingCount})`;
    if (tabCompleted) tabCompleted.innerHTML = `<span class="tab-dot completed"></span> 완료 (${completedCount})`;
    if (tabStandby) tabStandby.innerHTML = `<span class="tab-dot standby"></span> 대기 (${standbyCount})`;

    let list = nonHqBranches;
    if (this.stateFilter === 'ongoing') {
      list = list.filter(b => b.status === 'ongoing');
    } else if (this.stateFilter === 'completed') {
      list = list.filter(b => b.status === 'completed');
    } else if (this.stateFilter === 'standby') {
      list = list.filter(b => b.status === 'standby');
    }

    if (list.length === 0) {
      container.innerHTML = `
        <div style="color: var(--text-muted); font-size: 0.75rem; text-align: center; padding: 20px; background: rgba(6,9,14,0.4); border-radius: var(--radius-sm); border: 1px dashed var(--border-subtle);">
          선택한 조건의 지부가 없습니다.
        </div>
      `;
      return;
    }

    list.forEach((branch) => {
      const card = document.createElement('div');
      const isOngoing = branch.status === 'ongoing';
      const isCompleted = branch.status === 'completed';
      const hasProjects = isOngoing || isCompleted;

      card.className = `branch-card ${this.activeBranchId === branch.id ? 'active' : ''}`;
      card.dataset.id = branch.id;

      let pillStyle = 'background: rgba(148, 163, 184, 0.12); color: #94a3b8; border-color: rgba(148, 163, 184, 0.25);';
      let pillText = '연동 대기';
      if (isOngoing) {
        pillStyle = '';
        pillText = `진행 ${branch.ongoing_projects_count}건${branch.completed_projects_count > 0 ? ` · 완료 ${branch.completed_projects_count}건` : ''}`;
      } else if (isCompleted) {
        pillStyle = 'background: rgba(56, 189, 248, 0.14); color: #38bdf8; border-color: rgba(56, 189, 248, 0.35);';
        pillText = `완료 ${branch.completed_projects_count}건`;
      }

      const areaDisplay = hasProjects
        ? `${(branch.confirmed_work_area_m2 || 0).toLocaleString()} ㎡${branch.unverified_work_area_m2 > 0 ? ` <small style="color:#fbbf24;">(확인 필요 ${branch.unverified_work_area_m2.toLocaleString()}㎡)</small>` : ''}`
        : '-';
      const harvestDisplay = hasProjects
        ? `${(branch.total_harvest_kg || 0).toLocaleString()} kg`
        : '-';

      const branchWorkLabel = branch.unentered_work_count > 0
        ? `작업 ${branch.total_work_count}회(실적 입력 ${branch.entered_work_count}회)`
        : `작업 ${branch.total_work_count}회`;

      card.innerHTML = `
        <div class="branch-card-header">
          <span class="branch-name">
            ${isOngoing ? '<span class="branch-pulse-beacon"></span>' : (isCompleted ? '<span class="branch-done-dot"></span>' : '')}
            🏛️ ${branch.name}
          </span>
          <span class="branch-status-pill" style="${pillStyle}">
            ${pillText}
          </span>
        </div>
        <div class="branch-meta">
          📍 ${branch.address}<br>
          📞 전화: ${branch.tel} · FAX: ${branch.fax}<br>
          👤 ${branch.leader ? branch.leader : ''} ${branch.manager ? `· ${branch.manager}` : ''}
        </div>
        <div class="branch-stats-row">
          <span>누적 작업면적(중복 포함): <b>${areaDisplay}</b></span>
          <span>수거량: <b style="color: ${hasProjects ? '#34d399' : '#94a3b8'};">${harvestDisplay}</b></span>
        </div>
        ${hasProjects && branch.total_workers > 0 ? `
          <div style="font-size: 0.69rem; color: #94a3b8; margin-top: 3px;">
            👥 연인원 ${branch.total_workers.toLocaleString()}명 · ${branchWorkLabel}
          </div>
        ` : ''}
        ${branch.dashboard_url ? `
          <div style="margin-top: 6px; padding-top: 6px; border-top: 1px dashed rgba(255,255,255,0.08);">
            <a href="${branch.dashboard_url}" target="_blank" class="btn-tactical secondary" style="width: 100%; justify-content: center; font-size: 0.72rem; padding: 4px 8px;" onclick="event.stopPropagation();">
              <i class="fa-solid fa-plane-up"></i> ${branch.short_name} 전용 관제 열기
            </a>
          </div>
        ` : ''}
      `;

      card.addEventListener('click', () => {
        this.setBranchFilter(branch.id);
      });

      container.appendChild(card);
    });
  }

  renderBranchProjects() {
    const container = document.getElementById('branch-projects-container');
    const badge = document.getElementById('projects-count-badge');
    if (!container) return;

    container.innerHTML = '';

    let list = this.projects;
    if (this.activeBranchId !== 'all') {
      list = list.filter(p => p.branch_id === this.activeBranchId);
    }

    const ongoingCnt = list.filter(p => p.status === 'ongoing').length;
    const completedCnt = list.filter(p => p.status === 'completed').length;
    if (badge) {
      badge.textContent = `진행 ${ongoingCnt} · 완료 ${completedCnt} (총 ${list.length})`;
    }

    if (list.length === 0) {
      container.innerHTML = `
        <div style="color: var(--text-muted); font-size: 0.75rem; text-align: center; padding: 24px; background: rgba(6,9,14,0.4); border-radius: var(--radius-sm); border: 1px dashed var(--border-subtle);">
          <i class="fa-solid fa-hourglass-half" style="font-size: 1.2rem; color: var(--accent-amber); margin-bottom: 6px; display: block;"></i>
          현재 등록된 사업이 없습니다.<br>
          <span style="font-size: 0.7rem; color: #64748b;">(상단 '신규 사업 등록' 버튼으로 사업을 개설할 수 있습니다)</span>
        </div>
      `;
      return;
    }

    list.forEach(proj => {
      const card = document.createElement('div');
      card.className = 'project-card';

      // Species tag chips
      let speciesChips = '';
      if (proj.target_species && Array.isArray(proj.target_species)) {
        speciesChips = `
          <div class="species-chip-list">
            ${proj.target_species.map(sp => {
              const isAnimal = ['붉은귀거북', '황소개구리', '뉴트리아', '미국가재', '배스', '블루길'].some(a => sp.includes(a));
              return `<span class="species-chip ${isAnimal ? 'animal' : ''}">${isAnimal ? '🐸' : '🌿'} ${sp}</span>`;
            }).join('')}
          </div>
        `;
      }

      // Status pill
      let statusBadgeHtml = '';
      if (proj.status === 'completed') {
        statusBadgeHtml = `<span class="proj-status-tag completed">완료</span>`;
      } else if (proj.status === 'ongoing') {
        statusBadgeHtml = `<span class="proj-status-tag ongoing">진행 중</span>`;
      } else {
        statusBadgeHtml = `<span class="proj-status-tag pending">대기</span>`;
      }

      // Project-level needs_check badge (e.g. 전북지부 확인 필요)
      const projCheckBadge = proj.needs_check
        ? `<span class="needs-check-badge"><i class="fa-solid fa-circle-exclamation"></i> ${proj.needs_check_label || '확인 필요'}</span>`
        : '';

      // Period display
      const periodText = window.dataStore
        ? window.dataStore.formatProjectPeriod(proj)
        : (proj.period_start ? `${proj.period_start} ~ ${proj.period_end || ''}` : (proj.period || ''));

      // Area display: 누적 작업면적(중복 포함) vs 확인 필요 면적 분리
      const confirmedAreaNum = Number(proj.confirmed_area_m2 ?? proj.total_area_m2) || 0;
      const unverifiedAreaNum = Number(proj.unverified_area_m2) || 0;
      const areaLineText = unverifiedAreaNum > 0
        ? `누적 작업면적(중복 포함) <b>${confirmedAreaNum.toLocaleString()}㎡</b> / <span style="color:#fbbf24;">확인 필요 <b>${unverifiedAreaNum.toLocaleString()}㎡</b></span>`
        : `누적 작업면적(중복 포함) <b>${confirmedAreaNum.toLocaleString()}㎡</b>`;

      // Missing breakdown: 면적만 미입력 N건 / 실적 전체 미입력 N건
      const missingParts = [];
      if (proj.area_only_missing_count > 0) missingParts.push(`면적만 미입력 ${proj.area_only_missing_count}건`);
      if (proj.unentered_work_count > 0) missingParts.push(`실적 전체 미입력 ${proj.unentered_work_count}건`);
      const missingRowHtml = missingParts.length > 0
        ? `<div class="project-sub-row"><span class="needs-check-badge">${missingParts.join(' / ')}</span></div>`
        : '';

      // Harvest & workers & work_count
      const harvestText = `${(Number(proj.total_harvest_kg) || 0).toLocaleString()}kg`;
      const workersText = proj.total_workers > 0 ? ` · 연인원 <b>${proj.total_workers.toLocaleString()}명</b>` : '';
      const workCountText = proj.work_count > 0
        ? (proj.unentered_work_count > 0
            ? ` · 작업 ${proj.work_count}회(실적 입력 ${proj.entered_work_count}회)`
            : ` · 작업 ${proj.work_count}회`)
        : '';

      // Species totals line (auto-rolled up)
      const spTotalsEntries = proj.species_totals ? Object.entries(proj.species_totals).filter(([, v]) => v > 0) : [];
      const speciesTotalsLine = spTotalsEntries.length > 0
        ? `<div class="project-sub-row">📦 종별 합계: ${spTotalsEntries.map(([k, v]) => `${k} <b>${v.toLocaleString()}kg</b>`).join(' · ')}</div>`
        : '';

      // Progress 2종 (사업기간 경과율, 목표 대비 실적률)
      const periodProgText = proj.period_progress_pct !== null && proj.period_progress_pct !== undefined
        ? `기간 경과 ${proj.period_progress_pct}%`
        : '기간 경과 미산출';
      const targetProgText = proj.target_progress_pct !== null && proj.target_progress_pct !== undefined
        ? `목표 실적 ${proj.target_progress_pct}% (${proj.target_progress_basis})`
        : '목표 미입력';
      const progressRowHtml = `<div class="progress-pill-row"><span>⏱ ${periodProgText}</span><span>🎯 ${targetProgText}</span></div>`;

      // 마지막 작업일지 입력일 및 경과일 + 진행 중 14일 이상 미입력 노란색 경고
      let lastActRowHtml = '';
      if (proj.last_activity_date) {
        const elapsedText = proj.days_since_last_activity !== null ? ` (${proj.days_since_last_activity}일 경과)` : '';
        const staleBadge = proj.is_stale_14d
          ? ` <span class="stale-warning-badge"><i class="fa-solid fa-triangle-exclamation"></i> 14일 이상 미입력</span>`
          : '';
        lastActRowHtml = `<div class="project-sub-row">🗓 마지막 일지: <b>${proj.last_activity_date}</b>${elapsedText}${staleBadge}</div>`;
      } else {
        const staleBadge = proj.is_stale_14d
          ? ` <span class="stale-warning-badge"><i class="fa-solid fa-triangle-exclamation"></i> 14일 이상 미입력(일지 없음)</span>`
          : '';
        lastActRowHtml = `<div class="project-sub-row">🗓 마지막 일지: <span style="color:#94a3b8;">입력 이력 없음</span>${staleBadge}</div>`;
      }

      // Budget & Contract info line
      const budgetHtml = proj.budget_type
        ? `예산: <b>${proj.budget_type}</b>`
        : `예산: <span class="needs-check-badge">확인 필요</span>`;
      const siteAreaText = proj.site_area_m2 ? ` · 사업대상지(참고) ${Number(proj.site_area_m2).toLocaleString()}㎡` : '';
      const completionText = proj.completion_amount
        ? ` · 준공 <b>${Number(proj.completion_amount).toLocaleString()}원</b>${proj.completion_date ? ` (${proj.completion_date})` : ''}`
        : '';
      let contractLine = '';
      if (proj.contract_amount) {
        const amtText = `${Number(proj.contract_amount).toLocaleString()}원${proj.contract_tax_exempt ? '(면세)' : ''}`;
        const methodText = proj.contract_method
          ? proj.contract_method
          : (proj.contract_method_needs_check ? '<span class="needs-check-badge">계약방법 확인 필요</span>' : '미입력');
        contractLine = `<div class="project-sub-row">📑 ${budgetHtml} · 계약: <b>${amtText}</b> · ${methodText}${completionText}${siteAreaText}</div>`;
      } else {
        contractLine = `<div class="project-sub-row">📑 ${budgetHtml}${siteAreaText}</div>`;
      }

      // Drone flights (keep value, show 확인 필요 badge if unverified)
      let droneHtml = '';
      if (proj.drone_flights > 0) {
        const droneCheck = proj.drone_flights_needs_check
          ? ` <span class="needs-check-badge">확인 필요</span>`
          : '';
        droneHtml = `<div class="project-sub-row">🛸 드론 비행: ${proj.drone_flights}회${droneCheck}</div>`;
      }

      // Unverified features (e.g. 황소개구리 포획통발 15개소 가동)
      let unverifiedFeaturesHtml = '';
      if (Array.isArray(proj.features_needs_check) && proj.features_needs_check.length > 0) {
        unverifiedFeaturesHtml = proj.features_needs_check.map(f =>
          `<div class="project-sub-row">⚠️ ${f} <span class="needs-check-badge">확인 필요</span></div>`
        ).join('');
      }

      card.innerHTML = `
        <div class="project-card-title">
          <span>🌿 ${proj.title}</span>
          <span class="project-client-badge">${proj.client ? proj.client.split('/')[0] : '기후부'}</span>
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:5px; align-items:center; margin-bottom:6px;">
          ${statusBadgeHtml}
          ${projCheckBadge}
        </div>
        ${speciesChips}
        <div class="project-meta-row">
          <span style="color: ${proj.status === 'completed' ? '#38bdf8' : 'var(--accent-emerald)'}; font-weight: 700;">● ${proj.status_label}</span><br>
          📅 ${periodText} · 📍 ${proj.location_name}<br>
          📐 ${areaLineText}<br>
          📊 수거 <b>${harvestText}</b>${workersText}${workCountText}
        </div>
        ${missingRowHtml}
        ${progressRowHtml}
        ${lastActRowHtml}
        ${speciesTotalsLine}
        ${contractLine}
        ${droneHtml}
        ${unverifiedFeaturesHtml}
        <div class="project-btn-row">
          <button type="button" class="btn-tactical secondary" style="flex: 1; padding: 5px 6px; font-size: 0.72rem;" onclick="window.mapCtrl.flyToProject('${proj.id}')" title="해당 사업지 맵 위치로 이동">
            <i class="fa-solid fa-crosshairs"></i> 위치
          </button>
          <button type="button" class="btn-tactical secondary" style="flex: 1; padding: 5px 6px; font-size: 0.72rem; color: #38bdf8; border-color: rgba(56, 189, 248, 0.4);" onclick="window.adminModal.openEditProjectModal('${proj.id}')" title="사업 정보 수정">
            <i class="fa-solid fa-pen-to-square"></i> 수정
          </button>
          <button type="button" class="btn-tactical secondary" style="padding: 5px 8px; font-size: 0.72rem; color: #f87171; border-color: rgba(239, 68, 68, 0.4);" onclick="window.adminModal.handleDeleteProject('${proj.id}')" title="사업 삭제">
            <i class="fa-solid fa-trash-can"></i>
          </button>
          ${proj.live_dashboard_url ? `
            <a href="${proj.live_dashboard_url}" target="_blank" class="btn-open-branch-app" style="flex: 1.2; padding: 5px 6px;" title="해당 지부 전용 3D 드론 정사영상 관제 웹사이트로 이동">
              <i class="fa-solid fa-plane-up"></i> 드론 관제
            </a>
          ` : `
            <button type="button" class="btn-tactical" style="flex: 1.2; padding: 5px 6px; opacity: 0.55; cursor: default; font-size: 0.7rem;" title="해당 사업 관제 시스템 준비 중">
              <i class="fa-solid fa-clock"></i> 대기
            </button>
          `}
        </div>
      `;

      container.appendChild(card);
    });
  }
}

window.BranchManager = BranchManager;
