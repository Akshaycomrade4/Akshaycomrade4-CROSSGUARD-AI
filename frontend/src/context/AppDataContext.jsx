import React, { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import {
  demoCameras,
  demoNotifications,
  demoRiskEvents,
} from '@/data/demoData';
import { checkBackendHealth } from '@/services/api/apiClient';
import { cameraService } from '@/services/api/cameraService';
import { alertService } from '@/services/api/alertService';
import { analyticsService } from '@/services/api/analyticsService';
import { videoService } from '@/services/api/videoService';
import { useAuth } from '@/hooks/useAuth';

const CAMERAS_STORAGE_KEY = 'crossguard_demo_cameras_v1';
const PREFS_STORAGE_KEY = 'crossguard_user_prefs_v1';

const defaultPreferences = {
  themeMode: 'dark', // 'dark' | 'light' | 'system'
  darkTheme: true,
  compactTables: false,
  showDemoBanners: true,
  highRiskAlerts: true,
  mediumRiskAlerts: true,
  soundNotifications: false,
  confidenceThresholdPlaceholder: 0.35,
  ttcHighThresholdPlaceholder: 1.8,
  ttcMediumThresholdPlaceholder: 3.5,
};

function resolveThemeMode(prefs) {
  if (prefs?.themeMode === 'light' || prefs?.themeMode === 'dark' || prefs?.themeMode === 'system') {
    return prefs.themeMode;
  }
  return prefs?.darkTheme === false ? 'light' : 'dark';
}

function getSystemTheme() {
  if (typeof window === 'undefined' || !window.matchMedia) return 'dark';
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export const AppDataContext = createContext(null);

function loadStoredJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function AppDataProvider({ children }) {
  const { isAuthenticated } = useAuth();

  const [cameras, setCameras] = useState(() => loadStoredJson(CAMERAS_STORAGE_KEY, demoCameras));
  const [events, setEvents] = useState(demoRiskEvents);
  const [videoJobs, setVideoJobs] = useState([]);
  const [notifications, setNotifications] = useState(demoNotifications);
  const [readNotificationIds, setReadNotificationIds] = useState({});
  const [preferences, setPreferences] = useState(() => {
    const merged = {
      ...defaultPreferences,
      ...loadStoredJson(PREFS_STORAGE_KEY, {}),
    };
    const mode = resolveThemeMode(merged);
    return {
      ...merged,
      themeMode: mode,
      darkTheme: mode === 'light' ? false : mode === 'dark' ? true : getSystemTheme() === 'dark',
    };
  });
  const [effectiveTheme, setEffectiveTheme] = useState(() => {
    const initialPrefs = {
      ...defaultPreferences,
      ...loadStoredJson(PREFS_STORAGE_KEY, {}),
    };
    const mode = resolveThemeMode(initialPrefs);
    return mode === 'system' ? getSystemTheme() : mode;
  });
  const [globalSearch, setGlobalSearch] = useState('');

  const [backendConnected, setBackendConnected] = useState(false);
  const [backendHealth, setBackendHealth] = useState(null);
  const [hotspotStats, setHotspotStats] = useState(null);
  const [dataSyncVersion, setDataSyncVersion] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [apiError, setApiError] = useState('');

  // Centralized theme application & persistence (dark / light / system)
  useEffect(() => {
    const mode = resolveThemeMode(preferences);
    const applyTheme = () => {
      const nextEffective = mode === 'system' ? getSystemTheme() : mode;
      setEffectiveTheme(nextEffective);
      const root = document.documentElement;
      root.classList.toggle('light', nextEffective === 'light');
      root.classList.toggle('dark', nextEffective === 'dark');
      root.setAttribute('data-theme', nextEffective);
      root.style.colorScheme = nextEffective;
    };

    applyTheme();
    try {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // Ignore storage quota issues
    }

    if (mode !== 'system' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    mq.addEventListener('change', applyTheme);
    return () => mq.removeEventListener('change', applyTheme);
  }, [preferences]);

  const buildLiveNotifications = useCallback((liveCams, liveEvents, liveJobs, readMap) => {
    const items = [];
    for (const evt of (liveEvents || []).slice(0, 10)) {
      if (evt.riskLevel === 'LOW') continue;
      const id = `notif-evt-${evt.id}`;
      items.push({
        id,
        type: evt.riskLevel === 'HIGH' ? 'high_risk' : 'medium_risk',
        title: evt.riskLevel === 'HIGH' ? 'High-Risk Event Logged' : 'Medium-Risk Warning',
        message:
          evt.evidence ||
          `${evt.pedestrianId || 'Road user'} & ${evt.motorcycleId || 'vehicle'} on ${evt.cameraId}`,
        timestamp: evt.timestamp,
        cameraId: evt.cameraId,
        read: Boolean(readMap[id]),
        isDemo: false,
      });
    }
    for (const cam of liveCams || []) {
      if (String(cam.status).toUpperCase() === 'OFFLINE') {
        const id = `notif-cam-${cam.id}`;
        items.push({
          id,
          type: 'camera_offline',
          title: 'Camera Offline',
          message: `${cam.name} (${cam.id}) is marked OFFLINE.`,
          timestamp: cam.createdAt || new Date().toISOString(),
          cameraId: cam.id,
          read: Boolean(readMap[id]),
          isDemo: false,
        });
      }
    }
    for (const job of (liveJobs || []).slice(0, 5)) {
      if (job.status !== 'COMPLETED' && job.status !== 'FAILED') continue;
      const id = `notif-job-${job.video_id}-${job.status}`;
      items.push({
        id,
        type: 'analysis_done',
        title: job.status === 'COMPLETED' ? 'Video Analysis Completed' : 'Video Analysis Failed',
        message:
          job.status === 'COMPLETED'
            ? `${job.original_filename} (${job.video_id}) — ${job.summary?.unique_track_ids ?? 0} unique tracks, ${job.summary?.incidents_created ?? 0} incidents.`
            : `${job.original_filename} (${job.video_id}) — ${job.error_message || 'Processing failed'}`,
        timestamp: job.completed_at || job.created_at || new Date().toISOString(),
        cameraId: job.camera_id || 'Unassigned',
        read: Boolean(readMap[id]),
        isDemo: false,
      });
    }
    return items;
  }, []);

  const refreshAllFromBackend = useCallback(async () => {
    setIsSyncing(true);
    setApiError('');

    const health = await checkBackendHealth();
    setBackendConnected(health.connected);
    setBackendHealth(health.data || null);

    if (!health.connected || !isAuthenticated) {
      if (!health.connected) {
        setCameras(loadStoredJson(CAMERAS_STORAGE_KEY, demoCameras));
        setEvents(demoRiskEvents);
        setVideoJobs([]);
        setNotifications(demoNotifications);
        setHotspotStats(null);
      }
      setIsSyncing(false);
      return;
    }

    try {
      const [camsRes, eventsRes, hotspotsRes, jobsList] = await Promise.all([
        cameraService.listCameras({ liveBackend: true }),
        alertService.listEvents({}, { liveBackend: true }),
        analyticsService.getHotspots({ liveBackend: true }),
        videoService.listVideos().catch(() => []),
      ]);
      setCameras(camsRes.data);
      setEvents(eventsRes.data);
      setVideoJobs(jobsList);
      setHotspotStats(hotspotsRes.data || null);
      setNotifications((prev) => {
        const readMap = { ...readNotificationIds };
        for (const p of prev) {
          if (p.read) readMap[p.id] = true;
        }
        return buildLiveNotifications(camsRes.data, eventsRes.data, jobsList, readMap);
      });
      setDataSyncVersion((v) => v + 1);
    } catch (err) {
      setCameras([]);
      setEvents([]);
      setVideoJobs([]);
      setNotifications([]);
      setHotspotStats(null);
      setApiError(
        err?.response?.data?.detail ||
          err?.message ||
          'Connected to monitoring service, but failed to load authenticated records.'
      );
    } finally {
      setIsSyncing(false);
    }
  }, [isAuthenticated, buildLiveNotifications, readNotificationIds]);

  useEffect(() => {
    refreshAllFromBackend();
  }, [refreshAllFromBackend]);

  useEffect(() => {
    if (!backendConnected) {
      try {
        localStorage.setItem(CAMERAS_STORAGE_KEY, JSON.stringify(cameras));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [cameras, backendConnected]);

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // Ignore storage quota errors
    }
  }, [preferences]);

  const addCamera = useCallback(
    async (cameraPayload) => {
      const response = await cameraService.createCamera(cameraPayload, {
        liveBackend: backendConnected,
      });
      const created = {
        ...response.data,
        recordedEvents: response.data.recordedEvents ?? 0,
        latestRiskLevel: response.data.latestRiskLevel || 'LOW',
        zones: response.data.zones || [],
      };
      if (backendConnected) {
        await refreshAllFromBackend();
      } else {
        setCameras((prev) => [created, ...prev]);
      }
      return created;
    },
    [backendConnected, refreshAllFromBackend]
  );

  const updateCamera = useCallback(
    async (cameraId, updates) => {
      const response = await cameraService.updateCamera(cameraId, updates, {
        liveBackend: backendConnected,
      });
      setCameras((prev) =>
        prev.map((cam) => (cam.id === cameraId ? { ...cam, ...response.data } : cam))
      );
    },
    [backendConnected]
  );

  const deleteCamera = useCallback(
    async (cameraId) => {
      await cameraService.deleteCamera(cameraId, { liveBackend: backendConnected });
      setCameras((prev) => prev.filter((cam) => cam.id !== cameraId));
    },
    [backendConnected]
  );

  const saveCameraZones = useCallback(
    async (cameraId, zones) => {
      await cameraService.saveCameraZones(cameraId, zones, {
        liveBackend: backendConnected,
      });
      setCameras((prev) =>
        prev.map((cam) => (cam.id === cameraId ? { ...cam, zones } : cam))
      );
    },
    [backendConnected]
  );

  const saveCameraCalibration = useCallback(
    async (cameraId, calibration) => {
      const res = await cameraService.saveCameraCalibration(cameraId, calibration, {
        liveBackend: backendConnected,
      });
      setCameras((prev) =>
        prev.map((cam) =>
          cam.id === cameraId ? { ...cam, ...(res?.data || {}), calibration } : cam
        )
      );
    },
    [backendConnected]
  );

  const resetDemoCameras = useCallback(async () => {
    if (!backendConnected) {
      setCameras(demoCameras);
      return;
    }

    for (const sampleCam of demoCameras) {
      const exists = cameras.some((c) => c.id === sampleCam.id);
      if (!exists) {
        try {
          await addCamera(sampleCam);
        } catch {
          // Skip duplicates or validation issues
        }
      }
    }
  }, [backendConnected, cameras, addCamera]);

  const updateEventStatus = useCallback(
    async (eventId, nextStatus) => {
      await alertService.updateEventStatus(eventId, nextStatus, {
        liveBackend: backendConnected,
      });
      setEvents((prev) =>
        prev.map((evt) => (evt.id === eventId ? { ...evt, status: nextStatus } : evt))
      );
    },
    [backendConnected]
  );

  const validateEvent = useCallback(
    async (eventId, validationStatus, validationNotes = '') => {
      const res = await alertService.validateIncident(
        eventId,
        { validationStatus, validationNotes },
        { liveBackend: backendConnected }
      );
      setEvents((prev) =>
        prev.map((evt) =>
          evt.id === eventId
            ? {
                ...evt,
                ...(res?.data || {}),
                validationStatus,
                validationNotes,
              }
            : evt
        )
      );
      setDataSyncVersion((v) => v + 1);
      return res?.data;
    },
    [backendConnected]
  );

  const markNotificationRead = useCallback((notificationId) => {
    setReadNotificationIds((prev) => ({ ...prev, [notificationId]: true }));
    setNotifications((prev) =>
      prev.map((n) => (n.id === notificationId ? { ...n, read: true } : n))
    );
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => {
      const nextRead = {};
      for (const n of prev) nextRead[n.id] = true;
      setReadNotificationIds((old) => ({ ...old, ...nextRead }));
      return prev.map((n) => ({ ...n, read: true }));
    });
  }, []);

  const toggleNotificationRead = useCallback((notificationId) => {
    setNotifications((prev) =>
      prev.map((n) => {
        if (n.id !== notificationId) return n;
        const nextVal = !n.read;
        setReadNotificationIds((old) => ({ ...old, [notificationId]: nextVal }));
        return { ...n, read: nextVal };
      })
    );
  }, []);

  const updatePreferences = useCallback((patch) => {
    setPreferences((prev) => {
      const next = { ...prev, ...patch };
      if ('themeMode' in patch) {
        next.darkTheme = patch.themeMode === 'dark' || (patch.themeMode === 'system' && getSystemTheme() === 'dark');
      } else if ('darkTheme' in patch) {
        next.themeMode = patch.darkTheme ? 'dark' : 'light';
      }
      return next;
    });
  }, []);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const value = useMemo(
    () => ({
      cameras,
      events,
      videoJobs,
      notifications,
      unreadCount,
      preferences,
      effectiveTheme,
      globalSearch,
      setGlobalSearch,
      backendConnected,
      backendHealth,
      hotspotStats,
      dataSyncVersion,
      isSyncing,
      apiError,
      refreshAllFromBackend,
      addCamera,
      updateCamera,
      deleteCamera,
      saveCameraZones,
      saveCameraCalibration,
      resetDemoCameras,
      updateEventStatus,
      validateEvent,
      markNotificationRead,
      markAllNotificationsRead,
      toggleNotificationRead,
      updatePreferences,
    }),
    [
      cameras,
      events,
      videoJobs,
      notifications,
      unreadCount,
      preferences,
      effectiveTheme,
      globalSearch,
      backendConnected,
      backendHealth,
      hotspotStats,
      dataSyncVersion,
      isSyncing,
      apiError,
      refreshAllFromBackend,
      addCamera,
      updateCamera,
      deleteCamera,
      saveCameraZones,
      saveCameraCalibration,
      resetDemoCameras,
      updateEventStatus,
      validateEvent,
      markNotificationRead,
      markAllNotificationsRead,
      toggleNotificationRead,
      updatePreferences,
    ]
  );

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}
