from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class DetectionResponse(BaseModel):
    id: int
    incident_id: str
    object_class: str
    track_id: str
    confidence: float
    bounding_box: List[float]
    timestamp: datetime


class IncidentResponse(BaseModel):
    id: str
    owner_uid: str
    camera_id: Optional[str] = None
    camera_name: Optional[str] = None
    intersection: Optional[str] = None
    video_id: Optional[str] = None
    incident_type: str
    risk_level: Literal["LOW", "MEDIUM", "HIGH"]
    confidence: float
    description: str
    pedestrian_track_id: Optional[str] = None
    vehicle_track_id: Optional[str] = None
    time_to_conflict: Optional[float] = None
    video_timestamp: Optional[str] = None
    evidence: Dict[str, Any] = Field(default_factory=dict)
    timestamp: datetime
    processing_status: str
    validation_status: str = "pending_review"
    validation_notes: str = ""
    validated_at: Optional[datetime] = None
    validated_by: Optional[str] = None
    alert_latency_ms: Optional[float] = None
    detections: List[DetectionResponse] = Field(default_factory=list)


class IncidentStatusUpdate(BaseModel):
    processing_status: str = Field(..., min_length=1, max_length=48)


class IncidentValidationUpdate(BaseModel):
    validation_status: Literal["pending_review", "true_positive", "false_positive", "uncertain"]
    validation_notes: str = Field(default="", max_length=1000)


class VideoUploadResponse(BaseModel):
    video_id: str
    original_filename: str
    file_size_bytes: int
    status: str
    fps: Optional[float] = None
    frame_count: Optional[int] = None
    width: Optional[int] = None
    height: Optional[int] = None
    duration_sec: Optional[float] = None
    message: str


class VideoProcessRequest(BaseModel):
    camera_id: Optional[str] = None
    confidence_threshold: Optional[float] = Field(default=None, ge=0.1, le=0.95)
    force_reprocess: bool = False


class VideoStatusResponse(BaseModel):
    video_id: str
    camera_id: Optional[str] = None
    original_filename: str
    file_size_bytes: int
    status: str
    fps: Optional[float] = None
    frame_count: Optional[int] = None
    width: Optional[int] = None
    height: Optional[int] = None
    duration_sec: Optional[float] = None
    processed_frames: int = 0
    summary: Dict[str, Any] = Field(default_factory=dict)
    error_message: Optional[str] = None
    created_at: datetime
    completed_at: Optional[datetime] = None
