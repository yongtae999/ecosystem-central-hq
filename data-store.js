/**
 * Central Data Store & Auto-Rollup Module
 * Manages Projects and Activity Logs via LocalStorage (v6) + Seed JSON
 * Computes all project, branch, and national totals directly from non-deleted activity logs.
 */

class DataStore {
  constructor() {
    this.branches = [];
    this.projects = [];
    this.activities = [];
    this.species = [];

    // v6: 정정된 data/*.json 기준 신규 스토리지 키
    this.STORAGE_KEY_PROJECTS = 'wma_ecosystem_projects_v6';
    this.STORAGE_KEY_ACTIVITIES = 'wma_ecosystem_activities_v6';

    // v5: 이전 로컬 키 (삭제하지 않고 유지, JSON에 없는 항목만 관리자 선택 가져오기 대상으로 노출)
    this.LEGACY_KEY_PROJECTS = 'wma_ecosystem_projects_v5';
    this.LEGACY_KEY_ACTIVITIES = 'wma_ecosystem_activities_v5';
    this.STORAGE_KEY_LEGACY_HANDLED = 'wma_ecosystem_v5_handled_ids_v6';

    this.legacyV5Candidates = { projects: [], activities: [] };
  }

  getSpeciesMeta(name) {
    if (!name) return null;
    const exact = this.species.find(s => s.name === name);
    if (exact) return exact;
    if (name === '붉은귀거북') {
      return this.species.find(s => s.name === '붉은귀거북속 전종') || null;
    }
    return null;
  }

  isAnimalSpecies(name) {
    const meta = this.getSpeciesMeta(name);
    if (meta) return meta.unit_type === '개체수·kg';
    return ['붉은귀거북', '황소개구리', '뉴트리아', '미국가재', '배스', '블루길', '강준치', '송어', '거북', '개미', '매미', '말벌', '메뚜기'].some(k => String(name || '').includes(k));
  }

  getNextRoundForProject(projectId, dateStr) {
    const projActs = this.getActiveActivities()
      .filter(a => a.project_id === projectId)
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    if (!dateStr) return projActs.length + 1;
    let rank = 1;
    projActs.forEach(a => {
      if (a.date && a.date <= dateStr) rank += 1;
    });
    return rank;
  }

  /**
   * 작업일지 입력값 검증 (2단계 B항)
   */
  validateActivityInput(input, project) {
    const errors = [];
    const warnings = [];

    if (!input.branch_id) errors.push('소속 지부를 선택해 주세요.');
    if (!input.date) errors.push('작업 일자를 입력해 주세요.');

    const workers = Number(input.worker_count);
    if (isNaN(workers) || workers < 1) {
      errors.push('투입 인원은 1명 이상이어야 합니다.');
    }

    if (input.area_m2 !== null && input.area_m2 !== undefined && input.area_m2 !== '') {
      const areaVal = Number(input.area_m2);
      if (isNaN(areaVal) || areaVal < 0) errors.push('작업 면적은 0 이상이어야 합니다.');
    }

    if (input.work_hours !== null && input.work_hours !== undefined && input.work_hours !== '') {
      const hVal = Number(input.work_hours);
      if (isNaN(hVal) || hVal < 0) errors.push('실작업 시간은 0 이상이어야 합니다.');
    }

    if (Array.isArray(input.species_results)) {
      input.species_results.forEach((sr, idx) => {
        if (sr.kg !== null && sr.kg !== undefined && sr.kg !== '' && Number(sr.kg) < 0) {
          errors.push(`대상종 #${idx + 1}의 수거량(kg)은 0 이상이어야 합니다.`);
        }
        if (sr.count !== null && sr.count !== undefined && sr.count !== '' && Number(sr.count) < 0) {
          errors.push(`대상종 #${idx + 1}의 개체수는 0 이상이어야 합니다.`);
        }
      });
    }

    // 좌표 십진수 범위 검증 (위도 33~39, 경도 124~132)
    const hasLat = input.lat !== null && input.lat !== undefined && input.lat !== '';
    const hasLng = input.lng !== null && input.lng !== undefined && input.lng !== '';
    if (hasLat || hasLng) {
      const lat = Number(input.lat);
      const lng = Number(input.lng);
      if (!hasLat || !hasLng || isNaN(lat) || isNaN(lng)) {
        errors.push('위도와 경도를 모두 십진수 숫자로 입력해 주세요.');
      } else {
        if (lat < 33 || lat > 39) errors.push('위도는 33 ~ 39 범위의 십진수여야 합니다.');
        if (lng < 124 || lng > 132) errors.push('경도는 124 ~ 132 범위의 십진수여야 합니다.');
      }
    }

    // 작업일이 사업기간(period_start ~ period_end) 안인지 확인
    if (project && input.date) {
      const ps = project.period_start || '';
      const pe = project.period_end || '';
      const fullStart = /^\d{4}-\d{2}-\d{2}$/.test(ps) ? ps : (/^\d{4}-\d{2}$/.test(ps) ? `${ps}-01` : '');
      const fullEnd = /^\d{4}-\d{2}-\d{2}$/.test(pe) ? pe : (/^\d{4}-\d{2}$/.test(pe) ? `${pe}-31` : '');
      if (fullStart && input.date < fullStart) {
        warnings.push(`작업일(${input.date})이 사업 시작일(${ps})보다 이전입니다.`);
      }
      if (fullEnd && input.date > fullEnd) {
        warnings.push(`작업일(${input.date})이 사업 종료일(${pe})보다 이후입니다.`);
      }
    }

    return { valid: errors.length === 0, errors, warnings };
  }

  /**
   * 예전 하드코딩 필터에 걸리던 활동인지 판별 (v5 가져오기 목록에서 deleted: true 표시용)
   */
  matchesLegacyHardcodedFilter(act) {
    if (!act) return false;
    if (act.id === 'act-dcs-02') return true;
    const d = String(act.date || '');
    if (d.includes('04-30') || d.includes('04/30') || d.includes('4월 30') || d.includes('4월30')) return true;
    if (act.work_type && String(act.work_type).includes('계약')) return true;
    return false;
  }

  /**
   * 활동 1건의 수거량(kg) 계산: species_results가 있으면 그 kg 합계 사용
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

  /**
   * 값이 비어 있는 작업일지(예: 두웅 10/7, 10/15 결과표 미확인) 판별
   */
  isActivityUnentered(act) {
    if (!act) return true;
    const noWorkers = act.worker_count === null || act.worker_count === undefined || act.worker_count === '';
    const harvest = this.computeActivityHarvestKg(act);
    const noHarvest = harvest === null;
    const noArea = act.area_m2 === null || act.area_m2 === undefined || act.area_m2 === '';
    return noWorkers && noHarvest && noArea;
  }

  /**
   * 사업기간 포맷 (period_start ~ period_end 우선)
   */
  formatProjectPeriod(proj) {
    if (!proj) return '';
    if (proj.period_start || proj.period_end) {
      return `${proj.period_start || '미입력'} ~ ${proj.period_end || '미입력'}`;
    }
    return proj.period || '';
  }

  /**
   * 삭제되지 않은(deleted !== true) 작업일지만 반환
   */
  getActiveActivities() {
    return this.activities.filter(a => a && a.deleted !== true);
  }

  /**
   * 작업일지 스키마 정규화 (harvest_kg를 species_results 합계로 동기화)
   */
  normalizeActivity(act) {
    if (!act) return act;
    const normalized = Object.assign({
      round: null,
      start_time: '',
      end_time: '',
      work_hours: null,
      species_results: [],
      note: '',
      source: '',
      needs_check: false,
      deleted: false
    }, act);

    if (Array.isArray(normalized.species_results) && normalized.species_results.length > 0) {
      normalized.harvest_kg = this.computeActivityHarvestKg(normalized);
    }
    return normalized;
  }

  async loadInitialData() {
    const t = Date.now();
    try {
      // 1. Branches & Species Seed Data (Always fresh from server)
      const [bRes, sRes] = await Promise.all([
        fetch(`data/branches.json?t=${t}`),
        fetch(`data/species.json?t=${t}`).catch(() => null)
      ]);
      this.branches = await bRes.json();
      if (sRes && sRes.ok) {
        this.species = await sRes.json();
      } else {
        this.species = [];
      }

      // 2. Projects Data (Seed JSON + v6 user-added projects)
      const pRes = await fetch(`data/projects.json?t=${t}`);
      const seedProjects = await pRes.json();

      const localProjectsRaw = localStorage.getItem(this.STORAGE_KEY_PROJECTS);
      if (localProjectsRaw) {
        try {
          const localProjects = JSON.parse(localProjectsRaw);
          const userAddedProjects = Array.isArray(localProjects)
            ? localProjects.filter(lp => lp && !seedProjects.some(sp => sp.id === lp.id))
            : [];
          this.projects = [...seedProjects, ...userAddedProjects];
        } catch (e) {
          this.projects = [...seedProjects];
        }
      } else {
        // v6 최초 시작: 정정된 data/projects.json에서만 시작 (v5 자동 병합 금지)
        this.projects = [...seedProjects];
      }
      this.saveProjects();

      // 3. Activities Data (Seed JSON + v6 user-added activities, 하드코딩 필터 제거 -> deleted === true만 제외)
      const aRes = await fetch(`data/national_activities.json?t=${t}`);
      const seedActivitiesRaw = await aRes.json();
      const seedActivities = seedActivitiesRaw.map(a => this.normalizeActivity(a));

      const localActivitiesRaw = localStorage.getItem(this.STORAGE_KEY_ACTIVITIES);
      if (localActivitiesRaw) {
        try {
          const localActs = JSON.parse(localActivitiesRaw);
          const userAddedActs = Array.isArray(localActs)
            ? localActs
                .filter(la => la && !seedActivities.some(sa => sa.id === la.id))
                .map(la => this.normalizeActivity(la))
            : [];
          this.activities = [...seedActivities, ...userAddedActs];
        } catch (e) {
          this.activities = [...seedActivities];
        }
      } else {
        // v6 최초 시작: 정정된 data/national_activities.json에서만 시작
        this.activities = [...seedActivities];
      }
      this.saveActivities();

      // 4. v5 이전 로컬 자료 스캔 (자동 병합하지 않고 관리자 선택 가져오기 목록으로 준비)
      this.scanLegacyV5Data(seedProjects, seedActivities);

      // 5. 실적 자동 합산 실행
      this.recalculateBranchStats();

      // 6. Initialize Sync Manager (Firebase 설정 없으면 로컬 저장 모드로 동작)
      if (window.cloudSync) {
        window.cloudSync.init().then(() => {
          window.cloudSync.subscribeToCloudData((remoteData) => {
            this.handleRemoteCloudSync(remoteData);
          });
        });
      }

      return {
        branches: this.branches,
        projects: this.projects,
        activities: this.getActiveActivities(),
        species: this.species
      };
    } catch (err) {
      console.error('DataStore load error:', err);
      return { branches: [], projects: [], activities: [] };
    }
  }

  /**
   * 기존 v5 로컬 키를 삭제하지 않고 읽어, 현재 JSON/v6에 없는 항목만 후보 목록으로 구성
   */
  scanLegacyV5Data(seedProjects = [], seedActivities = []) {
    const handledRaw = localStorage.getItem(this.STORAGE_KEY_LEGACY_HANDLED);
    let handled = { projects: [], activities: [] };
    if (handledRaw) {
      try {
        handled = Object.assign(handled, JSON.parse(handledRaw));
      } catch (e) {}
    }

    const existingProjIds = new Set([
      ...seedProjects.map(p => p.id),
      ...this.projects.map(p => p.id),
      ...(handled.projects || [])
    ]);
    const existingActIds = new Set([
      ...seedActivities.map(a => a.id),
      ...this.activities.map(a => a.id),
      ...(handled.activities || [])
    ]);

    const candidateProjects = [];
    const v5ProjRaw = localStorage.getItem(this.LEGACY_KEY_PROJECTS);
    if (v5ProjRaw) {
      try {
        const v5Projs = JSON.parse(v5ProjRaw);
        if (Array.isArray(v5Projs)) {
          v5Projs.forEach(p => {
            if (p && p.id && !existingProjIds.has(p.id)) {
              candidateProjects.push(Object.assign({}, p));
            }
          });
        }
      } catch (e) {}
    }

    const candidateActivities = [];
    const v5ActRaw = localStorage.getItem(this.LEGACY_KEY_ACTIVITIES);
    if (v5ActRaw) {
      try {
        const v5Acts = JSON.parse(v5ActRaw);
        if (Array.isArray(v5Acts)) {
          v5Acts.forEach(a => {
            if (a && a.id && !existingActIds.has(a.id)) {
              const matchedOldFilter = this.matchesLegacyHardcodedFilter(a);
              candidateActivities.push(Object.assign({}, a, {
                deleted: matchedOldFilter ? true : Boolean(a.deleted),
                legacy_filter_matched: matchedOldFilter
              }));
            }
          });
        }
      } catch (e) {}
    }

    this.legacyV5Candidates = {
      projects: candidateProjects,
      activities: candidateActivities
    };
  }

  getLegacyV5Count() {
    return (this.legacyV5Candidates.projects.length || 0) + (this.legacyV5Candidates.activities.length || 0);
  }

  markLegacyV5Handled(type, id) {
    const handledRaw = localStorage.getItem(this.STORAGE_KEY_LEGACY_HANDLED);
    let handled = { projects: [], activities: [] };
    if (handledRaw) {
      try {
        handled = Object.assign(handled, JSON.parse(handledRaw));
      } catch (e) {}
    }
    if (!handled[type]) handled[type] = [];
    if (!handled[type].includes(id)) {
      handled[type].push(id);
    }
    localStorage.setItem(this.STORAGE_KEY_LEGACY_HANDLED, JSON.stringify(handled));
    this.legacyV5Candidates[type] = this.legacyV5Candidates[type].filter(item => item.id !== id);
  }

  importLegacyV5Project(projectId) {
    const item = this.legacyV5Candidates.projects.find(p => p.id === projectId);
    if (!item) return null;

    const imported = Object.assign({}, item);
    if (imported.total_area_m2 !== undefined) {
      imported.legacy_total_area_m2 = imported.total_area_m2;
      delete imported.total_area_m2;
    }
    if (imported.total_harvest_kg !== undefined) {
      imported.legacy_total_harvest_kg = imported.total_harvest_kg;
      delete imported.total_harvest_kg;
    }
    if (!imported.period_start && imported.period) {
      const parts = String(imported.period).split('~').map(s => s.trim().replace(/\./g, '-'));
      imported.period_start = parts[0] || '';
      imported.period_end = parts[1] || '';
    }

    this.projects.unshift(imported);
    this.markLegacyV5Handled('projects', projectId);
    this.saveProjects();
    return imported;
  }

  importLegacyV5Activity(activityId) {
    const item = this.legacyV5Candidates.activities.find(a => a.id === activityId);
    if (!item) return null;

    const imported = this.normalizeActivity(Object.assign({}, item, {
      deleted: item.deleted === true
    }));
    delete imported.legacy_filter_matched;

    this.activities.unshift(imported);
    this.markLegacyV5Handled('activities', activityId);
    this.saveActivities();
    return imported;
  }

  dismissLegacyV5Item(type, id) {
    this.markLegacyV5Handled(type, id);
  }

  handleRemoteCloudSync(remoteData) {
    let hasChanges = false;

    if (remoteData.projects && Array.isArray(remoteData.projects)) {
      remoteData.projects.forEach(rp => {
        const idx = this.projects.findIndex(p => p.id === rp.id);
        if (idx >= 0) {
          this.projects[idx] = Object.assign({}, this.projects[idx], rp);
          hasChanges = true;
        } else {
          this.projects.unshift(rp);
          hasChanges = true;
        }
      });
    }

    if (remoteData.activities && Array.isArray(remoteData.activities)) {
      remoteData.activities.forEach(ra => {
        const normalized = this.normalizeActivity(ra);
        const idx = this.activities.findIndex(a => a.id === normalized.id);
        if (idx >= 0) {
          this.activities[idx] = Object.assign({}, this.activities[idx], normalized);
          hasChanges = true;
        } else {
          this.activities.unshift(normalized);
          hasChanges = true;
        }
      });
    }

    if (remoteData.newProject) {
      const np = remoteData.newProject;
      if (!this.projects.some(p => p.id === np.id)) {
        this.projects.unshift(np);
        hasChanges = true;
      }
    }

    if (remoteData.updatedProject) {
      const up = remoteData.updatedProject;
      const idx = this.projects.findIndex(p => p.id === up.id);
      if (idx >= 0) {
        this.projects[idx] = Object.assign({}, this.projects[idx], up);
        hasChanges = true;
      }
    }

    if (remoteData.deletedProjectId) {
      const delId = remoteData.deletedProjectId;
      const initialLen = this.projects.length;
      this.projects = this.projects.filter(p => p.id !== delId);
      if (this.projects.length !== initialLen) {
        hasChanges = true;
      }
    }

    if (remoteData.newActivity) {
      const na = this.normalizeActivity(remoteData.newActivity);
      if (!this.activities.some(a => a.id === na.id)) {
        this.activities.unshift(na);
        hasChanges = true;
      }
    }

    if (hasChanges) {
      this.recalculateBranchStats();
      localStorage.setItem(this.STORAGE_KEY_PROJECTS, JSON.stringify(this.projects));
      localStorage.setItem(this.STORAGE_KEY_ACTIVITIES, JSON.stringify(this.activities));
      window.dispatchEvent(new CustomEvent('wma_data_synced', { detail: remoteData }));
    }
  }

  saveProjects() {
    this.recalculateBranchStats();
    localStorage.setItem(this.STORAGE_KEY_PROJECTS, JSON.stringify(this.projects));
  }

  saveActivities() {
    this.recalculateBranchStats();
    localStorage.setItem(this.STORAGE_KEY_ACTIVITIES, JSON.stringify(this.activities));
  }

  /**
   * 1단계 A항 핵심: 모든 사업·지부·전국 누계를 작업일지(activities)에서 project_id별로 자동 합산
   * projects.json의 legacy_total_area_m2, legacy_total_harvest_kg는 계산에 일절 사용하지 않음
   */
  recalculateBranchStats() {
    const activeActivities = this.getActiveActivities();
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // 1. Project-level rollup from activities
    this.projects.forEach(p => {
      const projActs = activeActivities.filter(a => a.project_id === p.id);

      let confirmedArea = 0;
      let unverifiedArea = 0;
      let areaOnlyMissingCount = 0;
      let totalHarvest = 0;
      let totalWorkers = 0;
      let totalAnimalCount = 0;
      let hasAnimalCountRecorded = false;
      let unenteredCount = 0;
      let needsCheckActsCount = 0;
      let lastActivityDate = null;
      const speciesTotals = {};
      const speciesCountTotals = {};
      const speciesCountRecorded = {};

      projActs.forEach(a => {
        const isEmpty = this.isActivityUnentered(a);
        if (isEmpty) {
          unenteredCount += 1;
        }
        if (a.needs_check === true) {
          needsCheckActsCount += 1;
        }
        if (a.date && /^\d{4}-\d{2}-\d{2}$/.test(a.date)) {
          if (!lastActivityDate || a.date > lastActivityDate) {
            lastActivityDate = a.date;
          }
        }

        // 면적 집계: needs_check === true(또는 area_needs_check === true)인 면적은 확정 누계에서 제외하고 별도 집계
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

        // 수거량 및 동물류 개체수: species_results 합계 우선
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
            if (sr.count !== null && sr.count !== undefined && sr.count !== '') {
              const cntVal = Number(sr.count);
              if (!isNaN(cntVal)) {
                hasAnimalCountRecorded = true;
                speciesCountRecorded[sr.species] = true;
                totalAnimalCount += cntVal;
                speciesCountTotals[sr.species] = (speciesCountTotals[sr.species] || 0) + cntVal;
              }
            }
          });
          a.harvest_kg = actHarvest;
          totalHarvest += actHarvest;
        } else if (!isEmpty && a.harvest_kg !== null && a.harvest_kg !== undefined && a.harvest_kg !== '') {
          const hVal = Number(a.harvest_kg) || 0;
          totalHarvest += hVal;
        }
      });

      const workCount = projActs.length;
      const enteredCount = workCount - unenteredCount;

      // 마지막 작업일지 입력일 및 경과일 계산 (진행 중 사업 14일 이상 미입력 경고)
      let daysSinceLastActivity = null;
      if (lastActivityDate) {
        const lastDt = new Date(`${lastActivityDate}T00:00:00`);
        if (!isNaN(lastDt.getTime())) {
          daysSinceLastActivity = Math.max(0, Math.floor((today.getTime() - lastDt.getTime()) / 86400000));
        }
      }
      const isStale14d = p.status === 'ongoing' && (daysSinceLastActivity === null || daysSinceLastActivity >= 14);

      // 진행률 1: 사업기간 경과율 (%)
      let periodProgressPct = null;
      if (p.period_start && p.period_end && /^\d{4}-\d{2}-\d{2}$/.test(p.period_start) && /^\d{4}-\d{2}-\d{2}$/.test(p.period_end)) {
        const sDt = new Date(`${p.period_start}T00:00:00`);
        const eDt = new Date(`${p.period_end}T00:00:00`);
        const span = eDt.getTime() - sDt.getTime();
        if (span > 0) {
          const elapsed = today.getTime() - sDt.getTime();
          periodProgressPct = Math.round(Math.max(0, Math.min(100, (elapsed / span) * 100)));
        }
      }

      // 진행률 2: 목표 대비 실적률 (%)
      let targetProgressPct = null;
      let targetProgressBasis = '';
      if (Number(p.target_area_m2) > 0) {
        targetProgressPct = Math.round((confirmedArea / Number(p.target_area_m2)) * 1000) / 10;
        targetProgressBasis = '면적';
      } else if (Number(p.target_harvest_kg) > 0) {
        targetProgressPct = Math.round((totalHarvest / Number(p.target_harvest_kg)) * 1000) / 10;
        targetProgressBasis = '수거량';
      } else if (Number(p.target_animal_count) > 0) {
        targetProgressPct = Math.round((totalAnimalCount / Number(p.target_animal_count)) * 1000) / 10;
        targetProgressBasis = '개체수';
      }

      // 확인 필요 건수 집계
      let projNeedsCheckCount = needsCheckActsCount;
      if (p.needs_check) projNeedsCheckCount += 1;
      if (p.contract_method_needs_check) projNeedsCheckCount += 1;
      if (p.drone_flights_needs_check) projNeedsCheckCount += 1;
      if (Array.isArray(p.features_needs_check)) projNeedsCheckCount += p.features_needs_check.length;

      // total_area_m2는 확인된 확정 면적만 반영, 확인 필요 면적은 unverified_area_m2로 분리
      p.confirmed_area_m2 = confirmedArea;
      p.unverified_area_m2 = unverifiedArea;
      p.total_area_m2 = confirmedArea;
      p.area_only_missing_count = areaOnlyMissingCount;
      p.area_missing_count = areaOnlyMissingCount + unenteredCount;
      p.total_harvest_kg = totalHarvest;
      p.total_animal_count = totalAnimalCount;
      p.has_animal_count_recorded = hasAnimalCountRecorded;
      p.total_workers = totalWorkers;
      p.work_count = workCount;
      p.entered_work_count = enteredCount;
      p.unentered_work_count = unenteredCount;
      p.needs_check_activities_count = needsCheckActsCount;
      p.needs_check_total_count = projNeedsCheckCount;
      p.species_totals = speciesTotals;
      p.species_count_totals = speciesCountTotals;
      p.species_count_recorded = speciesCountRecorded;
      p.last_activity_date = lastActivityDate;
      p.days_since_last_activity = daysSinceLastActivity;
      p.is_stale_14d = isStale14d;
      p.period_progress_pct = periodProgressPct;
      p.target_progress_pct = targetProgressPct;
      p.target_progress_basis = targetProgressBasis;
      p.period = this.formatProjectPeriod(p);

      // status_label 자동 생성
      if (workCount > 0) {
        const stateWord = p.status === 'completed' ? '완료' : '진행';
        const areaText = unverifiedArea > 0
          ? `누적 작업면적(중복 포함) ${confirmedArea.toLocaleString()}㎡ / 확인 필요 ${unverifiedArea.toLocaleString()}㎡`
          : `누적 작업면적(중복 포함) ${confirmedArea.toLocaleString()}㎡`;
        const workCountText = unenteredCount > 0
          ? `작업 ${workCount}회(실적 입력 ${enteredCount}회) ${stateWord}`
          : `${workCount}차 작업 ${stateWord}`;
        p.status_label = `${workCountText}, ${areaText} · 수거 ${totalHarvest.toLocaleString()}kg`;
      } else {
        if (p.status === 'pending') {
          p.status_label = '미실시 (작업 준비 대기)';
        } else if (p.status === 'completed') {
          p.status_label = '사업 완료 (작업일지 미등록)';
        } else {
          p.status_label = '진행 중 (작업일지 미등록)';
        }
      }
    });

    // 2. Branch-level rollup from projects
    this.branches.forEach(b => {
      b.active_projects_count = 0; // 진행 중(ongoing) 사업 수
      b.ongoing_projects_count = 0;
      b.completed_projects_count = 0;
      b.pending_projects_count = 0;
      b.total_projects_count = 0;
      b.confirmed_work_area_m2 = 0;
      b.unverified_work_area_m2 = 0;
      b.total_work_area_m2 = 0;
      b.area_only_missing_count = 0;
      b.area_missing_count = 0;
      b.total_harvest_kg = 0;
      b.total_animal_count = 0;
      b.has_animal_count_recorded = false;
      b.total_workers = 0;
      b.total_work_count = 0;
      b.entered_work_count = 0;
      b.unentered_work_count = 0;
      b.total_contract_amount = 0;
      b.needs_check_count = 0;
      b._periodProgressSum = 0;
      b._periodProgressCnt = 0;
      b._targetProgressSum = 0;
      b._targetProgressCnt = 0;
      if (!b.is_hq) {
        b.status = 'standby';
      }
    });

    this.projects.forEach(p => {
      const b = this.branches.find(br => br.id === p.branch_id);
      if (b) {
        b.total_projects_count += 1;
        if (p.status === 'ongoing') {
          b.ongoing_projects_count += 1;
          b.active_projects_count += 1;
        } else if (p.status === 'completed') {
          b.completed_projects_count += 1;
        } else {
          b.pending_projects_count += 1;
        }

        b.confirmed_work_area_m2 += (Number(p.confirmed_area_m2) || 0);
        b.unverified_work_area_m2 += (Number(p.unverified_area_m2) || 0);
        b.total_work_area_m2 += (Number(p.confirmed_area_m2) || 0);
        b.area_only_missing_count += (Number(p.area_only_missing_count) || 0);
        b.area_missing_count += (Number(p.area_missing_count) || 0);
        b.total_harvest_kg += (Number(p.total_harvest_kg) || 0);
        b.total_animal_count += (Number(p.total_animal_count) || 0);
        if (p.has_animal_count_recorded) b.has_animal_count_recorded = true;
        b.total_workers += (Number(p.total_workers) || 0);
        b.total_work_count += (Number(p.work_count) || 0);
        b.entered_work_count += (Number(p.entered_work_count) || 0);
        b.unentered_work_count += (Number(p.unentered_work_count) || 0);
        b.total_contract_amount += (Number(p.contract_amount) || 0);
        b.needs_check_count += (Number(p.needs_check_total_count) || 0);

        if (p.period_progress_pct !== null && p.period_progress_pct !== undefined) {
          b._periodProgressSum += p.period_progress_pct;
          b._periodProgressCnt += 1;
        }
        if (p.target_progress_pct !== null && p.target_progress_pct !== undefined) {
          b._targetProgressSum += p.target_progress_pct;
          b._targetProgressCnt += 1;
        }
      }
    });

    // 지부 상태 및 평균 진행률 계산
    this.branches.forEach(b => {
      b.avg_period_progress_pct = b._periodProgressCnt > 0 ? Math.round(b._periodProgressSum / b._periodProgressCnt) : null;
      b.avg_target_progress_pct = b._targetProgressCnt > 0 ? Math.round((b._targetProgressSum / b._targetProgressCnt) * 10) / 10 : null;
      delete b._periodProgressSum;
      delete b._periodProgressCnt;
      delete b._targetProgressSum;
      delete b._targetProgressCnt;
      if (b.is_hq) return;
      if (b.ongoing_projects_count > 0) {
        b.status = 'ongoing';
      } else if (b.completed_projects_count > 0 || b.total_projects_count > 0) {
        b.status = 'completed';
      } else {
        b.status = 'standby';
      }
    });
  }

  /**
   * 전국 통합 집계 요약 반환
   */
  getNationalSummary() {
    const nonHq = this.branches.filter(b => !b.is_hq);
    const activeActivities = this.getActiveActivities();

    let confirmedArea = 0;
    let unverifiedArea = 0;
    let areaOnlyMissingCount = 0;
    let areaMissingCount = 0;
    let totalHarvest = 0;
    let totalWorkers = 0;
    let totalWorkCount = 0;
    let enteredWorkCount = 0;
    let unenteredCount = 0;
    let ongoingProjectsCount = 0;
    let completedProjectsCount = 0;
    let pendingProjectsCount = 0;
    const unverifiedOngoingBranchSet = new Set();

    this.projects.forEach(p => {
      confirmedArea += (Number(p.confirmed_area_m2) || 0);
      unverifiedArea += (Number(p.unverified_area_m2) || 0);
      areaOnlyMissingCount += (Number(p.area_only_missing_count) || 0);
      areaMissingCount += (Number(p.area_missing_count) || 0);
      totalHarvest += (Number(p.total_harvest_kg) || 0);
      totalWorkers += (Number(p.total_workers) || 0);
      totalWorkCount += (Number(p.work_count) || 0);
      enteredWorkCount += (Number(p.entered_work_count) || 0);
      unenteredCount += (Number(p.unentered_work_count) || 0);

      if (p.status === 'ongoing') {
        ongoingProjectsCount += 1;
        if (p.needs_check) {
          const br = this.branches.find(b => b.id === p.branch_id);
          unverifiedOngoingBranchSet.add(br ? br.short_name : (p.branch_name || '지부'));
        }
      } else if (p.status === 'completed') {
        completedProjectsCount += 1;
      } else {
        pendingProjectsCount += 1;
      }
    });

    // 종별 수거량 합산 (실적이 0보다 큰 종만 포함, 미입력 건수 별도 집계)
    const speciesTotals = {};
    let speciesUnenteredCount = 0;
    activeActivities.forEach(a => {
      if (this.isActivityUnentered(a)) {
        speciesUnenteredCount += 1;
        return;
      }
      if (Array.isArray(a.species_results) && a.species_results.length > 0) {
        a.species_results.forEach(sr => {
          if (!sr || !sr.species) return;
          const kgVal = Number(sr.kg) || 0;
          if (kgVal > 0) {
            speciesTotals[sr.species] = (speciesTotals[sr.species] || 0) + kgVal;
          }
        });
      }
    });

    const ongoingBranchesCount = nonHq.filter(b => b.status === 'ongoing').length;
    const completedBranchesCount = nonHq.filter(b => b.status === 'completed').length;
    const standbyBranchesCount = nonHq.filter(b => b.status === 'standby').length;
    const unverifiedOngoingBranches = Array.from(unverifiedOngoingBranchSet);

    return {
      confirmedArea,
      unverifiedArea,
      totalArea: confirmedArea,
      areaOnlyMissingCount,
      areaMissingCount,
      totalHarvest,
      totalWorkers,
      totalWorkCount,
      enteredWorkCount,
      unenteredCount,
      ongoingProjectsCount,
      completedProjectsCount,
      pendingProjectsCount,
      totalProjectsCount: this.projects.length,
      ongoingBranchesCount,
      completedBranchesCount,
      standbyBranchesCount,
      unverifiedOngoingBranches,
      speciesTotals,
      speciesUnenteredCount
    };
  }

  addProject(newProj) {
    newProj.id = `proj-${newProj.branch_id}-${Date.now()}`;
    newProj.updated_at = new Date().toISOString();
    this.projects.unshift(newProj);
    this.saveProjects();

    if (window.cloudSync) {
      window.cloudSync.syncProject(newProj);
    }
    return newProj;
  }

  updateProject(updatedProj) {
    const idx = this.projects.findIndex(p => p.id === updatedProj.id);
    if (idx >= 0) {
      const existing = this.projects[idx];
      this.projects[idx] = Object.assign({}, existing, updatedProj, {
        updated_at: new Date().toISOString()
      });
      this.saveProjects();

      if (window.cloudSync) {
        window.cloudSync.syncProjectUpdate(this.projects[idx]);
      }
      return this.projects[idx];
    }
    return null;
  }

  deleteProject(projectId) {
    const targetProj = this.projects.find(p => p.id === projectId);
    if (!targetProj) return false;

    this.projects = this.projects.filter(p => p.id !== projectId);
    this.saveProjects();

    if (window.cloudSync) {
      window.cloudSync.syncProjectDelete(projectId);
    }
    return true;
  }

  addActivity(newAct) {
    newAct.id = `act-${Date.now()}`;
    newAct.updated_at = new Date().toISOString();
    const normalized = this.normalizeActivity(newAct);
    this.activities.unshift(normalized);
    this.saveActivities();

    if (window.cloudSync) {
      window.cloudSync.syncActivity(normalized);
    }
    return normalized;
  }

  softDeleteActivity(activityId) {
    const act = this.activities.find(a => a.id === activityId);
    if (!act) return false;
    act.deleted = true;
    act.updated_at = new Date().toISOString();
    this.saveActivities();
    return true;
  }

  /**
   * 지부 JSON 백업 파일 분석 (중복 제거, 같은 id는 최신 수정일 우선 추천, 충돌 목록 반환)
   */
  analyzeJsonBackupImport(bundle) {
    if (!bundle || typeof bundle !== 'object') {
      throw new Error('올바른 JSON 백업 형식이 아닙니다.');
    }
    const incomingProjects = Array.isArray(bundle.projects) ? bundle.projects : [];
    const incomingActivities = Array.isArray(bundle.activities) ? bundle.activities : [];
    const fallbackTs = bundle.exported_at || '';

    const stripComputed = (obj) => {
      const clone = Object.assign({}, obj);
      ['total_area_m2', 'confirmed_area_m2', 'unverified_area_m2', 'area_only_missing_count', 'area_missing_count',
       'total_harvest_kg', 'total_animal_count', 'has_animal_count_recorded', 'total_workers', 'work_count',
       'entered_work_count', 'unentered_work_count', 'needs_check_activities_count', 'needs_check_total_count',
       'species_totals', 'species_count_totals', 'species_count_recorded', 'last_activity_date',
       'days_since_last_activity', 'is_stale_14d', 'period_progress_pct', 'target_progress_pct',
       'target_progress_basis', 'status_label', 'updated_at'].forEach(k => delete clone[k]);
      return JSON.stringify(clone);
    };

    const newProjects = [];
    const newActivities = [];
    const conflicts = [];
    let unchangedCount = 0;

    incomingProjects.forEach(ip => {
      if (!ip || !ip.id) return;
      const existing = this.projects.find(p => p.id === ip.id);
      if (!existing) {
        newProjects.push(ip);
      } else if (stripComputed(existing) === stripComputed(ip)) {
        unchangedCount += 1;
      } else {
        const exTs = existing.updated_at || '';
        const inTs = ip.updated_at || fallbackTs;
        const recommended = (inTs && (!exTs || inTs >= exTs)) ? 'incoming' : 'existing';
        conflicts.push({
          type: 'project',
          id: ip.id,
          label: ip.title || existing.title || ip.id,
          existing,
          incoming: ip,
          existingUpdatedAt: exTs || '기록 없음',
          incomingUpdatedAt: inTs || '기록 없음',
          recommended
        });
      }
    });

    incomingActivities.forEach(ia => {
      if (!ia || !ia.id) return;
      const normIn = this.normalizeActivity(ia);
      const existing = this.activities.find(a => a.id === normIn.id);
      if (!existing) {
        newActivities.push(normIn);
      } else if (stripComputed(existing) === stripComputed(normIn)) {
        unchangedCount += 1;
      } else {
        const exTs = existing.updated_at || '';
        const inTs = normIn.updated_at || fallbackTs;
        const recommended = (inTs && (!exTs || inTs >= exTs)) ? 'incoming' : 'existing';
        conflicts.push({
          type: 'activity',
          id: normIn.id,
          label: `${normIn.date || ''} · ${normIn.project_title || normIn.project_id || normIn.id}`,
          existing,
          incoming: normIn,
          existingUpdatedAt: exTs || '기록 없음',
          incomingUpdatedAt: inTs || '기록 없음',
          recommended
        });
      }
    });

    return {
      sourceExportedAt: fallbackTs,
      newProjects,
      newActivities,
      conflicts,
      unchangedCount
    };
  }

  /**
   * 분석된 JSON 백업 병합 적용
   */
  applyJsonBackupImport(analysis, resolutions = {}) {
    let addedProjects = 0;
    let addedActivities = 0;
    let updatedConflicts = 0;
    let keptConflicts = 0;

    (analysis.newProjects || []).forEach(np => {
      if (!this.projects.some(p => p.id === np.id)) {
        this.projects.unshift(Object.assign({}, np));
        addedProjects += 1;
      }
    });

    (analysis.newActivities || []).forEach(na => {
      if (!this.activities.some(a => a.id === na.id)) {
        this.activities.unshift(this.normalizeActivity(na));
        addedActivities += 1;
      }
    });

    (analysis.conflicts || []).forEach(c => {
      const choice = resolutions[`${c.type}:${c.id}`] || c.recommended || 'existing';
      if (choice === 'incoming') {
        if (c.type === 'project') {
          const idx = this.projects.findIndex(p => p.id === c.id);
          if (idx >= 0) this.projects[idx] = Object.assign({}, this.projects[idx], c.incoming);
        } else {
          const idx = this.activities.findIndex(a => a.id === c.id);
          if (idx >= 0) this.activities[idx] = this.normalizeActivity(Object.assign({}, this.activities[idx], c.incoming));
        }
        updatedConflicts += 1;
      } else {
        keptConflicts += 1;
      }
    });

    this.saveProjects();
    this.saveActivities();

    return { addedProjects, addedActivities, updatedConflicts, keptConflicts };
  }

  exportDataJson(customYear = '2026') {
    const exportBundle = {
      version: '2.1',
      season_year: customYear,
      exported_at: new Date().toISOString(),
      branches: this.branches,
      projects: this.projects,
      activities: this.activities
    };

    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(exportBundle, null, 2));
    const dlAnchorElem = document.createElement('a');
    dlAnchorElem.setAttribute('href', dataStr);
    dlAnchorElem.setAttribute('download', `wma_ecosystem_backup_${customYear}_${new Date().toISOString().slice(0, 10)}.json`);
    dlAnchorElem.click();
  }

  archiveCurrentSeason(year = '2026') {
    const archiveData = {
      season_year: year,
      archived_at: new Date().toISOString(),
      projects: JSON.parse(JSON.stringify(this.projects)),
      activities: JSON.parse(JSON.stringify(this.activities))
    };
    localStorage.setItem(`wma_ecosystem_archive_${year}`, JSON.stringify(archiveData));
    this.exportDataJson(year);
  }

  resetForNewSeason(newYear = '2027') {
    this.archiveCurrentSeason('2026');

    this.projects.forEach(p => {
      p.drone_flights = 0;
      p.status = 'pending';
      p.period_start = `${newYear}-05-01`;
      p.period_end = `${newYear}-11-30`;
      p.desc = `${p.branch_name || ''} 주관 ${p.title} ${newYear}년도 현장 방제 및 관제 사업`;
    });

    this.activities = [];
    this.saveProjects();
    this.saveActivities();
    return true;
  }

  loadArchivedYear(year) {
    const archiveRaw = localStorage.getItem(`wma_ecosystem_archive_${year}`);
    if (archiveRaw) {
      try {
        const data = JSON.parse(archiveRaw);
        this.projects = data.projects || [];
        this.activities = (data.activities || []).map(a => this.normalizeActivity(a));
        this.recalculateBranchStats();
        return true;
      } catch (e) {
        console.error('Failed to parse archive:', e);
      }
    }
    return false;
  }

  resetToDefault() {
    localStorage.removeItem(this.STORAGE_KEY_PROJECTS);
    localStorage.removeItem(this.STORAGE_KEY_ACTIVITIES);
    window.location.reload();
  }
}

window.dataStore = new DataStore();
