/**
 * Branch Dedicated Monitor Orchestrator
 * 3D Satellite GIS Engine & Auto-Rollup from Activity Logs (v6)
 */

class BranchMonitorApp {
  constructor(branchId) {
    this.branchId = branchId;
    this.branchData = null;
    this.projectsData = [];
    this.activitiesData = [];
    this.map = null;
    this.is3d = false;
    window.branchApp = this;
  }

  /**
   * 활동 1건의 수거량(kg) 계산 (species_results 합계 우선)
   */
  computeActivityHarvestKg(act) {
    if (!act) return null;
    if (Array.isArray(act.species_results) && act.species_results.length > 0) {
      let hasVal = false;
      let sum = 0;
      act.species_results.forEach(item => {
        if (item && item.kg !== null && item.kg !== undefined && item.kg !== '') {
          const num = Number(item.kg);
          if (!isNaN(num)) {
            sum += num;
            hasVal = true;
          }
        }
      });
      return hasVal ? sum : null;
    }
    if (act.harvest_kg !== null && act.harvest_kg !== undefined && act.harvest_kg !== '') {
      const num = Number(act.harvest_kg);
      return isNaN(num) ? null : num;
    }
    return null;
  }

  isActivityUnentered(act) {
    if (!act) return true;
    const noWorkers = act.worker_count === null || act.worker_count === undefined || act.worker_count === '';
    const noHarvest = this.computeActivityHarvestKg(act) === null;
    const noArea = act.area_m2 === null || act.area_m2 === undefined || act.area_m2 === '';
    return noWorkers && noHarvest && noArea;
  }

  /**
   * 작업일지(activitiesData) 기준으로 지부 사업별 누계 자동 합산
   * (예비 지부 배열이나 projects.json의 legacy_* 수치는 화면 계산에 사용하지 않음)
   */
  recalculateBranchProjectStats() {
    const activeActs = (this.activitiesData || []).filter(a => a && a.deleted !== true);

    this.projectsData.forEach(p => {
      const projActs = activeActs.filter(a => a.project_id === p.id);
      let confirmedArea = 0;
      let unverifiedArea = 0;
      let areaOnlyMissingCount = 0;
      let totalHarvest = 0;
      let totalWorkers = 0;
      let unenteredCount = 0;
      const speciesTotals = {};

      projActs.forEach(a => {
        const isEmpty = this.isActivityUnentered(a);
        if (isEmpty) unenteredCount += 1;

        const hasArea = a.area_m2 !== null && a.area_m2 !== undefined && a.area_m2 !== '' && !isNaN(Number(a.area_m2));
        if (hasArea) {
          const areaVal = Number(a.area_m2);
          if (a.needs_check === true || a.area_needs_check === true) {
            unverifiedArea += areaVal;
          } else {
            confirmedArea += areaVal;
          }
        } else if (!isEmpty) {
          areaOnlyMissingCount += 1;
        }

        if (a.worker_count !== null && a.worker_count !== undefined && a.worker_count !== '' && !isNaN(Number(a.worker_count))) {
          totalWorkers += Number(a.worker_count);
        }

        if (Array.isArray(a.species_results) && a.species_results.length > 0) {
          let actHarvest = 0;
          a.species_results.forEach(sr => {
            if (!sr || !sr.species) return;
            const kgVal = (sr.kg !== null && sr.kg !== undefined && sr.kg !== '') ? Number(sr.kg) : 0;
            if (!isNaN(kgVal)) {
              actHarvest += kgVal;
              if (kgVal > 0) {
                speciesTotals[sr.species] = (speciesTotals[sr.species] || 0) + kgVal;
              }
            }
          });
          a.harvest_kg = actHarvest;
          totalHarvest += actHarvest;
        } else if (!isEmpty && a.harvest_kg !== null && a.harvest_kg !== undefined && a.harvest_kg !== '') {
          totalHarvest += Number(a.harvest_kg) || 0;
        }
      });

      p.confirmed_area_m2 = confirmedArea;
      p.unverified_area_m2 = unverifiedArea;
      p.total_area_m2 = confirmedArea;
      p.area_only_missing_count = areaOnlyMissingCount;
      p.area_missing_count = areaOnlyMissingCount + unenteredCount;
      p.total_harvest_kg = totalHarvest;
      p.total_workers = totalWorkers;
      p.work_count = projActs.length;
      p.entered_work_count = projActs.length - unenteredCount;
      p.unentered_work_count = unenteredCount;
      p.species_totals = speciesTotals;
    });
  }

  async init() {
    const t = Date.now();
    try {
      let bRes = null;
      let pRes = null;
      let aRes = [];

      try {
        const results = await Promise.all([
          fetch(`../../data/branches.json?t=${t}`).then(r => r.ok ? r.json() : null),
          fetch(`../../data/projects.json?t=${t}`).then(r => r.ok ? r.json() : null),
          fetch(`../../data/national_activities.json?t=${t}`).then(r => r.ok ? r.json() : []).catch(() => [])
        ]);
        bRes = results[0];
        pRes = results[1];
        aRes = results[2] || [];
      } catch (e) {
        console.warn('Path fetch fallback:', e);
      }

      // 예비 지부 배열 (3단계에서 제거 예정 — 누계 수치는 0으로 두어 화면 계산에 미사용)
      if (!bRes || !Array.isArray(bRes)) {
        bRes = [
          { id: 'daejeon-chungnam-sejong', name: '대전·충남·세종 지부', short_name: '대전충남세종', region_code: 'DCS', lat: 36.473633, lng: 127.135716, zoom: 15.5, address: '충청남도 공주시 번영1로 99 (신관동)', tel: '041-932-6068', leader: '공 석', manager: '국장 권용태 (010-5871-4842)', dashboard_url: 'https://yongtae999.github.io/geumgang-drone-monitor/' },
          { id: 'jeonbuk', name: '전북 지부', short_name: '전북', region_code: 'JB', lat: 35.929300, lng: 126.953120, zoom: 15.5, address: '전북특별자치도 익산시 목천로 7길 19 102호', tel: '063-853-7888', leader: '지부장 정영국 (010-5678-0000)', manager: '국장 양현진 (010-9444-2082)', dashboard_url: 'branches/jeonbuk/index.html' },
          { id: 'seoul-gyeonggi', name: '서울·인천·경기 지부', short_name: '서울인천경기', region_code: 'SIG', lat: 37.818450, lng: 127.181230, zoom: 15.5, address: '경기도 포천시 가산면 가산로 321(마산리)', tel: '031-542-3480', leader: '지부장 이인모', manager: '국장 문혜선' },
          { id: 'gangwon', name: '강원 지부', short_name: '강원', region_code: 'GW', lat: 37.324991, lng: 127.980181, zoom: 15.5, address: '강원특별자치도 원주시 양지로 70', tel: '033-734-4010', leader: '지부장 심영배', manager: '국장 임문수' },
          { id: 'chungbuk', name: '충북 지부', short_name: '충북', region_code: 'CB', lat: 36.626342, lng: 127.509700, zoom: 15.5, address: '충청북도 청주시 상당구 중고개로 187 4층', tel: '043-265-5845', leader: '지부장 연영창', manager: '국장 권태수' },
          { id: 'daegu-gyeongbuk', name: '대구·경북 지부', short_name: '대구경북', region_code: 'DGB', lat: 35.896341, lng: 128.514256, zoom: 15.5, address: '대구광역시 북구 한강로4길 9', tel: '053-312-0617', leader: '지부장 류석대', manager: '국장 민경태' },
          { id: 'busan-ulsan-gyeongnam', name: '부산·울산·경남 지부', short_name: '부산울산경남', region_code: 'BUG', lat: 35.189068, lng: 128.245235, zoom: 15.5, address: '경상남도 진주시 진성면 동부로 1355', tel: '055-759-2626', leader: '공 석', manager: '국장 박도범' },
          { id: 'gwangju-jeonnam', name: '광주·전남 지부', short_name: '광주전남', region_code: 'GJN', lat: 35.118230, lng: 126.860983, zoom: 15.5, address: '광주광역시 서구 매월2로15번길 16', tel: '062-374-6969', leader: '공 석', manager: '국장 이범기' },
          { id: 'jeju', name: '제주 지부', short_name: '제주', region_code: 'JJ', lat: 33.495502, lng: 126.517837, zoom: 15.5, address: '제주특별자치도 제주시 서광로2길 24', tel: '064-702-2682', leader: '지부장 이성근', manager: '국장 장호진' }
        ];
      }

      if (!pRes || !Array.isArray(pRes)) {
        pRes = [];
      }

      this.branchData = bRes.find(b => b.id === this.branchId) || bRes[0];

      // 2. Projects: Seed JSON + v6 user-added projects
      let allProjects = Array.isArray(pRes) ? [...pRes] : [];
      const localProjects = localStorage.getItem('wma_ecosystem_projects_v6');
      if (localProjects) {
        try {
          const userProjects = JSON.parse(localProjects);
          if (Array.isArray(userProjects)) {
            userProjects.forEach(up => {
              if (!up || !up.id) return;
              if (!allProjects.some(p => p.id === up.id)) {
                allProjects.push(up);
              }
            });
          }
        } catch (e) {}
      }

      this.projectsData = allProjects.filter(p => p.branch_id === this.branchId);

      // 3. Activities: Seed JSON + v6 user-added activities (deleted === true 제외)
      let allActivities = Array.isArray(aRes) ? [...aRes] : [];
      const localActivities = localStorage.getItem('wma_ecosystem_activities_v6');
      if (localActivities) {
        try {
          const userActs = JSON.parse(localActivities);
          if (Array.isArray(userActs)) {
            userActs.forEach(ua => {
              if (ua && ua.id && !allActivities.some(a => a.id === ua.id)) {
                allActivities.unshift(ua);
              }
            });
          }
        } catch (e) {}
      }

      this.activitiesData = allActivities.filter(a => a && a.branch_id === this.branchId && a.deleted !== true);

      // 4. 작업일지 기반 자동 합산 실행
      this.recalculateBranchProjectStats();

      try { this.renderBranchInfo(); } catch (e) { console.warn('renderBranchInfo error:', e); }
      try { this.renderProjectsList(); } catch (e) { console.warn('renderProjectsList error:', e); }
      try { this.renderActivitiesList(); } catch (e) { console.warn('renderActivitiesList error:', e); }
      try { this.initMap(); } catch (e) { console.error('initMap error:', e); }

      // Same-browser tab sync
      if (typeof BroadcastChannel !== 'undefined' && !this.bcSubscribed) {
        this.bcSubscribed = true;
        const bc = new BroadcastChannel('wma_ecosystem_national_channel');
        bc.onmessage = () => {
          this.refreshData();
        };
      }

      // Sync status pill
      if (window.cloudSync && !this.cloudSubscribed) {
        this.cloudSubscribed = true;
        window.cloudSync.init().then(() => {
          window.cloudSync.subscribeToCloudData(() => {
            this.refreshData();
          });
        });

        const pill = document.getElementById('header-live-sync-pill');
        window.cloudSync.onStatusChange((status) => {
          if (!pill) return;
          if (status === 'connected') {
            pill.className = 'live-status-pill connected';
            pill.innerHTML = '<span class="live-dot active"></span><span>클라우드 DB 연동 중</span>';
          } else {
            pill.className = 'live-status-pill offline';
            pill.innerHTML = '<span class="live-dot standby"></span><span>로컬 저장 모드 (이 PC 저장)</span>';
            pill.title = '로컬 저장 모드(이 PC에만 저장, JSON 백업으로 공유)';
          }
        });
      }

      if (!this.eventSubscribed) {
        this.eventSubscribed = true;
        window.addEventListener('wma_data_synced', () => {
          this.refreshData();
        });
      }
    } catch (err) {
      console.error('Error loading branch app:', err);
    }
  }

  async refreshData() {
    const t = Date.now();
    try {
      const [pRes, aRes] = await Promise.all([
        fetch(`../../data/projects.json?t=${t}`).then(r => r.ok ? r.json() : null).catch(() => null),
        fetch(`../../data/national_activities.json?t=${t}`).then(r => r.ok ? r.json() : []).catch(() => [])
      ]);
      if (pRes && Array.isArray(pRes)) {
        let allProjects = [...pRes];
        const localProjects = localStorage.getItem('wma_ecosystem_projects_v6');
        if (localProjects) {
          try {
            const userProjects = JSON.parse(localProjects);
            if (Array.isArray(userProjects)) {
              userProjects.forEach(up => {
                if (up && up.id && !allProjects.some(p => p.id === up.id)) allProjects.push(up);
              });
            }
          } catch (e) {}
        }
        this.projectsData = allProjects.filter(p => p.branch_id === this.branchId);
      }
      if (aRes && Array.isArray(aRes)) {
        let allActivities = [...aRes];
        const localActivities = localStorage.getItem('wma_ecosystem_activities_v6');
        if (localActivities) {
          try {
            const userActs = JSON.parse(localActivities);
            if (Array.isArray(userActs)) {
              userActs.forEach(ua => {
                if (ua && ua.id && !allActivities.some(a => a.id === ua.id)) allActivities.unshift(ua);
              });
            }
          } catch (e) {}
        }
        this.activitiesData = allActivities.filter(a => a && a.branch_id === this.branchId && a.deleted !== true);
      }

      this.recalculateBranchProjectStats();
      this.renderBranchInfo();
      this.renderProjectsList();
      this.renderActivitiesList();
      this.setupMarkers();
    } catch (e) {
      console.warn('refreshData error:', e);
    }
  }

  renderBranchInfo() {
    const b = this.branchData;
    document.title = `(사)야생생물관리협회 ${b.name} 생태계교란생물 관제 시스템`;

    const titleEl = document.getElementById('branch-title-name');
    if (titleEl) titleEl.textContent = `${b.name} 관제 플랫폼`;

    const badgeEl = document.getElementById('branch-badge-code');
    if (badgeEl) badgeEl.textContent = b.region_code || 'BRANCH';

    const tableEl = document.getElementById('branch-info-table');
    if (tableEl) {
      tableEl.innerHTML = `
        <tr><th>소재지</th><td>${b.address || ''}</td></tr>
        <tr><th>대표전화</th><td>${b.tel || ''}</td></tr>
        <tr><th>팩스번호</th><td>${b.fax || ''}</td></tr>
        <tr><th>지부장</th><td>${b.leader || '공 석'}</td></tr>
        <tr><th>사무국장</th><td>${b.manager || '공 석'}</td></tr>
      `;
    }

    // Auto-rolled-up Stats from projectsData (which were rolled up from activitiesData)
    const ongoingCount = this.projectsData.filter(p => p.status === 'ongoing').length;
    const completedCount = this.projectsData.filter(p => p.status === 'completed').length;

    const countEl = document.getElementById('stat-active-projects');
    if (countEl) {
      countEl.textContent = `진행 ${ongoingCount} · 완료 ${completedCount} (총 ${this.projectsData.length}건)`;
    }

    const confirmedArea = this.projectsData.reduce((acc, p) => acc + (Number(p.confirmed_area_m2) || 0), 0);
    const unverifiedArea = this.projectsData.reduce((acc, p) => acc + (Number(p.unverified_area_m2) || 0), 0);
    const areaEl = document.getElementById('stat-total-area');
    if (areaEl) {
      areaEl.textContent = unverifiedArea > 0
        ? `확인 ${confirmedArea.toLocaleString()} ㎡ / 확인 필요 ${unverifiedArea.toLocaleString()} ㎡`
        : `${confirmedArea.toLocaleString()} ㎡`;
    }

    const totalHarvest = this.projectsData.reduce((acc, p) => acc + (Number(p.total_harvest_kg) || 0), 0);
    const totalWorkers = this.projectsData.reduce((acc, p) => acc + (Number(p.total_workers) || 0), 0);
    const totalWorks = this.projectsData.reduce((acc, p) => acc + (Number(p.work_count) || 0), 0);
    const enteredWorks = this.projectsData.reduce((acc, p) => acc + (Number(p.entered_work_count) || 0), 0);
    const harvestEl = document.getElementById('stat-total-harvest');
    if (harvestEl) {
      const workSuffix = totalWorks > 0
        ? (enteredWorks < totalWorks ? ` · 작업 ${totalWorks}회(실적 입력 ${enteredWorks}회)` : ` · 작업 ${totalWorks}회`)
        : '';
      harvestEl.textContent = totalWorkers > 0
        ? `${totalHarvest.toLocaleString()} kg (연인원 ${totalWorkers}명${workSuffix})`
        : `${totalHarvest.toLocaleString()} kg`;
    }
  }

  renderProjectsList() {
    const container = document.getElementById('branch-projects-list');
    if (!container) return;

    if (this.projectsData.length === 0) {
      container.innerHTML = `
        <div class="empty-state-box">
          <i class="fa-solid fa-hourglass-half"></i>
          <div class="empty-state-title">등록된 사업 대기 중</div>
          <div class="empty-state-desc">
            현재 본 지부에 등록된 사업이 없습니다.<br>
            중앙사무국 총괄 관제 화면에서 사업을 등록하면 이 PC에 반영됩니다.
          </div>
        </div>
      `;
      return;
    }

    container.innerHTML = this.projectsData.map(p => {
      const periodText = p.period_start ? `${p.period_start} ~ ${p.period_end || ''}` : (p.period || '');
      const statusText = p.status === 'completed' ? '완료' : (p.status === 'ongoing' ? '진행 중' : '대기');
      const confirmedAreaNum = Number(p.confirmed_area_m2 ?? p.total_area_m2) || 0;
      const unverifiedAreaNum = Number(p.unverified_area_m2) || 0;
      const areaLine = unverifiedAreaNum > 0
        ? `확인된 면적 ${confirmedAreaNum.toLocaleString()}㎡ / <span style="color:#fbbf24;">확인 필요 ${unverifiedAreaNum.toLocaleString()}㎡</span>`
        : `확인된 면적 ${confirmedAreaNum.toLocaleString()}㎡`;
      const missingParts = [];
      if (p.area_only_missing_count > 0) missingParts.push(`면적만 미입력 ${p.area_only_missing_count}건`);
      if (p.unentered_work_count > 0) missingParts.push(`실적 전체 미입력 ${p.unentered_work_count}건`);
      const missingLine = missingParts.length > 0
        ? `<div style="font-size:0.69rem; color:#fbbf24; margin-bottom:4px;">⚠️ ${missingParts.join(' / ')}</div>`
        : '';
      const workLabel = p.work_count > 0
        ? (p.unentered_work_count > 0
            ? ` · 작업 ${p.work_count}회(실적 입력 ${p.entered_work_count}회)`
            : ` · 작업 ${p.work_count}회`)
        : '';
      const checkTag = p.needs_check
        ? `<span style="display:inline-block; margin-left:4px; padding:1px 5px; border-radius:4px; background:rgba(245,158,11,0.18); color:#fbbf24; font-size:0.65rem; font-weight:700;">${p.needs_check_label || '확인 필요'}</span>`
        : '';
      const spEntries = p.species_totals ? Object.entries(p.species_totals).filter(([, v]) => v > 0) : [];
      const spLine = spEntries.length > 0
        ? `<div style="font-size:0.7rem; color:#a7f3d0; margin-bottom:4px;">종별 합계: ${spEntries.map(([k, v]) => `${k} ${v.toLocaleString()}kg`).join(' · ')}</div>`
        : '';

      return `
        <div class="branch-proj-card" style="background: rgba(15,23,42,0.7); border: 1px solid var(--border-subtle); border-radius: 6px; padding: 12px; margin-bottom: 8px; cursor: pointer; transition: all 0.2s ease;" onclick="window.branchApp.flyToProject('${p.id}')">
          <div style="font-size: 0.84rem; font-weight: 800; color: #34d399; margin-bottom: 4px;">🌿 ${p.title} ${checkTag}</div>
          <div style="font-size: 0.72rem; color: #94a3b8; margin-bottom: 2px;">발주처: ${p.client} · 상태: <b style="color:#38bdf8;">${statusText}</b></div>
          <div style="font-size: 0.72rem; color: #94a3b8; margin-bottom: 2px;">기간: ${periodText}</div>
          <div style="font-size: 0.72rem; color: #cbd5e1; margin-bottom: 4px;">위치: ${p.location_name}</div>
          <div style="font-size: 0.72rem; color: #f59e0b; margin-bottom: 4px;">대상종: ${Array.isArray(p.target_species) ? p.target_species.join(', ') : p.target_species || '교란생물'}</div>
          <div style="font-size: 0.74rem; font-weight: 700; color: #38bdf8; margin-bottom: 2px;">📐 ${areaLine}</div>
          <div style="font-size: 0.74rem; font-weight: 700; color: #34d399; margin-bottom: 4px;">📊 수거 ${(Number(p.total_harvest_kg) || 0).toLocaleString()}kg · 연인원 ${p.total_workers || 0}명${workLabel}</div>
          ${missingLine}
          ${spLine}
          ${p.live_dashboard_url ? `<a href="${p.live_dashboard_url}" target="_blank" class="btn-tactical primary" style="width: 100%; justify-content: center; font-size: 0.72rem;" onclick="event.stopPropagation();">🚀 3D 드론 정사영상 열기</a>` : ''}
        </div>
      `;
    }).join('');
  }

  renderActivitiesList() {
    const container = document.getElementById('branch-activities-list');
    if (!container) return;

    if (!this.activitiesData || this.activitiesData.length === 0) {
      container.innerHTML = `
        <div style="font-size: 0.72rem; color: #64748b; padding: 8px 0; text-align: center;">
          등록된 최근 작업일지가 없습니다.
        </div>
      `;
      return;
    }

    container.innerHTML = this.activitiesData.slice(0, 8).map(a => {
      const areaText = (a.area_m2 !== null && a.area_m2 !== undefined) ? `${Number(a.area_m2).toLocaleString()}㎡` : '면적 미입력';
      const harvestText = (a.harvest_kg !== null && a.harvest_kg !== undefined) ? `${Number(a.harvest_kg).toLocaleString()}kg` : '미입력';
      return `
        <div style="background: rgba(15,23,42,0.6); border: 1px solid var(--border-subtle); border-radius: 4px; padding: 8px; margin-bottom: 6px;">
          <div style="font-size: 0.75rem; font-weight: 700; color: #38bdf8;">${a.date || ''} (${a.round || 1}차 작업)${a.needs_check ? ' <span style="color:#fbbf24;">[확인 필요]</span>' : ''}</div>
          <div style="font-size: 0.7rem; color: #cbd5e1; margin-top: 2px;">📍 ${a.location || a.project_title || ''}</div>
          <div style="font-size: 0.7rem; color: #34d399; margin-top: 2px;">수거: ${harvestText} / ${areaText}</div>
        </div>
      `;
    }).join('');
  }

  flyToProject(projId) {
    const proj = this.projectsData.find(p => p.id === projId);
    if (proj && this.map && proj.lat && proj.lng) {
      this.map.flyTo({
        center: [proj.lng, proj.lat],
        zoom: 15.5,
        pitch: 50,
        bearing: 20,
        duration: 2000
      });
    }
  }

  initMap() {
    if (this.map) {
      this.setupMarkers();
      return;
    }

    const b = this.branchData;
    if (!b) return;

    let center = [b.lng, b.lat];
    let initialZoom = 12.0;

    if (this.projectsData.length > 0) {
      let sumLng = b.lng;
      let sumLat = b.lat;
      let count = 1;
      this.projectsData.forEach(p => {
        const pLat = parseFloat(p.lat);
        const pLng = parseFloat(p.lng);
        if (!isNaN(pLat) && !isNaN(pLng)) {
          sumLng += pLng;
          sumLat += pLat;
          count++;
        }
      });
      center = [sumLng / count, sumLat / count];
      initialZoom = 11.2;
    }

    this.map = new maplibregl.Map({
      container: 'map-viewport',
      style: {
        version: 8,
        sources: {
          'satellite-tiles': {
            type: 'raster',
            tiles: [
              'https://mt0.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
              'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
              'https://mt2.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
              'https://mt3.google.com/vt/lyrs=s&x={x}&y={y}&z={z}'
            ],
            tileSize: 256,
            maxzoom: 20
          },
          'hybrid-tiles': {
            type: 'raster',
            tiles: [
              'https://mt0.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
              'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
              'https://mt2.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
              'https://mt3.google.com/vt/lyrs=y&x={x}&y={y}&z={z}'
            ],
            tileSize: 256,
            maxzoom: 20
          }
        },
        layers: [
          {
            id: 'satellite-layer',
            type: 'raster',
            source: 'satellite-tiles',
            minzoom: 0,
            maxzoom: 22,
            paint: { 'raster-opacity': 1.0 }
          }
        ]
      },
      center: center,
      zoom: initialZoom,
      pitch: 30,
      bearing: 0,
      maxPitch: 85,
      antialias: true
    });

    this.map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    this.map.addControl(new maplibregl.ScaleControl({ maxWidth: 100, unit: 'metric' }), 'bottom-left');

    const onMapReady = () => {
      if (this.map) {
        this.map.resize();
        this.setupMarkers();
      }
    };

    if (this.map.loaded()) {
      onMapReady();
    } else {
      this.map.on('load', onMapReady);
    }

    setTimeout(() => { if (this.map) this.map.resize(); }, 300);
    setTimeout(() => { if (this.map) this.map.resize(); }, 1000);

    window.addEventListener('resize', () => {
      if (this.map) this.map.resize();
    });
  }

  setupMarkers() {
    if (!this.map) return;
    const b = this.branchData;
    if (!b) return;

    if (this.markers && this.markers.length) {
      this.markers.forEach(m => m.remove());
    }
    this.markers = [];

    // 1. Branch Office Marker (Zero-Drift Vector)
    const branchWrap = document.createElement('div');
    branchWrap.className = 'hq-svg-marker-wrapper';
    branchWrap.style.width = '96px';
    branchWrap.style.height = '60px';
    branchWrap.style.cursor = 'pointer';
    branchWrap.innerHTML = `
      <svg width="96" height="60" viewBox="0 0 96 60" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block; overflow:visible; filter: drop-shadow(0 2px 6px rgba(0,0,0,0.85));">
        <path d="M 38 35 C 38 35 39 48 48 60 C 57 48 58 35 58 35 A 10 10 0 1 0 38 35 Z" fill="#0284c7" stroke="#ffffff" stroke-width="2"/>
        <circle cx="48" cy="35" r="3.5" fill="#ffffff"/>
        <rect x="4" y="2" width="88" height="23" rx="4" fill="#082f49" stroke="#38bdf8" stroke-width="1.5"/>
        <text x="48" y="17.5" text-anchor="middle" fill="#ffffff" font-family="-apple-system, BlinkMacSystemFont, 'Pretendard', sans-serif" font-size="11" font-weight="800">
          🏛️ ${b.short_name}
        </text>
      </svg>
    `;

    branchWrap.title = `${b.name} [${b.address}]`;

    const branchPopup = new maplibregl.Popup({ offset: [0, -60], closeButton: false, closeOnClick: false }).setHTML(`
      <div style="color: #0f172a; padding: 4px; font-family: Pretendard, sans-serif;">
        <b style="color: #0284c7; font-size: 0.85rem;">🏛️ ${b.name}</b>
        <div style="font-size: 0.75rem; margin-top: 4px;">${b.address}</div>
        <div style="font-size: 0.72rem; color: #64748b; margin-top: 2px;">전화: ${b.tel}</div>
      </div>
    `);

    let bTimer;
    branchWrap.addEventListener('mouseenter', () => {
      clearTimeout(bTimer);
      branchPopup.setLngLat([b.lng, b.lat]).addTo(this.map);
    });
    branchWrap.addEventListener('mouseleave', () => {
      bTimer = setTimeout(() => branchPopup.remove(), 250);
    });

    const bMarker = new maplibregl.Marker({ element: branchWrap, anchor: 'bottom' })
      .setLngLat([b.lng, b.lat])
      .addTo(this.map);
    this.markers.push(bMarker);

    // 2. Project Markers
    this.projectsData.forEach(p => {
      const pWrap = document.createElement('div');
      pWrap.className = 'hq-svg-marker-wrapper';
      pWrap.style.width = '124px';
      pWrap.style.height = '60px';
      pWrap.style.cursor = 'pointer';
      pWrap.title = `${p.title} [${p.location_name}]`;

      let labelText = p.title;
      if (p.id === 'proj-dcs-geumgang-01') labelText = '금산(천내리습지)';
      else if (p.id === 'proj-dcs-doowoong-02') labelText = '태안(두웅습지)';
      else if (p.id === 'proj-jb-crayfish-01') labelText = '완주(미국가재)';
      else if (p.id === 'proj-jb-goldenrod-02') labelText = '익산(양미역취)';
      else if (labelText.length > 9) labelText = labelText.slice(0, 8) + '..';

      pWrap.innerHTML = `
        <svg width="124" height="60" viewBox="0 0 124 60" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block; overflow:visible; filter: drop-shadow(0 2px 6px rgba(0,0,0,0.85));">
          <circle cx="62" cy="60" r="4" fill="none" stroke="#10b981" stroke-width="2">
            <animate attributeName="r" from="4" to="26" dur="2s" repeatCount="indefinite" />
            <animate attributeName="opacity" from="0.9" to="0" dur="2s" repeatCount="indefinite" />
            <animate attributeName="stroke-width" from="2" to="0.5" dur="2s" repeatCount="indefinite" />
          </circle>
          <circle cx="62" cy="60" r="4" fill="none" stroke="#10b981" stroke-width="1.5">
            <animate attributeName="r" from="4" to="26" dur="2s" begin="1s" repeatCount="indefinite" />
            <animate attributeName="opacity" from="0.9" to="0" dur="2s" begin="1s" repeatCount="indefinite" />
            <animate attributeName="stroke-width" from="1.5" to="0.5" dur="2s" begin="1s" repeatCount="indefinite" />
          </circle>
          <path d="M 52 35 C 52 35 53 48 62 60 C 71 48 72 35 72 35 A 10 10 0 1 0 52 35 Z" fill="#10b981" stroke="#ffffff" stroke-width="2"/>
          <circle cx="62" cy="35" r="3.5" fill="#ffffff"/>
          <rect x="3" y="2" width="118" height="23" rx="4" fill="#022c22" stroke="#34d399" stroke-width="1.5"/>
          <text x="62" y="17.5" text-anchor="middle" fill="#a7f3d0" font-family="-apple-system, BlinkMacSystemFont, 'Pretendard', sans-serif" font-size="10.2" font-weight="800">
            🌿 ${labelText}
          </text>
        </svg>
      `;

      const confirmedArea = Number(p.confirmed_area_m2 ?? p.total_area_m2) || 0;
      const unverifiedArea = Number(p.unverified_area_m2) || 0;
      const areaSummary = unverifiedArea > 0
        ? `확인된 면적 ${confirmedArea.toLocaleString()}㎡ / 확인 필요 ${unverifiedArea.toLocaleString()}㎡`
        : `확인된 면적 ${confirmedArea.toLocaleString()}㎡`;
      const projectPopup = new maplibregl.Popup({ offset: [0, -60], closeButton: false, closeOnClick: false }).setHTML(`
        <div style="color: #0f172a; padding: 6px; font-family: Pretendard, sans-serif; max-width: 240px;">
          <b style="color: #059669; font-size: 0.88rem;">🌿 ${p.title}</b>
          <div style="font-size: 0.74rem; margin-top: 4px; color: #334155;">📍 위치: ${p.location_name}</div>
          <div style="font-size: 0.72rem; color: #d97706; margin-top: 2px;">🎯 대상종: ${Array.isArray(p.target_species) ? p.target_species.join(', ') : p.target_species}</div>
          <div style="font-size: 0.72rem; color: #0284c7; font-weight: 700; margin-top: 4px;">📐 ${areaSummary}</div>
          <div style="font-size: 0.72rem; color: #059669; font-weight: 700; margin-top: 2px;">📊 수거 ${(Number(p.total_harvest_kg) || 0).toLocaleString()}kg</div>
          ${p.live_dashboard_url ? `<a href="${p.live_dashboard_url}" target="_blank" style="display: inline-block; margin-top: 6px; padding: 4px 8px; background: #0284c7; color: #fff; font-size: 0.72rem; font-weight: 700; text-decoration: none; border-radius: 4px; width: 100%; text-align: center; box-sizing: border-box;">🚀 3D 드론 정사영상 열기</a>` : ''}
        </div>
      `);

      let pTimer;
      pWrap.addEventListener('mouseenter', () => {
        clearTimeout(pTimer);
        projectPopup.setLngLat([p.lng, p.lat]).addTo(this.map);
      });
      pWrap.addEventListener('mouseleave', () => {
        pTimer = setTimeout(() => projectPopup.remove(), 250);
      });

      pWrap.addEventListener('click', () => {
        this.flyToProject(p.id);
      });

      const pMarker = new maplibregl.Marker({ element: pWrap, anchor: 'bottom' })
        .setLngLat([p.lng, p.lat])
        .addTo(this.map);
      this.markers.push(pMarker);
    });
  }
}

window.BranchMonitorApp = BranchMonitorApp;
