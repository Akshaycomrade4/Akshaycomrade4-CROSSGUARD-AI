from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class GroundTruthBox(BaseModel):
    object_class: str = Field(..., min_length=1, max_length=48)
    bbox: List[float] = Field(..., min_length=4, max_length=4)  # [x1, y1, x2, y2] in pixels
    track_id: Optional[int] = None


class GroundTruthCollisionEvent(BaseModel):
    risk_level: Literal["LOW", "MEDIUM", "HIGH"] = "HIGH"
    is_collision_risk: bool = True
    track_a: Optional[int] = None
    track_b: Optional[int] = None
    notes: str = ""


class GroundTruthAnnotationCreate(BaseModel):
    video_id: Optional[str] = None
    camera_id: Optional[str] = None
    frame_index: int = Field(default=0, ge=0)
    timestamp_sec: float = Field(default=0.0, ge=0.0)
    frame_width: int = Field(default=640, ge=1)
    frame_height: int = Field(default=480, ge=1)
    annotations: List[GroundTruthBox] = Field(default_factory=list)
    collision_gt: List[GroundTruthCollisionEvent] = Field(default_factory=list)
    notes: str = Field(default="", max_length=1000)


class GroundTruthAnnotationResponse(BaseModel):
    id: str
    owner_uid: str
    video_id: Optional[str] = None
    camera_id: Optional[str] = None
    frame_index: int
    timestamp_sec: float
    frame_width: int
    frame_height: int
    annotations: List[Dict[str, Any]] = Field(default_factory=list)
    collision_gt: List[Dict[str, Any]] = Field(default_factory=list)
    notes: str = ""
    created_at: datetime


class EvaluationRunRequest(BaseModel):
    video_id: Optional[str] = None
    config_label: str = Field(default="phase5_tuned", min_length=1, max_length=64)
    model_path: Optional[str] = None
    imgsz: int = Field(default=960, ge=320, le=1920)
    conf_threshold: float = Field(default=0.25, ge=0.05, le=0.95)
    iou_threshold: float = Field(default=0.45, ge=0.1, le=0.9)
    notes: str = Field(default="", max_length=1000)


class EvaluationResultResponse(BaseModel):
    id: str
    owner_uid: str
    video_id: Optional[str] = None
    model_name: str
    config_label: str
    imgsz: int
    conf_threshold: float
    frames_evaluated: int
    precision: float
    recall: float
    f1_score: float
    map50: float
    map50_95: float
    per_class: Dict[str, Any] = Field(default_factory=dict)
    confusion_matrix: Dict[str, Any] = Field(default_factory=dict)
    tracking_metrics: Dict[str, Any] = Field(default_factory=dict)
    collision_metrics: Dict[str, Any] = Field(default_factory=dict)
    avg_inference_ms: float
    processing_fps: float
    notes: str = ""
    created_at: datetime
