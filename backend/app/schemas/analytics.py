from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class AnalyticsOverviewResponse(BaseModel):
    total_cameras: int
    online_cameras: int
    total_videos_processed: int
    unique_videos_processed: int = 0
    total_incidents: int
    high_risk_events: int
    medium_risk_events: int
    low_risk_events: int
    total_detections_logged: int
    pedestrian_detections_logged: int
    two_wheeler_detections_logged: int
    four_wheeler_detections_logged: int
    # Distinct unique-object and counting-line aggregates across deduplicated SQLite jobs
    unique_objects_tracked: int = 0
    unique_pedestrians_tracked: int = 0
    unique_vehicles_tracked: int = 0
    unique_by_class: Dict[str, int] = Field(default_factory=dict)
    frame_by_class: Dict[str, int] = Field(default_factory=dict)
    counting_line_crossings_total: int = 0
    range_applied: str = "all"
    measurement_note: str


class RiskDistributionResponse(BaseModel):
    high: int
    medium: int
    low: int
    total: int
    range_applied: str = "all"


class HourlyTrendPoint(BaseModel):
    hour: str
    total_incidents: int
    high_risk: int
    medium_risk: int
    low_risk: int


class HourlyTrendsResponse(BaseModel):
    trends: List[HourlyTrendPoint]
    camera_filter: Optional[str] = None
    range_applied: str = "all"


class DailyTrendPoint(BaseModel):
    date: str
    pedestrians: int = 0
    cars: int = 0
    motorcycles: int = 0
    bicycles: int = 0
    buses: int = 0
    trucks: int = 0
    two_wheelers: int = 0
    total_frame_detections: int = 0
    unique_objects: int = 0
    unique_pedestrians: int = 0
    unique_motorcycles: int = 0
    unique_cars: int = 0
    unique_vehicles: int = 0
    line_crossings: int = 0
    high_risk: int = 0
    medium_risk: int = 0
    low_risk: int = 0
    total_incidents: int = 0


class DailyTrendsResponse(BaseModel):
    trends: List[DailyTrendPoint]
    range_applied: str = "all"
    total_days: int = 0
    note: str = (
        "Frame detections and unique tracked objects are aggregated separately from "
        "deduplicated completed VideoJob records and stored SQLite incidents."
    )


class CameraHotspotStat(BaseModel):
    camera_id: str
    camera_name: str
    intersection: str
    location: str
    status: str
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    gps_available: bool = True
    total_incidents: int
    high_risk: int
    medium_risk: int
    low_risk: int
    videos_processed: int = 0


class HotspotZone(BaseModel):
    zone_id: str
    label: str
    center_lat: float
    center_lng: float
    radius_m: float
    risk_level: str
    total_incidents: int
    high_risk: int
    medium_risk: int
    low_risk: int
    camera_ids: List[str] = Field(default_factory=list)
    camera_names: List[str] = Field(default_factory=list)


class HotspotsResponse(BaseModel):
    cameras: List[CameraHotspotStat]
    repeated_conflict_locations: List[CameraHotspotStat]
    hotspot_zones: List[HotspotZone] = Field(default_factory=list)
    gps_pending_cameras: int = 0
    unassigned_incidents: int = 0
    total_incidents: int


class DetectionStatsResponse(BaseModel):
    status: str  # LIVE SQLITE | INSUFFICIENT DATA
    total_frame_detections: int
    total_unique_tracked: int
    by_class_frame: Dict[str, int] = Field(default_factory=dict)
    by_class_unique: Dict[str, int] = Field(default_factory=dict)
    avg_confidence_by_class: Dict[str, float] = Field(default_factory=dict)
    confidence_distribution: Dict[str, int] = Field(default_factory=dict)
    avg_processing_fps: Optional[float] = None
    avg_inference_ms: Optional[float] = None
    videos_measured: int = 0
    range_applied: str = "all"


class AlertLatencyTrendPoint(BaseModel):
    timestamp: str
    incident_id: Optional[str] = None
    video_id: Optional[str] = None
    inference_ms: float
    tracking_ms: float
    risk_ms: float
    alert_generation_latency_ms: float
    total_pipeline_ms: float


class AlertLatencyResponse(BaseModel):
    status: str  # MEASURED | INSUFFICIENT DATA
    message: str
    alerts_measured: int
    avg_alert_latency_ms: Optional[float] = None
    median_alert_latency_ms: Optional[float] = None
    min_alert_latency_ms: Optional[float] = None
    max_alert_latency_ms: Optional[float] = None
    p95_alert_latency_ms: Optional[float] = None
    avg_inference_ms: Optional[float] = None
    avg_total_pipeline_ms: Optional[float] = None
    trend: List[AlertLatencyTrendPoint] = Field(default_factory=list)


class FalseAlarmRateResponse(BaseModel):
    status: str  # VALIDATED | PENDING REVIEW | INSUFFICIENT DATA
    message: str
    total_alerts: int
    true_positives: int
    false_positives: int
    uncertain: int
    pending_review: int
    true_negatives: int
    validated_samples: int
    evaluation_samples: int
    false_positive_rate_pct: Optional[float] = None
    false_discovery_rate_pct: Optional[float] = None


class DetectionAccuracyResponse(BaseModel):
    status: str  # VALIDATED | INSUFFICIENT DATA
    message: str
    evaluations_count: int
    frames_evaluated: int
    precision: Optional[float] = None
    recall: Optional[float] = None
    f1_score: Optional[float] = None
    map50: Optional[float] = None
    map50_95: Optional[float] = None
    per_class: Dict[str, Dict[str, float]] = Field(default_factory=dict)
    confusion_matrix: Dict[str, Any] = Field(default_factory=dict)
    collision_metrics: Dict[str, Any] = Field(default_factory=dict)
    latest_model: Optional[str] = None
    latest_config: Optional[str] = None


class TrackingPerformanceResponse(BaseModel):
    status: str  # MEASURED | VALIDATED | INSUFFICIENT DATA
    message: str
    total_unique_tracks: int
    total_id_reassociations: int
    avg_track_duration_sec: Optional[float] = None
    avg_points_per_track: Optional[float] = None
    id_switches: Optional[int] = None
    track_fragmentations: Optional[int] = None
    idf1: Optional[float] = None
    hota: Optional[float] = None
    evaluated_sequences: int = 0


class ModelComparisonItem(BaseModel):
    evaluation_id: str
    config_label: str
    model_name: str
    imgsz: int
    conf_threshold: float
    frames_evaluated: int
    precision: float
    recall: float
    f1_score: float
    map50: float
    map50_95: float
    id_switches: Optional[int] = None
    idf1: Optional[float] = None
    avg_inference_ms: float
    processing_fps: float
    created_at: str


class ModelComparisonResponse(BaseModel):
    status: str
    message: str
    models: List[ModelComparisonItem] = Field(default_factory=list)
