/**
 * National Analytics & Reporting Module (Chart.js)
 * Auto-rolled-up KPI, Dual-Axis Branch Performance Charts, Dynamic Species Chart & Activity Feed
 */

class AnalyticsManager {
  constructor() {
    this.branchChart = null;
    this.speciesChart = null;
    this.currentViewMode = 'both'; // 'both' | 'area' | 'harvest'
    this.branchesData = [];
    this.projectsData = [];
    this.activitiesData = [];
    this.tabsBound = false;
  }

  init(branchesData, projectsData, activitiesData) {
    this.branchesData = branchesData || [];
    this.projectsData = projectsData || [];
    this.activitiesData = (activitiesData || []).filter(a => a && a.deleted !== true);

    this.renderKpiStats();
    this.renderCharts();
    this.renderBranchPerformanceTable();
    this.renderActivityFeed(this.activitiesData);
    if (!this.tabsBound) {
      this.bindChartTabs();
      this.tabsBound = true;
    }
  }

  /**
   * 지부별 실적 요약 표 (계약금액, 진행률, 작업 횟수, 확인 필요 건수)
   */
  renderBranchPerformanceTable() {
    const wrap = document.getElementById('branch-performance-table-wrap');
    if (!wrap) return;

    const nonHq = this.branchesData.filter(b => !b.is_hq);
    if (nonHq.length === 0) {
      wrap.innerHTML = '';
      return;
    }

    const rowsHtml = nonHq.map(b => {
      const amtText = b.total_contract_amount > 0
        ? `${Math.round(b.total_contract_amount / 10000).toLocaleString()}만`
        : '-';
      const progText = b.avg_period_progress_pct !== null && b.avg_period_progress_pct !== undefined
        ? `${b.avg_period_progress_pct}%`
        : (b.total_projects_count > 0 ? '미산출' : '-');
      const workText = b.total_work_count > 0
        ? (b.unentered_work_count > 0 ? `${b.total_work_count}(${b.entered_work_count})` : `${b.total_work_count}회`)
        : '-';
      const checkHtml = b.needs_check_count > 0
        ? `<span class="needs-check-badge" style="font-size:0.62rem; padding:0 4px;">${b.needs_check_count}건</span>`
        : `<span style="color:#64748b;">0</span>`;

      return `
        <tr>
          <td style="text-align:left; font-weight:700; color:#e2e8f0;">${b.short_name}</td>
          <td>${amtText}</td>
          <td>${progText}</td>
          <td>${workText}</td>
          <td>${checkHtml}</td>
        </tr>
      `;
    }).join('');

    wrap.innerHTML = `
      <div class="branch-perf-table-title">
        <span><i class="fa-solid fa-table-list text-cyan"></i> 지부별 계약·진행률·확인 필요 현황</span>
      </div>
      <div style="overflow-x:auto;">
        <table class="branch-perf-table">
          <thead>
            <tr>
              <th style="text-align:left;">지부</th>
              <th>계약액</th>
              <th>경과율</th>
              <th>작업</th>
              <th>확인필요</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  bindChartTabs() {
    const tabs = document.querySelectorAll('#chart-view-toggle .chart-tab');
    tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        tabs.forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        this.currentViewMode = tab.dataset.view || 'both';
        this.renderBranchChart(this.branchesData);
      });
    });
  }

  renderKpiStats() {
    const summary = window.dataStore
      ? window.dataStore.getNationalSummary()
      : {
          confirmedArea: 0,
          unverifiedArea: 0,
          areaOnlyMissingCount: 0,
          totalHarvest: 0,
          totalWorkers: 0,
          totalWorkCount: 0,
          enteredWorkCount: 0,
          unenteredCount: 0,
          ongoingProjectsCount: 0,
          completedProjectsCount: 0,
          pendingProjectsCount: 0,
          totalProjectsCount: this.projectsData.length,
          ongoingBranchesCount: 0,
          completedBranchesCount: 0,
          standbyBranchesCount: 9,
          unverifiedOngoingBranches: []
        };

    const totalAreaEl = document.getElementById('kpi-total-area');
    const areaNoteEl = document.getElementById('kpi-area-missing-note');
    const totalHarvestEl = document.getElementById('kpi-total-harvest');
    const harvestNoteEl = document.getElementById('kpi-harvest-extra-note');
    const activeProjectsEl = document.getElementById('kpi-active-projects');
    const completedProjectsNoteEl = document.getElementById('kpi-completed-projects-note');
    const activeBranchesEl = document.getElementById('kpi-active-branches');
    const activeBranchesNoteEl = document.getElementById('kpi-active-branches-note');

    // 1. 면적 KPI 분리: 확인된 면적 332,000㎡ / 확인 필요 7,500㎡ + 면적만 미입력 / 실적 전체 미입력
    if (totalAreaEl) {
      totalAreaEl.textContent = `확인된 면적 ${summary.confirmedArea.toLocaleString()}`;
    }
    if (areaNoteEl) {
      const parts = [];
      if (summary.unverifiedArea > 0) {
        parts.push(`확인 필요 ${summary.unverifiedArea.toLocaleString()}㎡`);
      }
      const missingParts = [];
      if (summary.areaOnlyMissingCount > 0) missingParts.push(`면적만 미입력 ${summary.areaOnlyMissingCount}건`);
      if (summary.unenteredCount > 0) missingParts.push(`실적 전체 미입력 ${summary.unenteredCount}건`);
      if (missingParts.length > 0) {
        parts.push(missingParts.join(' / '));
      }
      areaNoteEl.textContent = parts.length > 0 ? parts.join(' · ') : '전 회차 면적 확인 완료';
      areaNoteEl.className = parts.length > 0 ? 'kpi-sub-note warn' : 'kpi-sub-note';
    }

    // 2. 수거량·연인원·작업 횟수 (작업 22회(실적 입력 20회))
    if (totalHarvestEl) totalHarvestEl.textContent = summary.totalHarvest.toLocaleString();
    if (harvestNoteEl) {
      const workLabel = summary.unenteredCount > 0
        ? `작업 ${summary.totalWorkCount}회(실적 입력 ${summary.enteredWorkCount}회)`
        : `작업 ${summary.totalWorkCount}회`;
      harvestNoteEl.textContent = `연인원 ${summary.totalWorkers.toLocaleString()}명 · ${workLabel}`;
      harvestNoteEl.className = summary.unenteredCount > 0 ? 'kpi-sub-note warn' : 'kpi-sub-note';
    }

    // 3. 진행 중 사업 수 + 전북 확인 필요 포함 표시
    const unverifiedBranchText = (summary.unverifiedOngoingBranches && summary.unverifiedOngoingBranches.length > 0)
      ? `${summary.unverifiedOngoingBranches.join('·')} 확인 필요 포함`
      : '';

    if (activeProjectsEl) activeProjectsEl.textContent = summary.ongoingProjectsCount;
    if (completedProjectsNoteEl) {
      const pendingPart = summary.pendingProjectsCount > 0 ? ` · 대기 ${summary.pendingProjectsCount}건` : '';
      const baseText = `완료 ${summary.completedProjectsCount}건${pendingPart} (연간 총 ${summary.totalProjectsCount}건)`;
      completedProjectsNoteEl.innerHTML = unverifiedBranchText
        ? `${baseText}<br><span class="needs-check-badge" style="margin-top:3px;">${unverifiedBranchText}</span>`
        : baseText;
    }

    // 4. 전국 지부 가동 현황 + 전북 확인 필요 포함 표시
    if (activeBranchesEl) {
      activeBranchesEl.textContent = `진행 ${summary.ongoingBranchesCount} · 완료 ${summary.completedBranchesCount} · 대기 ${summary.standbyBranchesCount}개 지부`;
    }
    if (activeBranchesNoteEl) {
      activeBranchesNoteEl.innerHTML = unverifiedBranchText
        ? `<span class="needs-check-badge">${unverifiedBranchText}</span>`
        : '';
    }
  }

  renderCharts() {
    this.renderBranchChart(this.branchesData);
    this.renderSpeciesChart();
  }

  renderBranchChart(branches) {
    const officialBranches = branches.filter(b => !b.is_hq);
    const ctx1 = document.getElementById('branchComparisonChart');
    if (!ctx1 || !officialBranches.length) return;
    if (typeof Chart === 'undefined') {
      if (ctx1.parentElement) {
        ctx1.parentElement.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;font-size:0.74rem;color:#94a3b8;text-align:center;">차트 라이브러리(Chart.js)를 불러오지 못했습니다.<br>KPI·사업 목록·지부별 표·엑셀 출력은 정상 작동합니다.</div>';
      }
      return;
    }

    if (this.branchChart) {
      this.branchChart.destroy();
    }

    const labels = officialBranches.map(b => b.short_name);
    const areaValuesRaw = officialBranches.map(b => Number(b.total_work_area_m2) || 0);
    const areaData = areaValuesRaw.map(v => v / 1000);
    const harvestData = officialBranches.map(b => Number(b.total_harvest_kg) || 0);

    const maxArea = Math.max(...areaData, 10);
    const maxHarvest = Math.max(...harvestData, 100);

    const axisAreaMax = Math.ceil(maxArea * 1.25);
    const axisHarvestMax = Math.ceil(maxHarvest * 1.25);

    let datasets = [];
    let scalesConfig = {
      y: {
        ticks: {
          color: '#f1f5f9',
          font: { size: 9, weight: '700', family: "'Pretendard', sans-serif" },
          autoSkip: false
        },
        grid: { display: false }
      }
    };

    if (this.currentViewMode === 'both') {
      datasets = [
        {
          label: '작업면적 (천㎡)',
          data: areaData,
          xAxisID: 'xArea',
          backgroundColor: 'rgba(56, 189, 248, 0.85)',
          borderColor: '#38bdf8',
          borderWidth: 1,
          borderRadius: 4,
          barPercentage: 0.75,
          categoryPercentage: 0.8
        },
        {
          label: '수거량 (kg)',
          data: harvestData,
          xAxisID: 'xHarvest',
          backgroundColor: 'rgba(16, 185, 129, 0.85)',
          borderColor: '#10b981',
          borderWidth: 1,
          borderRadius: 4,
          barPercentage: 0.75,
          categoryPercentage: 0.8
        }
      ];

      scalesConfig.xArea = {
        type: 'linear',
        position: 'top',
        min: 0,
        max: axisAreaMax,
        ticks: {
          color: '#38bdf8',
          font: { size: 8, weight: '600', family: "'JetBrains Mono', monospace" },
          callback: (val) => `${val}k㎡`
        },
        grid: { color: 'rgba(56, 189, 248, 0.08)' },
        title: {
          display: true,
          text: '작업면적 (천㎡) ↑',
          color: '#38bdf8',
          font: { size: 8, weight: 'bold' }
        }
      };

      scalesConfig.xHarvest = {
        type: 'linear',
        position: 'bottom',
        min: 0,
        max: axisHarvestMax,
        ticks: {
          color: '#34d399',
          font: { size: 8, weight: '600', family: "'JetBrains Mono', monospace" },
          callback: (val) => `${val.toLocaleString()}kg`
        },
        grid: { color: 'rgba(16, 185, 129, 0.08)' },
        title: {
          display: true,
          text: '수거량 (kg) ↓',
          color: '#34d399',
          font: { size: 8, weight: 'bold' }
        }
      };
    } else if (this.currentViewMode === 'area') {
      datasets = [
        {
          label: '작업면적 (㎡)',
          data: areaValuesRaw,
          backgroundColor: 'rgba(56, 189, 248, 0.85)',
          borderColor: '#38bdf8',
          borderWidth: 1,
          borderRadius: 4,
          barThickness: 12
        }
      ];
      scalesConfig.x = {
        ticks: {
          color: '#38bdf8',
          font: { size: 8, family: "'JetBrains Mono', monospace" },
          callback: (val) => `${(val / 1000).toFixed(0)}k㎡`
        },
        grid: { color: 'rgba(255,255,255,0.06)' }
      };
    } else if (this.currentViewMode === 'harvest') {
      datasets = [
        {
          label: '수거량 (kg)',
          data: harvestData,
          backgroundColor: 'rgba(16, 185, 129, 0.85)',
          borderColor: '#10b981',
          borderWidth: 1,
          borderRadius: 4,
          barThickness: 12
        }
      ];
      scalesConfig.x = {
        ticks: {
          color: '#34d399',
          font: { size: 8, family: "'JetBrains Mono', monospace" },
          callback: (val) => `${val.toLocaleString()}kg`
        },
        grid: { color: 'rgba(255,255,255,0.06)' }
      };
    }

    this.branchChart = new Chart(ctx1, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: datasets
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        layout: {
          padding: { top: 0, bottom: 0, left: 0, right: 10 }
        },
        plugins: {
          legend: {
            position: 'top',
            labels: {
              color: '#cbd5e1',
              font: { size: 9, weight: '700', family: "'Pretendard', sans-serif" },
              boxWidth: 10,
              padding: 6
            }
          },
          tooltip: {
            backgroundColor: 'rgba(12, 18, 29, 0.95)',
            titleColor: '#38bdf8',
            bodyColor: '#f8fafc',
            borderColor: 'rgba(56, 189, 248, 0.4)',
            borderWidth: 1,
            padding: 8,
            cornerRadius: 6,
            callbacks: {
              label: function (context) {
                const dsLabel = context.dataset.label || '';
                const idx = context.dataIndex;
                const rawArea = areaValuesRaw[idx] || 0;
                const rawHarvest = harvestData[idx] || 0;
                const b = officialBranches[idx];
                if (dsLabel.includes('면적')) {
                  const unv = b && b.unverified_work_area_m2 > 0 ? ` / 확인 필요 ${b.unverified_work_area_m2.toLocaleString()}㎡` : '';
                  return `확인된 면적: ${rawArea.toLocaleString()} ㎡${unv}`;
                } else {
                  return `수거량: ${rawHarvest.toLocaleString()} kg`;
                }
              }
            }
          }
        },
        scales: scalesConfig
      }
    });
  }

  /**
   * 대상종별 누적 수거량 도넛 차트:
   * - species_results 합산 기준 (실적이 0인 종은 제외, 묶음 기록은 분리하지 않고 그대로 표시)
   * - 값이 비어 있는 작업일지는 합산에서 빼고 "미입력 N건"으로 표시
   */
  renderSpeciesChart() {
    const ctx2 = document.getElementById('speciesDistributionChart');
    if (!ctx2) return;
    if (typeof Chart === 'undefined') {
      if (ctx2.parentElement) {
        ctx2.parentElement.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;font-size:0.72rem;color:#94a3b8;">차트 라이브러리 미로드 (종별 합계는 사업 카드·엑셀에서 확인 가능)</div>';
      }
      return;
    }

    if (this.speciesChart) {
      this.speciesChart.destroy();
    }

    const summary = window.dataStore
      ? window.dataStore.getNationalSummary()
      : { speciesTotals: {}, speciesUnenteredCount: 0 };

    const entries = Object.entries(summary.speciesTotals || {})
      .filter(([, kg]) => kg > 0)
      .sort((a, b) => b[1] - a[1]);

    const unenteredCount = summary.speciesUnenteredCount || 0;
    const unenteredNote = unenteredCount > 0 ? ` (미입력 ${unenteredCount}건 제외)` : '';

    if (entries.length === 0) {
      this.speciesChart = new Chart(ctx2, {
        type: 'doughnut',
        data: {
          labels: ['실적 없음'],
          datasets: [{ data: [1], backgroundColor: ['#334155'], borderWidth: 0 }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '62%',
          plugins: {
            legend: { position: 'right', labels: { color: '#94a3b8', font: { size: 8 } } },
            title: {
              display: true,
              text: `대상종별 수거량 (실적 없음)${unenteredNote}`,
              color: '#94a3b8',
              font: { size: 8.5, weight: 'bold' }
            }
          }
        }
      });
      return;
    }

    const totalKg = entries.reduce((acc, [, v]) => acc + v, 0);
    const palette = ['#38bdf8', '#10b981', '#fbbf24', '#a855f7', '#f43f5e', '#06b6d4', '#84cc16'];

    const labels = entries.map(([sp, kg]) => `${sp} (${kg.toLocaleString()}kg)`);
    const values = entries.map(([, kg]) => kg);

    this.speciesChart = new Chart(ctx2, {
      type: 'doughnut',
      data: {
        labels: labels,
        datasets: [{
          data: values,
          backgroundColor: entries.map((_, i) => palette[i % palette.length]),
          borderWidth: 0,
          hoverOffset: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '62%',
        plugins: {
          legend: {
            position: 'right',
            labels: {
              color: '#cbd5e1',
              font: { size: 8, family: "'Pretendard', sans-serif" },
              boxWidth: 9,
              padding: 4
            }
          },
          title: {
            display: true,
            text: `대상종별 누적 수거량 합계 ${totalKg.toLocaleString()}kg${unenteredNote}`,
            color: '#94a3b8',
            font: { size: 8.5, weight: 'bold' },
            padding: { top: 0, bottom: 4 }
          },
          tooltip: {
            backgroundColor: 'rgba(12, 18, 29, 0.95)',
            borderColor: 'rgba(56, 189, 248, 0.4)',
            borderWidth: 1,
            padding: 8,
            cornerRadius: 6,
            callbacks: {
              label: function (context) {
                const idx = context.dataIndex;
                const [spName, kgVal] = entries[idx];
                const pct = totalKg > 0 ? ((kgVal / totalKg) * 100).toFixed(1) : '0.0';
                return ` ${spName}: ${kgVal.toLocaleString()} kg (${pct}%)`;
              }
            }
          }
        }
      }
    });
  }

  renderActivityFeed(activities) {
    const container = document.getElementById('recent-activities-container');
    if (!container || !activities) return;

    container.innerHTML = '';
    const activeList = activities.filter(a => a && a.deleted !== true);

    if (activeList.length === 0) {
      container.innerHTML = `
        <div style="color: var(--text-muted); font-size: 0.74rem; text-align: center; padding: 20px;">
          등록된 작업일지가 없습니다.
        </div>
      `;
      return;
    }

    activeList.forEach(act => {
      const card = document.createElement('div');
      const isUnentered = window.dataStore ? window.dataStore.isActivityUnentered(act) : false;
      card.className = `activity-card${act.needs_check ? ' needs-check-card' : ''}`;

      const photoThumbnails = act.photos && act.photos.length ? `
        <div class="activity-photo-strip">
          ${act.photos.map(p => `
            <img src="${p.dataUrl}" alt="${p.name}" class="activity-photo-thumb" title="클릭 시 크게 보기 (${p.name})" onclick="window.analyticsMgr.openPhotoLightbox('${p.dataUrl}', '${p.name} - ${act.branch_name} (${act.date})')">
          `).join('')}
        </div>
      ` : '';

      const roundLabel = act.round ? `${act.round}차` : '';
      const timeLabel = (act.start_time && act.end_time) ? `${act.start_time}~${act.end_time}` : (act.work_hours ? `${act.work_hours}시간` : '');

      const workerPill = (act.worker_count !== null && act.worker_count !== undefined && act.worker_count !== '')
        ? `<span class="act-stat-pill"><i class="fa-solid fa-user-group"></i> ${act.worker_count}명</span>`
        : `<span class="act-stat-pill warn"><i class="fa-solid fa-user-group"></i> 인원 미입력</span>`;

      let areaPill = '';
      if (act.area_m2 !== null && act.area_m2 !== undefined && act.area_m2 !== '') {
        const checkMark = act.area_needs_check ? ' <span class="inline-check-tag">확인 필요</span>' : '';
        areaPill = `<span class="act-stat-pill"><i class="fa-solid fa-vector-square"></i> <b>${Number(act.area_m2).toLocaleString()}</b>㎡${checkMark}</span>`;
      } else {
        areaPill = `<span class="act-stat-pill muted"><i class="fa-solid fa-vector-square"></i> 면적 미입력</span>`;
      }

      let harvestPill = '';
      if (isUnentered) {
        harvestPill = `<span class="act-stat-pill warn"><i class="fa-solid fa-triangle-exclamation"></i> 실적 미입력</span>`;
      } else if (act.harvest_kg !== null && act.harvest_kg !== undefined) {
        harvestPill = `<span class="act-stat-pill"><i class="fa-solid fa-weight-hanging"></i> <b>${Number(act.harvest_kg).toLocaleString()}</b>kg</span>`;
      }

      const speciesDetail = Array.isArray(act.species_results) && act.species_results.length > 0
        ? `<div class="activity-species-line">${act.species_results.map(sr => {
            const cntPart = (sr.count !== null && sr.count !== undefined && sr.count !== '') ? ` (${Number(sr.count).toLocaleString()}마리)` : '';
            return `${sr.species} <b>${Number(sr.kg || 0).toLocaleString()}kg</b>${cntPart}`;
          }).join(' · ')}</div>`
        : '';

      const safetyBycatchParts = [];
      if (act.safety_checked) safetyBycatchParts.push('🦺 안전점검 완료');
      if (act.bycatch_occurred) safetyBycatchParts.push(`⚠️ 혼획 발생${act.bycatch_action ? `(${act.bycatch_action})` : ''}`);
      const safetyLine = safetyBycatchParts.length > 0
        ? `<div class="activity-note-line" style="color:#93c5fd;">${safetyBycatchParts.join(' · ')}</div>`
        : '';

      const checkBadge = act.needs_check
        ? `<span class="needs-check-badge"><i class="fa-solid fa-circle-exclamation"></i> ${isUnentered ? '미입력 · 확인 필요' : '확인 필요'}</span>`
        : '';

      const noteLine = act.note
        ? `<div class="activity-note-line">📝 ${act.note}</div>`
        : '';

      const sourceLine = act.source
        ? `<div class="activity-source-line">📄 근거: ${act.source}</div>`
        : '';

      card.innerHTML = `
        <div class="activity-top">
          <span class="activity-branch"><i class="fa-solid fa-building-flag"></i> ${act.branch_name}</span>
          <span class="activity-date"><i class="fa-regular fa-calendar"></i> ${act.date}${timeLabel ? ` · ${timeLabel}` : ''}</span>
        </div>
        <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; margin-bottom: 3px;">
          <span style="font-size: 0.74rem; font-weight: 700; color: #f8fafc;">🌿 ${act.project_title}</span>
          ${checkBadge}
        </div>
        <div class="activity-tag-row">
          <span class="act-badge">${act.work_type || (roundLabel ? `${roundLabel} 작업` : '현장 작업')}</span>
          ${workerPill}
          ${areaPill}
          ${harvestPill}
        </div>
        ${speciesDetail}
        ${safetyLine}
        <div class="activity-summary">
          ${act.summary || ''}
        </div>
        ${noteLine}
        ${sourceLine}
        ${photoThumbnails}
      `;

      container.appendChild(card);
    });
  }

  openPhotoLightbox(imgUrl, captionText) {
    const modal = document.getElementById('modal-lightbox');
    const imgEl = document.getElementById('lightbox-img');
    const capEl = document.getElementById('lightbox-caption');

    if (modal && imgEl) {
      imgEl.src = imgUrl;
      if (capEl) capEl.textContent = captionText || '현장 작업 사진';
      modal.classList.add('active');
    }
  }
}

window.AnalyticsManager = AnalyticsManager;
