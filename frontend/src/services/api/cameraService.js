import { apiClient } from './apiClient';
import { demoCameras } from '@/data/demoData';

function mapCameraFromApi(cam) {
  return {
    id: cam.id,
    ownerUid: cam.owner_uid,
    name: cam.name,
    intersection: cam.intersection || '',
    location: cam.location,
    latitude: cam.latitude,
    longitude: cam.longitude,
    gpsAvailable: cam.gps_available !== undefined ? Boolean(cam.gps_available) : cam.latitude != null && cam.longitude != null,
    description: cam.description || '',
    status: cam.status || 'ONLINE',
    zones: Array.isArray(cam.zones) ? cam.zones : [],
    calibration: cam.calibration || {},
    recordedEvents: cam.recorded_events ?? 0,
    videosProcessed: cam.videos_processed ?? 0,
    latestRiskLevel: cam.latest_risk_level || 'LOW',
    highestRiskLevel: cam.highest_risk_level || cam.latest_risk_level || 'LOW',
    createdAt: cam.created_at,
    isDemo: false,
  };
}

export const cameraService = {
  async listCameras({ liveBackend = false } = {}) {
    if (liveBackend) {
      const { data } = await apiClient.get('/api/cameras');
      return { isDemo: false, data: (data || []).map(mapCameraFromApi) };
    }
    return { isDemo: true, data: demoCameras };
  },

  async createCamera(payload, { liveBackend = false } = {}) {
    if (liveBackend) {
      const hasCoords = payload.gpsAvailable !== false && payload.latitude !== null && payload.longitude !== null && payload.latitude !== '' && payload.longitude !== '';
      const { data } = await apiClient.post('/api/cameras', {
        id: payload.id || undefined,
        name: payload.name,
        intersection: payload.intersection || '',
        location: payload.location,
        latitude: hasCoords ? Number(payload.latitude) : null,
        longitude: hasCoords ? Number(payload.longitude) : null,
        gps_available: hasCoords,
        description: payload.description || '',
        status: payload.status || 'ONLINE',
        zones: payload.zones || [],
        calibration: payload.calibration || undefined,
      });
      return { isDemo: false, data: mapCameraFromApi(data) };
    }
    return { isDemo: true, data: { ...payload, isDemo: true } };
  },

  async updateCamera(cameraId, payload, { liveBackend = false } = {}) {
    if (liveBackend) {
      const hasCoords = payload.gpsAvailable !== false && payload.latitude !== null && payload.longitude !== null && payload.latitude !== '' && payload.longitude !== '';
      const { data } = await apiClient.put(`/api/cameras/${cameraId}`, {
        name: payload.name,
        intersection: payload.intersection,
        location: payload.location,
        latitude: hasCoords ? Number(payload.latitude) : null,
        longitude: hasCoords ? Number(payload.longitude) : null,
        gps_available: payload.gpsAvailable !== undefined ? Boolean(payload.gpsAvailable && hasCoords) : undefined,
        description: payload.description,
        status: payload.status,
      });
      return { isDemo: false, data: mapCameraFromApi(data) };
    }
    return { isDemo: true, data: { ...payload, id: cameraId, isDemo: true } };
  },

  async deleteCamera(cameraId, { liveBackend = false } = {}) {
    if (liveBackend) {
      await apiClient.delete(`/api/cameras/${cameraId}`);
      return { isDemo: false, deletedId: cameraId };
    }
    return { isDemo: true, deletedId: cameraId };
  },

  async saveCameraZones(cameraId, zones, { liveBackend = false } = {}) {
    if (liveBackend) {
      const { data } = await apiClient.put(`/api/cameras/${cameraId}/zones`, { zones });
      return { isDemo: false, data: mapCameraFromApi(data) };
    }
    return { isDemo: true, data: { cameraId, zones } };
  },

  async saveCameraCalibration(cameraId, calibration, { liveBackend = false } = {}) {
    if (liveBackend) {
      const { data } = await apiClient.put(`/api/cameras/${cameraId}/calibration`, { calibration });
      return { isDemo: false, data: mapCameraFromApi(data) };
    }
    return { isDemo: true, data: { cameraId, calibration } };
  },
};
