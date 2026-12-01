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

    // v6: 정정된 data/*.json 기준 신규 스토리지 키
    this.STORAGE_KEY_PROJECTS = 'wma_ecosystem_projects_v6';
    this.STORAGE_KEY_ACTIVITIES = 'wma_ecosystem_activities_v6';

    // v5: 이전 로컬 키 (삭제하지 않고 유지, JSON에 없는 항목만 관리자 선택 가져오기 대상으로 노출)
    this.LEGACY_KEY_PROJECTS = 'wma_ecosystem_projects_v5';
    this.LEGACY_KEY_ACTIVITIES = 'wma_ecosystem_activities_v5';
    this.STORAGE_KEY_LEGACY_HANDLED = 'wma_ecosystem_v5_handled_ids_v6';

    this.legacyV5Candidates = { projects: [], activities: [] };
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
      // 1. Branches Seed Data (Always fresh from server)
      const bRes = await fetch(`data/branches.json?t=${t}`);
      this.branches = await bRes.json();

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
        activities: this.getActiveActivities()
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

    // 1. Project-level rollup from activities
    this.projects.forEach(p => {
      const projActs = activeActivities.filter(a => a.project_id === p.id);

      let confirmedArea = 0;
      let unverifiedArea = 0;
      let areaOnlyMissingCount = 0;
      let totalHarvest = 0;
      let totalWorkers = 0;
      let unenteredCount = 0;
      let needsCheckActsCount = 0;
      const speciesTotals = {};

      projActs.forEach(a => {
        const isEmpty = this.isActivityUnentered(a);
        if (isEmpty) {
          unenteredCount += 1;
        }
        if (a.needs_check === true) {
          needsCheckActsCount += 1;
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
          // 실적은 입력되었으나 면적만 비어 있는 건수
          areaOnlyMissingCount += 1;
        }

        if (a.worker_count !== null && a.worker_count !== undefined && a.worker_count !== '' && !isNaN(Number(a.worker_count))) {
          totalWorkers += Number(a.worker_count);
        }

        // 수거량: species_results 합계 우선 (기존과 동일하게 유지)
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
          const hVal = Number(a.harvest_kg) || 0;
          totalHarvest += hVal;
        }
      });

      const workCount = projActs.length;
      const enteredCount = workCount - unenteredCount;

      // total_area_m2는 확인된 확정 면적만 반영, 확인 필요 면적은 unverified_area_m2로 분리
      p.confirmed_area_m2 = confirmedArea;
      p.unverified_area_m2 = unverifiedArea;
      p.total_area_m2 = confirmedArea;
      p.area_only_missing_count = areaOnlyMissingCount;
      p.area_missing_count = areaOnlyMissingCount + unenteredCount;
      p.total_harvest_kg = totalHarvest;
      p.total_workers = totalWorkers;
      p.work_count = workCount;
      p.entered_work_count = enteredCount;
      p.unentered_work_count = unenteredCount;
      p.needs_check_activities_count = needsCheckActsCount;
      p.species_totals = speciesTotals;
      p.period = this.formatProjectPeriod(p);

      // status_label 자동 생성
      if (workCount > 0) {
        const stateWord = p.status === 'completed' ? '완료' : '진행';
        const areaText = unverifiedArea > 0
          ? `확인된 면적 ${confirmedArea.toLocaleString()}㎡ / 확인 필요 ${unverifiedArea.toLocaleString()}㎡`
          : `확인된 면적 ${confirmedArea.toLocaleString()}㎡`;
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
      b.total_workers = 0;
      b.total_work_count = 0;
      b.entered_work_count = 0;
      b.unentered_work_count = 0;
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
        b.total_workers += (Number(p.total_workers) || 0);
        b.total_work_count += (Number(p.work_count) || 0);
        b.entered_work_count += (Number(p.entered_work_count) || 0);
        b.unentered_work_count += (Number(p.unentered_work_count) || 0);
      }
    });

    // 지부 상태 결정: 진행 중(ongoing) / 완료(올해 사업 있음, completed) / 대기(standby)
    this.branches.forEach(b => {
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
      this.projects[idx] = Object.assign({}, existing, updatedProj);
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
    this.saveActivities();
    return true;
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
