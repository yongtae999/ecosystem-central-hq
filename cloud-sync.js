/**
 * Storage & Synchronization Manager (CloudSyncManager)
 * (사)야생생물관리협회 전국 생태계교란생물 제거사업 중앙사무국 & 9개 지부 관제
 *
 * 현재 기본 동작: 로컬 저장 모드 (이 PC 브라우저 LocalStorage 저장 + 동일 브라우저 탭 간 BroadcastChannel 동기화)
 * 추후 4단계에서 실제 Firebase 설정값이 입력된 경우에만 Firebase Realtime Database 연결을 시도합니다.
 */

class CloudSyncManager {
  constructor() {
    this.isInitialized = false;
    this.isConnected = false;
    this.db = null;
    this.listeners = [];
    this.onStatusChangeCallbacks = [];
    this.onRemoteDataCallbacks = [];

    this.STORAGE_KEY_CONFIG = 'wma_cloud_sync_config_v2';
    // 자리표시자 설정 제거: 실제 Firebase 설정이 주입되기 전에는 연결을 시도하지 않음
    this.defaultConfig = {
      apiKey: '',
      authDomain: '',
      databaseURL: '',
      projectId: '',
      storageBucket: '',
      messagingSenderId: '',
      appId: ''
    };

    this.currentConfig = this.loadConfig();
    this.status = 'local'; // 'local' | 'connected' | 'connecting' | 'offline'
    this.lastSyncTime = null;
  }

  loadConfig() {
    const custom = localStorage.getItem(this.STORAGE_KEY_CONFIG);
    if (custom) {
      try {
        return Object.assign({}, this.defaultConfig, JSON.parse(custom));
      } catch (e) {
        return Object.assign({}, this.defaultConfig);
      }
    }
    return Object.assign({}, this.defaultConfig);
  }

  saveConfig(newConfig) {
    this.currentConfig = Object.assign({}, this.defaultConfig, newConfig);
    localStorage.setItem(this.STORAGE_KEY_CONFIG, JSON.stringify(this.currentConfig));
  }

  hasValidFirebaseConfig(cfg) {
    if (!cfg) return false;
    const apiKey = (cfg.apiKey || '').trim();
    const databaseURL = (cfg.databaseURL || '').trim();
    const projectId = (cfg.projectId || '').trim();
    if (!apiKey || !databaseURL || !projectId) return false;
    if (apiKey.includes('WMA-ECO-HQ') || apiKey.includes('YOUR_') || apiKey.includes('PLACEHOLDER')) {
      return false;
    }
    return true;
  }

  /**
   * Initialize sync engine: only connect Firebase when real credentials exist.
   */
  async init() {
    this.initBroadcastChannelFallback();

    if (!this.hasValidFirebaseConfig(this.currentConfig)) {
      this.isConnected = false;
      this.isInitialized = true;
      this.setStatus('local');
      console.log('💾 [LocalMode] 로컬 저장 모드(이 PC에만 저장, JSON 백업으로 공유)로 동작합니다.');
      return;
    }

    this.setStatus('connecting');
    try {
      if (typeof firebase === 'undefined') {
        console.warn('⚠️ Firebase SDK가 로드되지 않아 로컬 저장 모드로 동작합니다.');
        this.setStatus('local');
        return;
      }

      if (!firebase.apps || !firebase.apps.length) {
        firebase.initializeApp(this.currentConfig);
      }

      this.db = firebase.database();

      const connectedRef = this.db.ref('.info/connected');
      connectedRef.on('value', (snap) => {
        if (snap.val() === true) {
          this.isConnected = true;
          this.lastSyncTime = new Date();
          this.setStatus('connected');
        } else {
          this.isConnected = false;
          this.setStatus('offline');
        }
      });

      this.isInitialized = true;
    } catch (err) {
      console.warn('⚠️ [CloudSync] 클라우드 연결 실패, 로컬 저장 모드로 전환:', err.message);
      this.setStatus('local');
    }
  }

  /**
   * Same-browser inter-tab BroadcastChannel sync
   */
  initBroadcastChannelFallback() {
    if (this.broadcastChannel) return;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.broadcastChannel = new BroadcastChannel('wma_ecosystem_national_channel');
        this.broadcastChannel.onmessage = (event) => {
          const { type, payload } = event.data || {};
          if (type === 'SYNC_ALL' || type === 'PROJECT_ADDED' || type === 'PROJECT_UPDATED' || type === 'PROJECT_DELETED' || type === 'ACTIVITY_ADDED') {
            this.triggerRemoteDataChange(payload);
          }
        };
      } catch (e) {
        console.warn('BroadcastChannel not supported:', e);
      }
    }
  }

  subscribeToCloudData(onDataReceived) {
    if (onDataReceived && typeof onDataReceived === 'function') {
      this.onRemoteDataCallbacks.push(onDataReceived);
    }

    if (this.db) {
      try {
        const projectsRef = this.db.ref('ecosystem_projects');
        projectsRef.on('value', (snapshot) => {
          const cloudProjects = snapshot.val();
          if (cloudProjects) {
            const projectsArray = Array.isArray(cloudProjects)
              ? cloudProjects
              : Object.values(cloudProjects);
            this.lastSyncTime = new Date();
            this.triggerRemoteDataChange({ projects: projectsArray });
          }
        });

        const activitiesRef = this.db.ref('ecosystem_activities');
        activitiesRef.on('value', (snapshot) => {
          const cloudActivities = snapshot.val();
          if (cloudActivities) {
            const activitiesArray = Array.isArray(cloudActivities)
              ? cloudActivities
              : Object.values(cloudActivities);
            this.lastSyncTime = new Date();
            this.triggerRemoteDataChange({ activities: activitiesArray });
          }
        });
      } catch (err) {
        console.warn('[CloudSync] Subscribe error:', err);
      }
    }
  }

  async syncProject(project) {
    this.lastSyncTime = new Date();

    if (this.db && this.isConnected) {
      try {
        await this.db.ref(`ecosystem_projects/${project.id}`).set(project);
      } catch (err) {
        console.warn('[CloudSync] Firebase project sync error:', err);
      }
    }

    if (this.broadcastChannel) {
      try {
        this.broadcastChannel.postMessage({
          type: 'PROJECT_ADDED',
          sender: project.branch_name || '지부',
          payload: { newProject: project }
        });
      } catch (e) {}
    }
  }

  async syncProjectUpdate(project) {
    this.lastSyncTime = new Date();

    if (this.db && this.isConnected) {
      try {
        await this.db.ref(`ecosystem_projects/${project.id}`).set(project);
      } catch (err) {
        console.warn('[CloudSync] Firebase project update sync error:', err);
      }
    }

    if (this.broadcastChannel) {
      try {
        this.broadcastChannel.postMessage({
          type: 'PROJECT_UPDATED',
          sender: project.branch_name || '지부',
          payload: { updatedProject: project }
        });
      } catch (e) {}
    }
  }

  async syncProjectDelete(projectId) {
    this.lastSyncTime = new Date();

    if (this.db && this.isConnected) {
      try {
        await this.db.ref(`ecosystem_projects/${projectId}`).remove();
      } catch (err) {
        console.warn('[CloudSync] Firebase project deletion sync error:', err);
      }
    }

    if (this.broadcastChannel) {
      try {
        this.broadcastChannel.postMessage({
          type: 'PROJECT_DELETED',
          sender: 'HQ_CENTRAL',
          payload: { deletedProjectId: projectId }
        });
      } catch (e) {}
    }
  }

  async syncActivity(activity) {
    this.lastSyncTime = new Date();

    if (this.db && this.isConnected) {
      try {
        await this.db.ref(`ecosystem_activities/${activity.id}`).set(activity);
      } catch (err) {
        console.warn('[CloudSync] Firebase activity sync error:', err);
      }
    }

    if (this.broadcastChannel) {
      try {
        this.broadcastChannel.postMessage({
          type: 'ACTIVITY_ADDED',
          sender: activity.branch_name || '지부',
          payload: { newActivity: activity }
        });
      } catch (e) {}
    }
  }

  async syncAll(projects, activities) {
    if (this.db && this.isConnected) {
      try {
        const projObj = {};
        projects.forEach(p => { projObj[p.id] = p; });
        const actObj = {};
        activities.forEach(a => { actObj[a.id] = a; });

        await Promise.all([
          this.db.ref('ecosystem_projects').update(projObj),
          this.db.ref('ecosystem_activities').update(actObj)
        ]);
      } catch (err) {
        console.warn('[CloudSync] Full sync error:', err);
      }
    }

    if (this.broadcastChannel) {
      try {
        this.broadcastChannel.postMessage({
          type: 'SYNC_ALL',
          sender: 'HQ_CENTRAL',
          payload: { projects, activities }
        });
      } catch (e) {}
    }
  }

  triggerRemoteDataChange(data) {
    this.onRemoteDataCallbacks.forEach(cb => {
      try {
        cb(data);
      } catch (err) {
        console.error('Remote data callback error:', err);
      }
    });
  }

  setStatus(newStatus) {
    this.status = newStatus;
    this.onStatusChangeCallbacks.forEach(cb => {
      try {
        cb(newStatus);
      } catch (e) {}
    });
  }

  onStatusChange(callback) {
    if (callback && typeof callback === 'function') {
      this.onStatusChangeCallbacks.push(callback);
      callback(this.status);
    }
  }
}

window.cloudSync = new CloudSyncManager();
