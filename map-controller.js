/**
 * National Map Controller Module (MapLibre GL JS High-Reliability Satellite & Hybrid Engine)
 * Visualizes Central HQ, 9 Branches & Projects with 100% Mathematically Fixed SVG Vector Pins & Radar Waves
 */

class MapController {
  constructor(containerId = 'map-viewport') {
    this.containerId = containerId;
    this.map = null;
    this.branches = [];
    this.projects = [];
    this.markers = [];
    this.onSelectBranch = null;
    this.onSelectProject = null;
    this.currentLayer = 'satellite'; // 'satellite' | 'hybrid' | 'street'
    this.is3d = false;
  }

  init(branchesData, projectsData) {
    this.branches = branchesData || [];
    this.projects = projectsData || [];

    if (typeof maplibregl === 'undefined') {
      console.warn('⚠️ MapLibre 라이브러리를 불러오지 못해 지도 없이 관제 화면을 표시합니다.');
      const el = document.getElementById(this.containerId);
      if (el) {
        el.innerHTML = `
          <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; height:100%; padding:24px; text-align:center; color:#94a3b8; background:rgba(6,9,14,0.85);">
            <i class="fa-solid fa-map-location-dot" style="font-size:2rem; color:#38bdf8; margin-bottom:10px;"></i>
            <div style="font-size:0.9rem; font-weight:700; color:#e2e8f0; margin-bottom:6px;">지도 엔진(MapLibre)을 불러오지 못했습니다</div>
            <div style="font-size:0.78rem; line-height:1.5;">네트워크 또는 CDN 연결 문제로 지도가 표시되지 않으나,<br>좌·우측 KPI, 사업 목록, 작업일지 등록 및 엑셀 출력은 정상 작동합니다.</div>
          </div>
        `;
      }
      return null;
    }

    // Korea National Center Overview
    const koreaCenter = [127.5000, 36.3000];

    try {
      this.map = new maplibregl.Map({
      container: this.containerId,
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
          },
          'street-tiles': {
            type: 'raster',
            tiles: [
              'https://mt0.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
              'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
              'https://mt2.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
              'https://mt3.google.com/vt/lyrs=m&x={x}&y={y}&z={z}'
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
          },
          {
            id: 'hybrid-layer',
            type: 'raster',
            source: 'hybrid-tiles',
            minzoom: 0,
            maxzoom: 22,
            layout: { visibility: 'none' },
            paint: { 'raster-opacity': 1.0 }
          },
          {
            id: 'street-layer',
            type: 'raster',
            source: 'street-tiles',
            minzoom: 0,
            maxzoom: 22,
            layout: { visibility: 'none' },
            paint: { 'raster-opacity': 1.0 }
          }
        ]
      },
      center: koreaCenter,
      zoom: 7.3,
      pitch: 0,
      bearing: 0,
      maxPitch: 85,
      antialias: true
    });

    this.map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    this.map.addControl(new maplibregl.ScaleControl({ maxWidth: 100, unit: 'metric' }), 'bottom-left');

    if (this.map.loaded()) {
      this.renderMarkers();
      this.updateHudTelemetry();
      this.bindToolbarEvents();
    } else {
      this.map.on('load', () => {
        this.renderMarkers();
        this.updateHudTelemetry();
        this.bindToolbarEvents();
      });
    }

      this.map.on('move', () => this.updateHudTelemetry());
      this.map.on('zoom', () => this.updateHudTelemetry());
      this.map.on('pitch', () => this.updateHudTelemetry());

      return this.map;
    } catch (err) {
      console.warn('⚠️ MapLibre 초기화 실패:', err);
      this.map = null;
      return null;
    }
  }

  bindToolbarEvents() {
    // 1. Layer switchers
    const btnSat = document.getElementById('btn-layer-satellite');
    const btnHyb = document.getElementById('btn-layer-hybrid');
    const btnStr = document.getElementById('btn-layer-street');

    const updateActiveLayerBtn = (activeBtn) => {
      [btnSat, btnHyb, btnStr].forEach(b => { if (b) b.classList.remove('active'); });
      if (activeBtn) activeBtn.classList.add('active');
    };

    if (btnSat) {
      btnSat.addEventListener('click', () => {
        this.switchMapLayer('satellite');
        updateActiveLayerBtn(btnSat);
      });
    }

    if (btnHyb) {
      btnHyb.addEventListener('click', () => {
        this.switchMapLayer('hybrid');
        updateActiveLayerBtn(btnHyb);
      });
    }

    if (btnStr) {
      btnStr.addEventListener('click', () => {
        this.switchMapLayer('street');
        updateActiveLayerBtn(btnStr);
      });
    }

    // 2. 3D Tilt Toggle
    const btn3d = document.getElementById('btn-toggle-3d');
    const label3d = document.getElementById('label-3d-toggle');
    if (btn3d) {
      btn3d.addEventListener('click', () => {
        this.is3d = !this.is3d;
        if (this.is3d) {
          btn3d.classList.add('active');
          if (label3d) label3d.textContent = '2D 탑뷰';
          this.map.easeTo({ pitch: 58, bearing: 15, duration: 1200 });
        } else {
          btn3d.classList.remove('active');
          if (label3d) label3d.textContent = '3D 틸트';
          this.map.easeTo({ pitch: 0, bearing: 0, duration: 1200 });
        }
      });
    }

    // 3. Reset National Overview
    const btnReset = document.getElementById('btn-reset-national');
    if (btnReset) {
      btnReset.addEventListener('click', () => {
        this.flyToNationalOverview();
      });
    }
  }

  switchMapLayer(layerName) {
    if (!this.map) return;
    this.currentLayer = layerName;

    const layers = ['satellite-layer', 'hybrid-layer', 'street-layer'];
    layers.forEach(layerId => {
      if (this.map.getLayer(layerId)) {
        const isTarget = (layerName === 'satellite' && layerId === 'satellite-layer') ||
                         (layerName === 'hybrid' && layerId === 'hybrid-layer') ||
                         (layerName === 'street' && layerId === 'street-layer');
        this.map.setLayoutProperty(layerId, 'visibility', isTarget ? 'visible' : 'none');
      }
    });
  }

  createSvgPin(title, type = 'branch', hasPulse = false) {
    // Colors configuration
    let bgLabel = '#082f49';
    let strokeLabel = '#38bdf8';
    let textLabelColor = '#ffffff';
    let pinFill = '#0284c7';
    let iconSymbol = '🏛️';
    let width = 96;
    let centerX = 48;
    let rectWidth = 88;
    let fontSize = '11';

    if (type === 'hq') {
      bgLabel = '#271702';
      strokeLabel = '#fbbf24';
      textLabelColor = '#fef08a';
      pinFill = '#fbbf24';
      iconSymbol = '👑';
      width = 96;
      centerX = 48;
      rectWidth = 88;
      fontSize = '11';
    } else if (type === 'project') {
      bgLabel = '#022c22';
      strokeLabel = '#34d399';
      textLabelColor = '#a7f3d0';
      pinFill = '#10b981';
      iconSymbol = '🌿';
      width = 124;
      centerX = 62;
      rectWidth = 118;
      fontSize = '10.2';
    }

    const svgWrap = document.createElement('div');
    svgWrap.className = 'hq-svg-marker-wrapper';
    svgWrap.style.width = `${width}px`;
    svgWrap.style.height = '60px';
    svgWrap.style.cursor = 'pointer';

    // Pure Mathematical Zero-Drift Single SVG Vector
    // MapLibre anchor 'bottom' positions (centerX, 60) directly on geographical coordinates
    svgWrap.innerHTML = `
      <svg width="${width}" height="60" viewBox="0 0 ${width} 60" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block; overflow:visible; filter: drop-shadow(0 2px 6px rgba(0,0,0,0.85));">
        ${hasPulse ? `
          <circle cx="${centerX}" cy="60" r="4" fill="none" stroke="${pinFill}" stroke-width="2">
            <animate attributeName="r" from="4" to="26" dur="2s" repeatCount="indefinite" />
            <animate attributeName="opacity" from="0.9" to="0" dur="2s" repeatCount="indefinite" />
            <animate attributeName="stroke-width" from="2" to="0.5" dur="2s" repeatCount="indefinite" />
          </circle>
          <circle cx="${centerX}" cy="60" r="4" fill="none" stroke="${pinFill}" stroke-width="1.5">
            <animate attributeName="r" from="4" to="26" dur="2s" begin="1s" repeatCount="indefinite" />
            <animate attributeName="opacity" from="0.9" to="0" dur="2s" begin="1s" repeatCount="indefinite" />
            <animate attributeName="stroke-width" from="1.5" to="0.5" dur="2s" begin="1s" repeatCount="indefinite" />
          </circle>
        ` : ''}

        <!-- 1. Needle Pin Path (Center X=${centerX}, Needle Tip at ${centerX}, 60) -->
        <path d="M ${centerX - 10} 35 C ${centerX - 10} 35 ${centerX - 9} 48 ${centerX} 60 C ${centerX + 9} 48 ${centerX + 10} 35 ${centerX + 10} 35 A 10 10 0 1 0 ${centerX - 10} 35 Z" fill="${pinFill}" stroke="#ffffff" stroke-width="2"/>
        <circle cx="${centerX}" cy="35" r="3.5" fill="#ffffff"/>

        <!-- 2. Top Badge Box (Center X=${centerX}) -->
        <rect x="3" y="2" width="${rectWidth}" height="23" rx="4" fill="${bgLabel}" stroke="${strokeLabel}" stroke-width="1.5"/>
        <text x="${centerX}" y="17.5" text-anchor="middle" fill="${textLabelColor}" font-family="-apple-system, BlinkMacSystemFont, 'Pretendard', sans-serif" font-size="${fontSize}" font-weight="800" letter-spacing="-0.2px">
          ${iconSymbol} ${title}
        </text>
      </svg>
    `;

    return svgWrap;
  }

  renderMarkers() {
    if (!this.map || typeof maplibregl === 'undefined') return;
    // Clear old markers
    if (this.markers && this.markers.length) {
      this.markers.forEach(m => m.remove());
    }
    this.markers = [];

    // 1. Render Central HQ & 9 Official Branches (Zero-Drift Pure SVG Vector Pin)
    this.branches.forEach(branch => {
      const isHq = branch.is_hq === true;
      const type = isHq ? 'hq' : 'branch';
      const labelText = isHq ? '중앙사무국' : branch.short_name;
      const isActive = branch.status === 'ongoing' || branch.status === 'completed';

      const element = this.createSvgPin(labelText, type, isActive);
      element.id = `marker-${branch.id}`;

      element.addEventListener('click', () => {
        this.flyToBranch(branch.id);
        if (this.onSelectBranch) this.onSelectBranch(branch.id);
      });

      const branchStatusLine = isHq
        ? '👑 전국 9개 지부 총괄 기획 및 통합 관제 HQ'
        : (branch.status === 'ongoing'
            ? `● 진행 중 ${branch.ongoing_projects_count || 0}건${branch.completed_projects_count > 0 ? ` · 완료 ${branch.completed_projects_count}건` : ''}`
            : (branch.status === 'completed'
                ? `● 올해 사업 완료 ${branch.completed_projects_count || 0}건`
                : '○ 사업 연동 준비 중'));

      const popup = new maplibregl.Popup({ offset: [0, -60], closeButton: false, closeOnClick: false })
        .setHTML(`
          <div style="padding: 6px 4px; font-family: -apple-system, 'Pretendard', sans-serif; min-width: 230px;">
            <div style="font-size: 0.92rem; font-weight: 800; color: ${isHq ? '#fbbf24' : '#38bdf8'}; margin-bottom: 5px;">
              ${isHq ? '👑 중앙사무국 (본부)' : '🏛️ ' + branch.name}
            </div>
            <div style="font-size: 0.74rem; color: #cbd5e1; line-height: 1.45; margin-bottom: 4px;">📍 ${branch.address}</div>
            <div style="font-size: 0.72rem; color: #94a3b8; margin-bottom: 6px;">📞 ${branch.tel} / 👤 ${branch.manager || branch.leader}</div>
            <div style="font-size: 0.73rem; font-weight: 700; color: ${isHq ? '#fbbf24' : (isActive ? '#34d399' : '#94a3b8')}; border-top: 1px dashed rgba(255,255,255,0.12); padding-top: 5px; margin-bottom: ${branch.dashboard_url && !isHq ? '6px' : '0'};">
              ${branchStatusLine}
            </div>
            ${branch.dashboard_url && !isHq ? `<a href="${branch.dashboard_url}" target="_blank" style="display:block; text-align:center; font-size:0.75rem; font-weight:700; color:#fff; background:#0284c7; padding:5px 8px; border-radius:4px; text-decoration:none; margin-top:4px;">🚀 ${branch.short_name} 전용 관제 열기</a>` : ''}
          </div>
        `);

      element.title = `${branch.name} [${branch.address}]`;

      // Hover interaction for Branch Pins
      let bHoverTimer;
      element.addEventListener('mouseenter', () => {
        clearTimeout(bHoverTimer);
        popup.setLngLat([branch.lng, branch.lat]).addTo(this.map);
      });
      element.addEventListener('mouseleave', () => {
        bHoverTimer = setTimeout(() => popup.remove(), 250);
      });

      element.addEventListener('click', () => {
        popup.setLngLat([branch.lng, branch.lat]).addTo(this.map);
        this.flyToBranch(branch.id);
        if (this.onSelectBranch) this.onSelectBranch(branch.id);
      });

      const marker = new maplibregl.Marker({
        element: element,
        anchor: 'bottom'
      })
        .setLngLat([branch.lng, branch.lat])
        .addTo(this.map);

      this.markers.push(marker);
    });

    // 2. Render Project Pinpoints (Cheonnaeri, Doowoong, Jeonbuk & other registered projects)
    this.projects.forEach(proj => {
      let labelText = proj.title || '사업지';
      if (proj.id === 'proj-dcs-geumgang-01') {
        labelText = '금산(천내리습지)';
      } else if (proj.id === 'proj-dcs-doowoong-02') {
        labelText = '태안(두웅습지)';
      } else if (proj.id === 'proj-jb-crayfish-01') {
        labelText = '완주(미국가재)';
      } else if (proj.id === 'proj-jb-goldenrod-02') {
        labelText = '익산(양미역취)';
      } else if (proj.location_name) {
        const cleanLoc = proj.location_name.replace(/^(충청남도|전북특별자치도|전라북도|경기도|강원도|경상남도|경상북도|전라남도|제주특별자치도|서울특별시|인천광역시|대전광역시|광주광역시|대구광역시|부산광역시|울산광역시|세종특별자치시)\s*/, '');
        const words = cleanLoc.split(/\s+/);
        labelText = words.slice(0, 2).join(' ') || proj.title;
        if (labelText.length > 9) {
          labelText = labelText.slice(0, 8) + '..';
        }
      }

      const element = this.createSvgPin(labelText, 'project', true);
      element.id = `marker-${proj.id}`;
      element.title = `${proj.title} [${proj.location_name}]`;

      const confirmedArea = Number(proj.confirmed_area_m2 ?? proj.total_area_m2) || 0;
      const unverifiedArea = Number(proj.unverified_area_m2) || 0;
      const areaSummaryText = unverifiedArea > 0
        ? `누적 작업면적(중복 포함) ${confirmedArea.toLocaleString()}㎡ / 확인 필요 ${unverifiedArea.toLocaleString()}㎡`
        : `누적 작업면적(중복 포함) ${confirmedArea.toLocaleString()}㎡`;
      const missingParts = [];
      if (proj.area_only_missing_count > 0) missingParts.push(`면적만 미입력 ${proj.area_only_missing_count}건`);
      if (proj.unentered_work_count > 0) missingParts.push(`실적 전체 미입력 ${proj.unentered_work_count}건`);
      const missingLine = missingParts.length > 0 ? `<div style="font-size: 0.7rem; color: #fbbf24; margin-bottom: 4px;">⚠️ ${missingParts.join(' / ')}</div>` : '';
      const checkNote = proj.needs_check ? `<div style="font-size: 0.72rem; color: #fbbf24; font-weight: 700; margin-bottom: 3px;">⚠️ ${proj.needs_check_label || '확인 필요'}</div>` : '';
      const popup = new maplibregl.Popup({ offset: [0, -60], closeButton: false, closeOnClick: false })
        .setHTML(`
          <div style="padding: 6px 4px; font-family: -apple-system, 'Pretendard', sans-serif; min-width: 240px;">
            <div style="font-size: 0.9rem; font-weight: 800; color: #34d399; margin-bottom: 4px;">🌿 ${proj.title}</div>
            ${checkNote}
            <div style="font-size: 0.74rem; color: #94a3b8; margin-bottom: 3px;">발주처: ${proj.client} (${proj.organizer || ''})</div>
            ${proj.target_species && proj.target_species.length ? `<div style="font-size: 0.73rem; color: #fbbf24; margin-bottom: 3px;">🎯 대상종: <b>${proj.target_species.join(', ')}</b></div>` : ''}
            <div style="font-size: 0.74rem; color: #cbd5e1; margin-bottom: 4px;">📍 위치: ${proj.location_name}</div>
            <div style="font-size: 0.74rem; font-weight: 700; color: #38bdf8; margin-bottom: 3px;">📐 ${areaSummaryText}</div>
            <div style="font-size: 0.74rem; font-weight: 700; color: #34d399; margin-bottom: 4px;">📊 수거 ${(Number(proj.total_harvest_kg) || 0).toLocaleString()}kg${proj.total_workers ? ` · 연인원 ${proj.total_workers}명` : ''}</div>
            ${missingLine}
            <div style="display: flex; gap: 6px; margin-top: 6px;">
              <button type="button" onclick="window.adminModal.openEditProjectModal('${proj.id}')" style="flex: 1; text-align: center; font-size: 0.72rem; font-weight: 700; color: #38bdf8; background: rgba(56,189,248,0.15); border: 1px solid rgba(56,189,248,0.3); padding: 5px 8px; border-radius: 4px; cursor: pointer;">
                ✏️ 사업 수정
              </button>
              ${proj.live_dashboard_url ? `<a href="${proj.live_dashboard_url}" target="_blank" style="flex: 1.3; display:block; text-align:center; font-size:0.72rem; font-weight:700; color:#fff; background:#0284c7; padding:5px 8px; border-radius:4px; text-decoration:none;">🚀 드론 관제</a>` : ''}
            </div>
          </div>
        `);

      // Hover interaction for Project Pins (instant full title & meta tooltip)
      let pHoverTimer;
      element.addEventListener('mouseenter', () => {
        clearTimeout(pHoverTimer);
        popup.setLngLat([proj.lng, proj.lat]).addTo(this.map);
      });
      element.addEventListener('mouseleave', () => {
        pHoverTimer = setTimeout(() => popup.remove(), 250);
      });

      element.addEventListener('click', () => {
        popup.setLngLat([proj.lng, proj.lat]).addTo(this.map);
        this.flyToProject(proj.id);
        if (this.onSelectProject) this.onSelectProject(proj.id);
      });

      const marker = new maplibregl.Marker({
        element: element,
        anchor: 'bottom'
      })
        .setLngLat([proj.lng, proj.lat])
        .addTo(this.map);

      this.markers.push(marker);
    });
  }

  flyToBranch(branchId) {
    if (!this.map) return;
    const branch = this.branches.find(b => b.id === branchId);
    if (!branch) return;

    this.map.flyTo({
      center: [branch.lng, branch.lat],
      zoom: branch.zoom || 15.5,
      pitch: this.is3d ? 50 : 0,
      bearing: 0,
      duration: 1800,
      essential: true
    });
  }

  flyToProject(projectId) {
    if (!this.map) return;
    const proj = this.projects.find(p => p.id === projectId);
    if (!proj) return;

    this.map.flyTo({
      center: [proj.lng, proj.lat],
      zoom: proj.zoom || 16.2,
      pitch: this.is3d ? 55 : 0,
      bearing: 0,
      duration: 1800,
      essential: true
    });
  }

  flyToNationalOverview() {
    if (!this.map) return;
    this.map.flyTo({
      center: [127.5000, 36.3000],
      zoom: 7.3,
      pitch: this.is3d ? 45 : 0,
      bearing: 0,
      duration: 1800,
      essential: true
    });
  }

  updateHudTelemetry() {
    if (!this.map) return;
    const center = this.map.getCenter();
    const pitch = Math.round(this.map.getPitch());
    const bearing = Math.round(this.map.getBearing());
    const zoom = this.map.getZoom();

    const latElem = document.getElementById('hud-lat');
    const lonElem = document.getElementById('hud-lon');
    const altElem = document.getElementById('hud-alt');
    const hdgElem = document.getElementById('hud-hdg');
    const sightTag = document.getElementById('sight-coord-tag');

    if (latElem) latElem.textContent = `${center.lat.toFixed(6)}° N`;
    if (lonElem) lonElem.textContent = `${center.lng.toFixed(6)}° E`;
    if (altElem) altElem.textContent = `${Math.round((21 - zoom) * 120)}m`;
    
    let normHdg = (bearing % 360 + 360) % 360;
    if (hdgElem) hdgElem.textContent = `HDG ${normHdg.toString().padStart(3, '0')}°`;

    if (sightTag) {
      sightTag.textContent = `${center.lat.toFixed(6)}° N, ${center.lng.toFixed(6)}° E`;
    }
  }
}

window.MapController = MapController;

