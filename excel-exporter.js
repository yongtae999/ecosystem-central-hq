/**
 * Browser-side Excel Report Exporter (SheetJS / XLSX)
 * 4 Official Reports:
 *  1. 사업별 월간 작업실적표
 *  2. 사업별 결과 요약표
 *  3. 지부별·전국 연간 집계표
 *  4. 평가지침 양식 요약 (KEI 기준)
 */

class ExcelExporter {
  ensureXlsx() {
    if (typeof XLSX === 'undefined') {
      alert('엑셀 모듈을 불러오지 못했습니다.');
      return false;
    }
    return true;
  }

  sanitizeFileName(name) {
    return String(name || 'report').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
  }

  todayTag() {
    return new Date().toISOString().slice(0, 10).replace(/-/g, '');
  }

  /**
   * 1. 사업별 월간 작업실적표 (발주처 월별 보고·정산 대조용)
   */
  exportMonthlyProjectLog(projectId, yearMonth = 'all') {
    if (!this.ensureXlsx() || !window.dataStore) return false;
    const ds = window.dataStore;
    const proj = ds.projects.find(p => p.id === projectId);
    if (!proj) {
      alert('대상 사업을 선택해 주세요.');
      return false;
    }

    let acts = ds.getActiveActivities()
      .filter(a => a.project_id === projectId)
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

    if (yearMonth && yearMonth !== 'all') {
      acts = acts.filter(a => String(a.date || '').startsWith(yearMonth));
    }

    // Collect distinct species columns across these activities
    const spCols = [];
    acts.forEach(a => {
      (a.species_results || []).forEach(sr => {
        if (sr && sr.species && !spCols.includes(sr.species)) {
          spCols.push(sr.species);
        }
      });
    });

    const header = [
      '일자', '차수', '작업구분/방법', '작업시간', '실작업(h)', '인원(명)',
      '누적 작업면적(중복 포함)(㎡)', '확인필요면적(㎡)',
      ...spCols.map(s => `${s}(kg)`),
      '수거합계(kg)', '동물개체수(마리)', '안전점검', '혼획여부', '근거문서', '상태/비고'
    ];

    let sumWorkers = 0;
    let sumConfArea = 0;
    let sumUnvArea = 0;
    let sumHarvest = 0;
    let sumAnimalCount = 0;
    let anyAnimalCountRecorded = false;
    const spSums = {};
    spCols.forEach(s => { spSums[s] = 0; });

    const rows = [
      [`사업명: ${proj.title}`, '', `발주처: ${proj.client || ''}`, '', `조회기간: ${yearMonth === 'all' ? '전체' : yearMonth}`],
      [],
      header
    ];

    acts.forEach(a => {
      const isEmpty = ds.isActivityUnentered(a);
      const timeStr = (a.start_time && a.end_time) ? `${a.start_time}~${a.end_time}` : '';
      const hasArea = a.area_m2 !== null && a.area_m2 !== undefined && a.area_m2 !== '';
      const isUnvArea = hasArea && (a.needs_check === true || a.area_needs_check === true);
      const confArea = (hasArea && !isUnvArea) ? Number(a.area_m2) : '';
      const unvArea = isUnvArea ? Number(a.area_m2) : '';

      if (confArea !== '') sumConfArea += confArea;
      if (unvArea !== '') sumUnvArea += unvArea;
      if (a.worker_count !== null && a.worker_count !== undefined && a.worker_count !== '') {
        sumWorkers += Number(a.worker_count) || 0;
      }

      const spMap = {};
      let actCnt = 0;
      let actHasAnimalSp = false;
      let actCountRecorded = false;
      (a.species_results || []).forEach(sr => {
        if (!sr || !sr.species) return;
        const k = Number(sr.kg) || 0;
        spMap[sr.species] = (spMap[sr.species] || 0) + k;
        spSums[sr.species] = (spSums[sr.species] || 0) + k;
        if (ds.isAnimalSpecies(sr.species)) actHasAnimalSp = true;
        if (sr.count !== null && sr.count !== undefined && sr.count !== '' && !isNaN(Number(sr.count))) {
          actCnt += Number(sr.count);
          actCountRecorded = true;
        }
      });

      const hVal = isEmpty ? '' : (Number(a.harvest_kg) || 0);
      if (hVal !== '') sumHarvest += hVal;
      if (actCountRecorded) {
        sumAnimalCount += actCnt;
        anyAnimalCountRecorded = true;
      }

      const animalCell = isEmpty ? '' : (actCountRecorded ? actCnt : (actHasAnimalSp ? '미기록' : ''));

      rows.push([
        a.date || '',
        a.round || '',
        a.work_type || '',
        timeStr,
        a.work_hours ?? '',
        a.worker_count ?? '',
        confArea,
        unvArea,
        ...spCols.map(s => (isEmpty ? '' : (spMap[s] ?? 0))),
        hVal,
        animalCell,
        a.safety_checked ? '실시' : '',
        a.bycatch_occurred ? `발생(${a.bycatch_action || ''})` : '',
        a.source || '',
        [isEmpty ? '미입력' : (a.needs_check ? '확인 필요' : ''), a.note || ''].filter(Boolean).join(' / ')
      ]);
    });

    rows.push([
      '합계',
      `${acts.length}회`,
      '',
      '',
      '',
      sumWorkers,
      sumConfArea,
      sumUnvArea,
      ...spCols.map(s => spSums[s]),
      sumHarvest,
      anyAnimalCountRecorded ? sumAnimalCount : '미기록',
      '',
      '',
      '',
      ''
    ]);

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, '월간작업실적표');
    const fn = `월간작업실적표_${this.sanitizeFileName(proj.title)}_${yearMonth}_${this.todayTag()}.xlsx`;
    XLSX.writeFile(wb, fn);
    return true;
  }

  /**
   * 2. 사업별 결과 요약표
   */
  exportProjectResultSummary(projectId) {
    if (!this.ensureXlsx() || !window.dataStore) return false;
    const ds = window.dataStore;
    const proj = ds.projects.find(p => p.id === projectId);
    if (!proj) {
      alert('대상 사업을 선택해 주세요.');
      return false;
    }

    const overviewRows = [
      ['항목', '내용', '비고'],
      ['사업명', proj.title, ''],
      ['담당 지부', proj.branch_name || '', ''],
      ['발주처', proj.client || '', proj.client_type || ''],
      ['예산 구분', proj.budget_type || '미입력', proj.budget_type ? '' : '확인 필요'],
      ['사업 기간', ds.formatProjectPeriod(proj), proj.period_progress_pct !== null ? `기간 경과율 ${proj.period_progress_pct}%` : ''],
      ['계약일', proj.contract_date || '미입력', ''],
      ['계약금액(원)', proj.contract_amount || '', proj.contract_tax_exempt ? '부가가치세 면세' : ''],
      ['계약방법', proj.contract_method || '미입력', proj.contract_method_needs_check ? '확인 필요' : (proj.contract_source || '')],
      ['준공금액(원)', proj.completion_amount || '미입력', proj.completion_amount ? '준공신고서 기준' : ''],
      ['준공일', proj.completion_date || '미입력', ''],
      ['상태', proj.status === 'completed' ? '완료' : (proj.status === 'ongoing' ? '진행 중' : '대기'), ''],
      ['사업대상지 면적(㎡, 참고)', proj.site_area_m2 || '미입력', proj.site_area_m2 ? '진행률·달성도 산출 미반영' : ''],
      ['제거 목표 면적(㎡)', proj.target_area_m2 || '미입력', ''],
      ['목표 제거량(kg)', proj.target_harvest_kg || '미입력', ''],
      ['동물류 목표 개체수', proj.target_animal_count || '미입력', ''],
      ['목표 대비 실적률(%)', proj.target_progress_pct !== null ? `${proj.target_progress_pct}%` : '목표 미입력', proj.target_progress_basis ? `${proj.target_progress_basis} 기준` : ''],
      ['누적 작업면적(중복 포함)(㎡)', proj.confirmed_area_m2 || 0, ''],
      ['확인 필요 면적(㎡)', proj.unverified_area_m2 || 0, proj.unverified_area_m2 > 0 ? '근거 확인 필요' : ''],
      ['면적만 미입력(건)', proj.area_only_missing_count || 0, ''],
      ['실적 전체 미입력(건)', proj.unentered_work_count || 0, ''],
      ['누적 수거량(kg)', proj.total_harvest_kg || 0, ''],
      ['누적 동물 개체수(마리)', proj.has_animal_count_recorded ? (proj.total_animal_count || 0) : '미기록', ''],
      ['작업 횟수', `총 ${proj.work_count || 0}회 (실적 입력 ${proj.entered_work_count || 0}회)`, ''],
      ['연인원(명)', proj.total_workers || 0, ''],
      ['드론 비행(회)', proj.drone_flights || 0, proj.drone_flights_needs_check ? '확인 필요' : '']
    ];

    const speciesRows = [
      ['대상종', '분류군', '구분', '누적 수거량(kg)', '누적 개체수(마리)']
    ];
    const spKeys = Array.from(new Set([
      ...Object.keys(proj.species_totals || {}),
      ...Object.keys(proj.species_count_totals || {})
    ]));
    spKeys.forEach(spName => {
      const meta = ds.getSpeciesMeta(spName);
      const isAnimal = ds.isAnimalSpecies(spName);
      const recorded = Boolean(proj.species_count_recorded && proj.species_count_recorded[spName]);
      const cntCell = recorded ? ((proj.species_count_totals && proj.species_count_totals[spName]) || 0) : (isAnimal ? '미기록' : '-');
      speciesRows.push([
        spName,
        meta ? meta.taxon : '미분류',
        meta ? meta.category : '미분류',
        (proj.species_totals && proj.species_totals[spName]) || 0,
        cntCell
      ]);
    });

    const checkRows = [['구분', '항목', '내용']];
    if (proj.needs_check) checkRows.push(['사업', '전반 확인', proj.needs_check_label || '확인 필요']);
    if (proj.contract_method_needs_check) checkRows.push(['계약', '계약방법', '계약방법 확인 후 입력 필요']);
    if (proj.drone_flights_needs_check) checkRows.push(['드론', `비행 ${proj.drone_flights}회`, '근거 문서 확인 필요']);
    (proj.features_needs_check || []).forEach(f => checkRows.push(['시설/특이사항', f, '근거 확인 필요']));
    // 작업일지 확인필요항목: 날짜·차수 오름차순 정렬
    ds.getActiveActivities()
      .filter(a => a.project_id === projectId && a.needs_check)
      .sort((a, b) => {
        const dCmp = String(a.date || '').localeCompare(String(b.date || ''));
        if (dCmp !== 0) return dCmp;
        return (Number(a.round) || 0) - (Number(b.round) || 0);
      })
      .forEach(a => checkRows.push(['작업일지', `${a.date} (${a.round || ''}차)`, a.note || '확인 필요']));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(overviewRows), '사업결과요약');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(speciesRows), '대상종별누계');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(checkRows), '확인필요항목');
    const fn = `사업결과요약표_${this.sanitizeFileName(proj.title)}_${this.todayTag()}.xlsx`;
    XLSX.writeFile(wb, fn);
    return true;
  }

  /**
   * 3. 지부별·전국 연간 집계표
   */
  exportAnnualBranchRollup() {
    if (!this.ensureXlsx() || !window.dataStore) return false;
    const ds = window.dataStore;
    const branches = ds.branches.filter(b => !b.is_hq);

    const rows = [[
      '지부명', '상태', '전체 사업수', '진행 중', '완료', '대기',
      '계약금액 합계(원)', '누적 작업면적(중복 포함)(㎡)', '확인 필요 면적(㎡)',
      '수거량 합계(kg)', '동물 개체수(마리)', '연인원(명)',
      '작업 횟수(전체)', '실적 입력 횟수', '확인 필요 건수'
    ]];

    let tProj = 0, tOng = 0, tComp = 0, tPend = 0, tAmt = 0;
    let tConfA = 0, tUnvA = 0, tKg = 0, tCnt = 0, tCntRec = false, tWork = 0, tWC = 0, tEC = 0, tChk = 0;

    branches.forEach(b => {
      const stLabel = b.status === 'ongoing' ? '진행 중' : (b.status === 'completed' ? '완료' : '대기');
      const cntCell = b.has_animal_count_recorded ? (b.total_animal_count || 0) : (b.total_projects_count > 0 ? '미기록' : 0);
      rows.push([
        b.name,
        stLabel,
        b.total_projects_count || 0,
        b.ongoing_projects_count || 0,
        b.completed_projects_count || 0,
        b.pending_projects_count || 0,
        b.total_contract_amount || 0,
        b.confirmed_work_area_m2 || 0,
        b.unverified_work_area_m2 || 0,
        b.total_harvest_kg || 0,
        cntCell,
        b.total_workers || 0,
        b.total_work_count || 0,
        b.entered_work_count || 0,
        b.needs_check_count || 0
      ]);

      tProj += b.total_projects_count || 0;
      tOng += b.ongoing_projects_count || 0;
      tComp += b.completed_projects_count || 0;
      tPend += b.pending_projects_count || 0;
      tAmt += b.total_contract_amount || 0;
      tConfA += b.confirmed_work_area_m2 || 0;
      tUnvA += b.unverified_work_area_m2 || 0;
      tKg += b.total_harvest_kg || 0;
      tCnt += b.total_animal_count || 0;
      if (b.has_animal_count_recorded) tCntRec = true;
      tWork += b.total_workers || 0;
      tWC += b.total_work_count || 0;
      tEC += b.entered_work_count || 0;
      tChk += b.needs_check_count || 0;
    });

    rows.push([
      '전국 합계', '', tProj, tOng, tComp, tPend, tAmt,
      tConfA, tUnvA, tKg, tCntRec ? tCnt : '미기록', tWork, tWC, tEC, tChk
    ]);

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), '지부별연간집계');
    XLSX.writeFile(wb, `지부별_전국연간집계표_${this.todayTag()}.xlsx`);
    return true;
  }

  /**
   * 4. 평가지침 양식 요약 (KEI 기준: 목표 입력 사업만 달성도 산출, 목표 없는 사업 실적은 별도 행 표시)
   */
  exportEvaluationGuidelineSummary() {
    if (!this.ensureXlsx() || !window.dataStore) return false;
    const ds = window.dataStore;
    const acts = ds.getActiveActivities();

    const taxonOrder = ['식물', '양서류·파충류', '어류', '갑각류', '포유류', '곤충류', '기타'];

    // Project lookup for target checks
    const projById = {};
    ds.projects.forEach(p => { projById[p.id] = p; });

    // Track species-level totals and per-taxon split (target-entered vs no-target projects)
    const spMap = {};
    const taxonTargetPerf = {};
    const taxonNoTargetPerf = {};
    taxonOrder.forEach(t => {
      taxonTargetPerf[t] = { kg: 0, count: 0, countRecorded: false, speciesSet: new Set() };
      taxonNoTargetPerf[t] = { kg: 0, count: 0, countRecorded: false, speciesSet: new Set() };
    });

    acts.forEach(a => {
      if (ds.isActivityUnentered(a)) return;
      const proj = projById[a.project_id];
      const hasPlantTarget = Boolean(proj && Number(proj.target_area_m2) > 0);
      const hasAnimalTarget = Boolean(proj && Number(proj.target_animal_count) > 0);

      (a.species_results || []).forEach(sr => {
        if (!sr || !sr.species) return;
        const meta = ds.getSpeciesMeta(sr.species);
        const taxon = (meta && taxonTargetPerf[meta.taxon]) ? meta.taxon : '기타';
        const kgVal = Number(sr.kg) || 0;
        const hasCnt = sr.count !== null && sr.count !== undefined && sr.count !== '' && !isNaN(Number(sr.count));
        const cntVal = hasCnt ? Number(sr.count) : 0;

        const bucket = (taxon === '식물' ? (hasPlantTarget ? taxonTargetPerf[taxon] : taxonNoTargetPerf[taxon])
          : (hasAnimalTarget ? taxonTargetPerf[taxon] : taxonNoTargetPerf[taxon]));
        bucket.kg += kgVal;
        if (hasCnt) {
          bucket.count += cntVal;
          bucket.countRecorded = true;
        }
        if (kgVal > 0 || (hasCnt && cntVal > 0)) bucket.speciesSet.add(sr.species);

        if (!spMap[sr.species]) {
          spMap[sr.species] = {
            name: sr.species,
            taxon,
            category: meta ? meta.category : '미분류',
            unit_type: meta ? meta.unit_type : '미분류',
            isAnimal: ds.isAnimalSpecies(sr.species),
            kg: 0,
            count: 0,
            countRecorded: false
          };
        }
        spMap[sr.species].kg += kgVal;
        if (hasCnt) {
          spMap[sr.species].count += cntVal;
          spMap[sr.species].countRecorded = true;
        }
      });
    });

    // Plant area split: ONLY projects with target_area_m2 > 0 vs projects without target_area_m2
    let plantTargetSum = 0;
    let plantTargetConfirmedArea = 0;
    let plantTargetUnverifiedArea = 0;
    let plantNoTargetConfirmedArea = 0;
    let plantNoTargetUnverifiedArea = 0;

    let animalTargetCountSum = 0;

    ds.projects.forEach(p => {
      const confArea = Number(p.confirmed_area_m2) || 0;
      const unvArea = Number(p.unverified_area_m2) || 0;
      if (Number(p.target_area_m2) > 0) {
        plantTargetSum += Number(p.target_area_m2);
        plantTargetConfirmedArea += confArea;
        plantTargetUnverifiedArea += unvArea;
      } else {
        plantNoTargetConfirmedArea += confArea;
        plantNoTargetUnverifiedArea += unvArea;
      }

      if (Number(p.target_animal_count) > 0) {
        animalTargetCountSum += Number(p.target_animal_count);
      }
    });

    const summaryRows = [
      ['분류군 / 구분', '실적 등록 종수', '제거 목표(면적㎡/개체수)', '확인 실적(면적㎡/kg/개체수)', '달성도(%)', '비고']
    ];

    // 1. 식물 (목표 입력 사업 기준)
    if (plantTargetSum > 0) {
      const pct = `${Math.round((plantTargetConfirmedArea / plantTargetSum) * 1000) / 10}%`;
      summaryRows.push([
        '식물 (목표 입력 사업)',
        taxonTargetPerf['식물'].speciesSet.size,
        `${plantTargetSum.toLocaleString()}㎡`,
        `누적 작업면적(중복 포함) ${plantTargetConfirmedArea.toLocaleString()}㎡ / 수거 ${taxonTargetPerf['식물'].kg.toLocaleString()}kg`,
        pct,
        plantTargetUnverifiedArea > 0 ? `확인 필요 면적 ${plantTargetUnverifiedArea.toLocaleString()}㎡ 별도` : ''
      ]);
    } else {
      summaryRows.push([
        '식물',
        0,
        '목표 미입력',
        '-',
        '목표 미입력',
        '제거 목표 면적이 입력된 사업 없음'
      ]);
    }

    // 1-b. 식물 - 목표 미입력 사업 실적 (별도 행)
    if (plantNoTargetConfirmedArea > 0 || plantNoTargetUnverifiedArea > 0 || taxonNoTargetPerf['식물'].kg > 0) {
      summaryRows.push([
        '식물 (목표 미입력 사업 실적)',
        taxonNoTargetPerf['식물'].speciesSet.size,
        '목표 미입력',
        `누적 작업면적(중복 포함) ${plantNoTargetConfirmedArea.toLocaleString()}㎡ / 수거 ${taxonNoTargetPerf['식물'].kg.toLocaleString()}kg`,
        '목표 미입력',
        plantNoTargetUnverifiedArea > 0 ? `확인 필요 면적 ${plantNoTargetUnverifiedArea.toLocaleString()}㎡ 별도` : ''
      ]);
    }

    // 2. 동물류 (각 분류군별: 목표 입력 사업만 달성도 계산, 목표 없는 사업 실적은 별도 행)
    const animalTaxa = ['양서류·파충류', '어류', '갑각류', '포유류', '곤충류', '기타'];
    animalTaxa.forEach(t => {
      const tPerf = taxonTargetPerf[t];
      const ntPerf = taxonNoTargetPerf[t];
      const hasTargetPerf = tPerf.kg > 0 || tPerf.count > 0;
      const hasNoTargetPerf = ntPerf.kg > 0 || ntPerf.count > 0;

      if (animalTargetCountSum > 0 && hasTargetPerf) {
        const pct = tPerf.countRecorded ? `${Math.round((tPerf.count / animalTargetCountSum) * 1000) / 10}%` : '개체수 미기록';
        const cntLabel = tPerf.countRecorded ? `${tPerf.count.toLocaleString()}마리` : '미기록';
        summaryRows.push([
          `${t} (목표 입력 사업)`,
          tPerf.speciesSet.size,
          `${animalTargetCountSum.toLocaleString()}마리`,
          `${tPerf.kg.toLocaleString()}kg / ${cntLabel}`,
          pct,
          ''
        ]);
      } else if (!hasNoTargetPerf) {
        summaryRows.push([
          t,
          0,
          '목표 미입력',
          '실적 없음',
          '목표 미입력',
          ''
        ]);
      }

      if (hasNoTargetPerf) {
        const cntLabel = ntPerf.countRecorded ? `${ntPerf.count.toLocaleString()}마리` : '미기록';
        summaryRows.push([
          `${t} (목표 미입력 사업 실적)`,
          ntPerf.speciesSet.size,
          '목표 미입력',
          `${ntPerf.kg.toLocaleString()}kg / ${cntLabel}`,
          '목표 미입력',
          ''
        ]);
      }
    });

    const detailRows = [
      ['대상종', '분류군', '구분', '단위 기준', '누적 수거량(kg)', '누적 개체수(마리)']
    ];
    Object.values(spMap)
      .sort((a, b) => b.kg - a.kg)
      .forEach(item => {
        const cntCell = item.countRecorded ? item.count : (item.isAnimal ? '미기록' : '-');
        detailRows.push([item.name, item.taxon, item.category, item.unit_type, item.kg, cntCell]);
      });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), '평가지침_분류군요약');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(detailRows), '대상종별_상세실적');
    XLSX.writeFile(wb, `평가지침_양식요약_${this.todayTag()}.xlsx`);
    return true;
  }
}

window.excelExporter = new ExcelExporter();
