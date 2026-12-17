from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class ZonePoint(BaseModel):
    x: float = Field(..., ge=0.0, le=1.0)
    y: float = Field(..., ge=0.0, le=1.0)


class CameraZone(BaseModel):
    id: str
    type: str
    name: str
    points: List[ZonePoint] = Field(default_factory=list)
    intended_direction: Optional[Literal["both", "inbound", "outbound"]] = "both"
    inbound_label: Optional[str] = "Inbound"
    outbound_label: Optional[str] = "Outbound"


class CalibrationPoint(BaseModel):
    x: float
    y: float


class CameraCalibration(BaseModel):
    enabled: bool = False
    method: Literal["none", "pixels_per_meter", "homography_4pt"] = "none"
    pixels_per_meter: Optional[float] = Field(default=None, gt=0.0)
    image_points: List[CalibrationPoint] = Field(default_factory=list)
    world_points_m: List[CalibrationPoint] = Field(default_factory=list)
    focal_length_px: Optional[float] = Field(default=None, gt=0.0)
    notes: str = Field(default="", max_length=500)


class CameraBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    intersection: str = Field(default="", max_length=200)
    location: str = Field(..., min_length=1, max_length=240)
    latitude: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    longitude: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    gps_available: Optional[bool] = None
    description: str = Field(default="", max_length=1000)
    status: Literal["ONLINE", "OFFLINE"] = "ONLINE"


class CameraCreate(CameraBase):
    id: Optional[str] = Field(default=None, max_length=64)
    zones: List[CameraZone] = Field(default_factory=list)
    calibration: Optional[CameraCalibration] = None


class CameraUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=160)
    intersection: Optional[str] = Field(default=None, max_length=200)
    location: Optional[str] = Field(default=None, min_length=1, max_length=240)
    latitude: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    longitude: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    description: Optional[str] = Field(default=None, max_length=1000)
    status: Optional[Literal["ONLINE", "OFFLINE"]] = None


class CameraZonesUpdate(BaseModel):
    zones: List[CameraZone] = Field(default_factory=list)


class CameraCalibrationUpdate(BaseModel):
    calibration: CameraCalibration


class CameraResponse(CameraBase):
    id: str
    owner_uid: str
    gps_available: bool = True
    zones: List[CameraZone] = Field(default_factory=list)
    calibration: Dict[str, Any] = Field(default_factory=dict)
    recorded_events: int = 0
    videos_processed: int = 0
    latest_risk_level: str = "LOW"
    highest_risk_level: str = "LOW"
    created_at: datetime

    model_config = {"from_attributes": True}
