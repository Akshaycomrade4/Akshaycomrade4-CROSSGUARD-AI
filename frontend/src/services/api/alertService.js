import { apiClient } from './apiClient';
import { demoRiskEvents } from '@/data/demoData';

function mapIncidentFromApi(inc) {
  const evidence = inc.evidence || {};
  const isCalibrated = Boolean(evidence.calibrated);
  return {
    id: inc.id,
    timestamp: inc.timestamp,
    cameraId: inc.camera_id || 'UNASSIGNED',
    cameraName: inc.camera_name || inc.camera_id || 'Uploaded Video',
    intersection: inc.intersection || 'Video Upload Analysis',
    videoId: inc.video_id || null,
    pedestrianId: inc.pedestrian_track_id || 'PED-N/A',
    twoWheelerId: inc.vehicle_track_id || 'VEH-N/A',
    riskLevel: inc.risk_level,
    timeToConflict: inc.time_to_conflict,
    status: inc.processing_status || 'Logged',
    validationStatus: inc.validation_status || 'pending_review',
    validationNotes: inc.validation_notes || '',
    validatedAt: inc.validated_at || null,
    validatedBy: inc.validated_by || null,
    alertLatencyMs: inc.alert_latency_ms ?? evidence.alert_generation_latency_ms ?? null,
    videoTimestamp: inc.video_timestamp || '00:00:00',
    confidence: inc.confidence,
    description: inc.description,
    incidentType: inc.incident_type,
    evidenceImageUrl: evidence.evidence_image_url || null,
    isDemo: false,
    pedestrianTrajectory: evidence.pedestrian_trajectory || [],
    twoWheelerTrajectory: evidence.vehicle_trajectory || [],
    predictedConflictZone: { x: 240, y: 185, width: 56, height: 42 },
    riskEvidence: {
      summary: inc.description,
      calibrated: isCalibrated,
      riskScore: evidence.risk_score ?? null,
      pedestrianSpeedEstimate:
        isCalibrated && evidence.pedestrian_speed_kmh !== null && evidence.pedestrian_speed_kmh !== undefined
          ? `${evidence.pedestrian_speed_kmh} km/h (calibrated)`
          : evidence.pedestrian_velocity_px_per_sec
          ? `${evidence.pedestrian_velocity_px_per_sec.speed} px/s (uncalibrated image space)`
          : 'Uncalibrated',
      twoWheelerSpeedEstimate:
        isCalibrated && evidence.vehicle_speed_kmh !== null && evidence.vehicle_speed_kmh !== undefined
          ? `${evidence.vehicle_speed_kmh} km/h (calibrated)`
          : evidence.vehicle_velocity_px_per_sec
          ? `${evidence.vehicle_velocity_px_per_sec.speed} px/s (uncalibrated image space)`
          : 'Uncalibrated',
      minimumPredictedDistance:
        isCalibrated && evidence.dcpa_m !== null && evidence.dcpa_m !== undefined
          ? `${evidence.dcpa_m} m (calibrated)`
          : evidence.min_predicted_gap_px !== undefined
          ? `${evidence.min_predicted_gap_px} px (uncalibrated)`
          : 'N/A',
      zoneOverlap:
        Array.isArray(evidence.zones_triggered) && evidence.zones_triggered.length > 0
          ? evidence.zones_triggered.join(', ')
          : evidence.pedestrian_crossing_behavior
          ? 'Perpendicular pedestrian crossing vector'
          : evidence.is_approaching
          ? 'Converging trajectories (image space)'
          : 'Proximity threshold',
    },
  };
}

export const alertService = {
  async listEvents(filters = {}, { liveBackend = false } = {}) {
    if (liveBackend) {
      const params = {};
      if (filters.riskLevel && filters.riskLevel !== 'ALL') params.risk_level = filters.riskLevel;
      if (filters.cameraId && filters.cameraId !== 'ALL') params.camera_id = filters.cameraId;
      if (filters.status && filters.status !== 'ALL') params.processing_status = filters.status;

      const { data } = await apiClient.get('/api/incidents', { params });
      return { isDemo: false, data: (data || []).map(mapIncidentFromApi) };
    }

    let results = [...demoRiskEvents];
    if (filters.riskLevel && filters.riskLevel !== 'ALL') {
      results = results.filter((e) => e.riskLevel === filters.riskLevel);
    }
    if (filters.cameraId && filters.cameraId !== 'ALL') {
      results = results.filter((e) => e.cameraId === filters.cameraId);
    }
    if (filters.status && filters.status !== 'ALL') {
      results = results.filter((e) => e.status === filters.status);
    }
    return { isDemo: true, data: results };
  },

  async getEventById(eventId, { liveBackend = false } = {}) {
    if (liveBackend) {
      const { data } = await apiClient.get(`/api/incidents/${eventId}`);
      return { isDemo: false, data: mapIncidentFromApi(data) };
    }

    const found = demoRiskEvents.find((e) => e.id === eventId) || null;
    return { isDemo: true, data: found };
  },

  async updateEventStatus(eventId, status, { liveBackend = false } = {}) {
    if (liveBackend) {
      const { data } = await apiClient.patch(`/api/incidents/${eventId}/status`, {
        processing_status: status,
      });
      return { isDemo: false, data: mapIncidentFromApi(data) };
    }

    return {
      isDemo: true,
      data: { id: eventId, status },
    };
  },

  async validateIncident(
    eventId,
    { validationStatus, validationNotes = '' },
    { liveBackend = false } = {}
  ) {
    if (liveBackend) {
      const { data } = await apiClient.post(`/api/incidents/${eventId}/validate`, {
        validation_status: validationStatus,
        validation_notes: validationNotes,
      });
      return { isDemo: false, data: mapIncidentFromApi(data) };
    }

    return {
      isDemo: true,
      data: {
        id: eventId,
        validationStatus,
        validationNotes,
      },
    };
  },
};
