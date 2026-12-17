import { apiClient, checkBackendHealth } from './apiClient';
import {
  demoAnalyticsMetrics,
  demoDailyTraffic,
  demoHourlyTraffic,
  demoOverviewStats,
  demoRecentActivity,
} from '@/data/demoData';

function buildRangeParams({ range = 'all', startDate = '', endDate = '' } = {}) {
  const params = {};
  if (range && range !== 'all') {
    params.range = range;
  }
  if (range === 'custom') {
    if (startDate) params.start_date = startDate;
    if (endDate) params.end_date = endDate;
  }
  return params;
}

function mapHourlyTrends(trends = []) {
  return trends.map((t) => ({
    hour: t.hour,
    totalIncidents: t.total_incidents ?? 0,
    highRisk: t.high_risk ?? 0,
    mediumRisk: t.medium_risk ?? 0,
    lowRisk: t.low_risk ?? 0,
  }));
}

function mapDailyTrends(trends = []) {
  return trends.map((d) => ({
    day: d.date,
    date: d.date,
    pedestrians: d.pedestrians ?? 0,
    cars: d.cars ?? 0,
    motorcycles: d.motorcycles ?? 0,
    bicycles: d.bicycles ?? 0,
    buses: d.buses ?? 0,
    trucks: d.trucks ?? 0,
    twoWheelers: d.two_wheelers ?? (d.motorcycles ?? 0) + (d.bicycles ?? 0),
    totalFrameDetections: d.total_frame_detections ?? 0,
    uniqueObjects: d.unique_objects ?? 0,
    uniquePedestrians: d.unique_pedestrians ?? 0,
    uniqueMotorcycles: d.unique_motorcycles ?? 0,
    uniqueCars: d.unique_cars ?? 0,
    uniqueVehicles: d.unique_vehicles ?? 0,
    lineCrossings: d.line_crossings ?? 0,
    highRisk: d.high_risk ?? 0,
    mediumRisk: d.medium_risk ?? 0,
    lowRisk: d.low_risk ?? 0,
    totalIncidents: d.total_incidents ?? 0,
  }));
}

export const analyticsService = {
  async getDashboardOverview({ liveBackend, range = 'all', startDate = '', endDate = '' } = {}) {
    let useLive = liveBackend;
    if (useLive === undefined) {
      const health = await checkBackendHealth();
      useLive = health.connected;
    }

    if (useLive) {
      const params = buildRangeParams({ range, startDate, endDate });
      const [overviewRes, hourlyRes, dailyRes] = await Promise.all([
        apiClient.get('/api/analytics/overview', { params }),
        apiClient.get('/api/analytics/hourly-trends', { params }),
        apiClient.get('/api/analytics/daily-trends', { params }),
      ]);
      const ov = overviewRes.data;
      const hourlyList = mapHourlyTrends(hourlyRes.data?.trends || []);
      const dailyList = mapDailyTrends(dailyRes.data?.trends || []);

      return {
        isDemo: false,
        data: {
          stats: {
            isDemo: false,
            totalRoadUsersDetected: ov.total_detections_logged,
            pedestriansDetected: ov.pedestrian_detections_logged,
            twoWheelersDetected: ov.two_wheeler_detections_logged,
            fourWheelersDetected: ov.four_wheeler_detections_logged,
            uniqueObjectsTracked: ov.unique_objects_tracked ?? 0,
            uniquePedestriansTracked: ov.unique_pedestrians_tracked ?? 0,
            uniqueVehiclesTracked: ov.unique_vehicles_tracked ?? 0,
            uniqueByClass: ov.unique_by_class || {},
            frameByClass: ov.frame_by_class || {},
            countingLineCrossingsTotal: ov.counting_line_crossings_total ?? 0,
            uniqueVideosProcessed: ov.unique_videos_processed ?? ov.total_videos_processed ?? 0,
            highRiskEvents: ov.high_risk_events,
            mediumRiskEvents: ov.medium_risk_events,
            lowRiskEvents: ov.low_risk_events,
            totalIncidents: ov.total_incidents,
            rangeApplied: ov.range_applied || range,
          },
          hourlyTraffic: hourlyList,
          hourlyTrafficIsDemo: false,
          dailyTraffic: dailyList,
          dailyTrafficIsDemo: false,
          recentActivity: [
            {
              id: 'ACT-LIVE-1',
              type: 'system',
              title: 'FastAPI + SQLite Synchronized',
              detail: `${ov.total_cameras} camera(s), ${ov.unique_videos_processed ?? ov.total_videos_processed} deduplicated job(s), ${ov.unique_objects_tracked ?? 0} unique objects tracked (${ov.total_detections_logged} frame detections), ${ov.total_incidents} incident(s).`,
              timestamp: new Date().toISOString(),
            },
          ],
          measurementNote: ov.measurement_note,
        },
      };
    }

    return {
      isDemo: true,
      data: {
        stats: demoOverviewStats,
        hourlyTraffic: demoHourlyTraffic,
        hourlyTrafficIsDemo: true,
        dailyTraffic: demoDailyTraffic,
        dailyTrafficIsDemo: true,
        recentActivity: demoRecentActivity,
      },
    };
  },

  async getHotspots({ liveBackend, range = 'all', startDate = '', endDate = '' } = {}) {
    if (!liveBackend) {
      return { isDemo: true, data: null };
    }
    const params = buildRangeParams({ range, startDate, endDate });
    const { data } = await apiClient.get('/api/analytics/hotspots', { params });
    return { isDemo: false, data };
  },

  async getDetailedAnalytics({ liveBackend, range = 'all', startDate = '', endDate = '' } = {}) {
    let useLive = liveBackend;
    if (useLive === undefined) {
      const health = await checkBackendHealth();
      useLive = health.connected;
    }

    if (useLive) {
      const params = buildRangeParams({ range, startDate, endDate });
      const [
        overviewRes,
        distRes,
        hourlyRes,
        dailyRes,
        hotspotsRes,
        detStatsRes,
        latencyRes,
        farRes,
        accRes,
        trkRes,
        cmpRes,
      ] = await Promise.all([
        apiClient.get('/api/analytics/overview', { params }),
        apiClient.get('/api/analytics/risk-distribution', { params }),
        apiClient.get('/api/analytics/hourly-trends', { params }),
        apiClient.get('/api/analytics/daily-trends', { params }),
        apiClient.get('/api/analytics/hotspots', { params }),
        apiClient.get('/api/analytics/detection-stats', { params }).catch(() => ({ data: null })),
        apiClient.get('/api/analytics/alert-latency', { params }).catch(() => ({ data: null })),
        apiClient.get('/api/analytics/false-alarm-rate', { params }).catch(() => ({ data: null })),
        apiClient.get('/api/analytics/detection-accuracy').catch(() => ({ data: null })),
        apiClient.get('/api/analytics/tracking-performance').catch(() => ({ data: null })),
        apiClient.get('/api/analytics/model-comparison').catch(() => ({ data: null })),
      ]);
      const ov = overviewRes.data;
      const dist = distRes.data;
      const hourlyList = mapHourlyTrends(hourlyRes.data?.trends || []);
      const dailyList = mapDailyTrends(dailyRes.data?.trends || []);
      const hotspots = hotspotsRes.data;

      return {
        isDemo: false,
        data: {
          stats: {
            isDemo: false,
            totalRoadUsersDetected: ov.total_detections_logged,
            pedestriansDetected: ov.pedestrian_detections_logged,
            twoWheelersDetected: ov.two_wheeler_detections_logged,
            fourWheelersDetected: ov.four_wheeler_detections_logged,
            uniqueObjectsTracked: ov.unique_objects_tracked ?? 0,
            uniquePedestriansTracked: ov.unique_pedestrians_tracked ?? 0,
            uniqueVehiclesTracked: ov.unique_vehicles_tracked ?? 0,
            uniqueByClass: ov.unique_by_class || {},
            frameByClass: ov.frame_by_class || {},
            countingLineCrossingsTotal: ov.counting_line_crossings_total ?? 0,
            highRiskEvents: dist.high,
            mediumRiskEvents: dist.medium,
            lowRiskEvents: dist.low,
          },
          hourlyTraffic: hourlyList,
          hourlyTrafficIsDemo: false,
          dailyTraffic: dailyList,
          dailyTrafficIsDemo: false,
          nearMissSummary: {
            isDemo: false,
            totalRecordedNearMisses: dist.high + dist.medium,
            repeatedConflictLocations: (hotspots?.repeated_conflict_locations || []).map((loc) => ({
              cameraId: loc.camera_id,
              location: `${loc.camera_name} (${loc.camera_id})${loc.intersection ? ` — ${loc.intersection}` : ''}`,
              count: loc.total_incidents,
              primaryRisk: loc.high_risk > 0 ? 'HIGH' : loc.medium_risk > 0 ? 'MEDIUM' : 'LOW',
            })),
            cameraComparison: (hotspots?.cameras || []).map((cam) => ({
              cameraId: cam.camera_id,
              name: cam.camera_name,
              high: cam.high_risk,
              medium: cam.medium_risk,
              low: cam.low_risk,
            })),
          },
          detectionStats: detStatsRes.data,
          alertLatency: latencyRes.data,
          falseAlarmRate: farRes.data,
          detectionAccuracy: accRes.data,
          trackingPerformance: trkRes.data,
          modelComparison: cmpRes.data,
          performancePlaceholders: [],
          measurementNote: ov.measurement_note,
        },
      };
    }

    return {
      isDemo: true,
      data: {
        stats: demoOverviewStats,
        hourlyTraffic: demoHourlyTraffic,
        hourlyTrafficIsDemo: true,
        dailyTraffic: demoDailyTraffic,
        dailyTrafficIsDemo: true,
        nearMissSummary: demoAnalyticsMetrics.nearMissSummary,
        detectionStats: null,
        alertLatency: null,
        falseAlarmRate: null,
        detectionAccuracy: null,
        trackingPerformance: null,
        modelComparison: null,
        performancePlaceholders: demoAnalyticsMetrics.performancePlaceholders,
      },
    };
  },

  async runModelEvaluation(payload) {
    const { data } = await apiClient.post('/api/evaluation/run', payload, { timeout: 120000 });
    return data;
  },
};
