import json
import uuid
from typing import List

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.firebase_auth import AuthenticatedUser, get_current_user
from app.models.camera import Camera
from app.models.incident import Incident, VideoJob
from app.schemas.camera import (
    CameraCalibrationUpdate,
    CameraCreate,
    CameraResponse,
    CameraUpdate,
    CameraZonesUpdate,
)

router = APIRouter(prefix="/api/cameras", tags=["Cameras"])


def _serialize_camera(cam: Camera, db: Session) -> CameraResponse:
    incidents = (
        db.query(Incident)
        .filter(Incident.camera_id == cam.id, Incident.owner_uid == cam.owner_uid)
        .order_by(Incident.timestamp.desc())
        .all()
    )
    videos_processed = (
        db.query(VideoJob)
        .filter(
            VideoJob.camera_id == cam.id,
            VideoJob.owner_uid == cam.owner_uid,
            VideoJob.status == "COMPLETED",
        )
        .count()
    )
    latest_risk = incidents[0].risk_level if incidents else "LOW"
    rank_map = {"LOW": 1, "MEDIUM": 2, "HIGH": 3}
    highest_risk = "LOW"
    for inc in incidents:
        if rank_map.get(inc.risk_level, 0) > rank_map.get(highest_risk, 0):
            highest_risk = inc.risk_level

    gps_ok = bool(getattr(cam, "gps_available", 1))
    lat_val = cam.latitude if gps_ok else None
    lng_val = cam.longitude if gps_ok else None

    try:
        zones = json.loads(cam.zones_json or "[]")
    except json.JSONDecodeError:
        zones = []

    try:
        calibration = json.loads(getattr(cam, "calibration_json", "{}") or "{}")
    except json.JSONDecodeError:
        calibration = {}

    return CameraResponse(
        id=cam.id,
        owner_uid=cam.owner_uid,
        name=cam.name,
        intersection=cam.intersection,
        location=cam.location,
        latitude=lat_val,
        longitude=lng_val,
        gps_available=gps_ok,
        description=cam.description,
        status=cam.status,
        zones=zones,
        calibration=calibration,
        recorded_events=len(incidents),
        videos_processed=videos_processed,
        latest_risk_level=latest_risk,
        highest_risk_level=highest_risk,
        created_at=cam.created_at,
    )


@router.get("", response_model=List[CameraResponse])
def list_cameras(
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    cameras = (
        db.query(Camera)
        .filter(Camera.owner_uid == current_user.uid)
        .order_by(Camera.created_at.desc())
        .all()
    )
    return [_serialize_camera(cam, db) for cam in cameras]


@router.post("", response_model=CameraResponse, status_code=status.HTTP_201_CREATED)
def create_camera(
    payload: CameraCreate,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    camera_id = (payload.id or f"CAM-{uuid.uuid4().hex[:8].upper()}").strip()
    existing = db.query(Camera).filter(Camera.id == camera_id).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Camera with ID '{camera_id}' already exists.",
        )

    has_coords = payload.latitude is not None and payload.longitude is not None
    gps_flag = 1 if (payload.gps_available if payload.gps_available is not None else has_coords) and has_coords else 0

    cam = Camera(
        id=camera_id,
        owner_uid=current_user.uid,
        name=payload.name.strip(),
        intersection=payload.intersection.strip(),
        location=payload.location.strip(),
        latitude=float(payload.latitude) if has_coords else 0.0,
        longitude=float(payload.longitude) if has_coords else 0.0,
        gps_available=gps_flag,
        description=payload.description.strip(),
        status=payload.status,
        zones_json=json.dumps([z.model_dump() for z in payload.zones]),
        calibration_json=json.dumps(payload.calibration.model_dump() if payload.calibration else {}),
    )
    db.add(cam)
    db.commit()
    db.refresh(cam)
    return _serialize_camera(cam, db)


@router.get("/{camera_id}", response_model=CameraResponse)
def get_camera(
    camera_id: str,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    cam = (
        db.query(Camera)
        .filter(Camera.id == camera_id, Camera.owner_uid == current_user.uid)
        .first()
    )
    if not cam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Camera not found.")
    return _serialize_camera(cam, db)


@router.put("/{camera_id}", response_model=CameraResponse)
def update_camera(
    camera_id: str,
    payload: CameraUpdate,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    cam = (
        db.query(Camera)
        .filter(Camera.id == camera_id, Camera.owner_uid == current_user.uid)
        .first()
    )
    if not cam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Camera not found.")

    update_data = payload.model_dump(exclude_unset=True)
    lat_in = update_data.pop("latitude", "__unset__")
    lng_in = update_data.pop("longitude", "__unset__")
    gps_in = update_data.pop("gps_available", None)

    for field, value in update_data.items():
        setattr(cam, field, value.strip() if isinstance(value, str) else value)

    if lat_in != "__unset__" or lng_in != "__unset__" or gps_in is not None:
        if lat_in is None or lng_in is None or gps_in is False:
            cam.gps_available = 0
            cam.latitude = 0.0
            cam.longitude = 0.0
        else:
            if lat_in != "__unset__":
                cam.latitude = float(lat_in)
            if lng_in != "__unset__":
                cam.longitude = float(lng_in)
            cam.gps_available = 1

    db.commit()
    db.refresh(cam)
    return _serialize_camera(cam, db)


@router.put("/{camera_id}/zones", response_model=CameraResponse)
def update_camera_zones(
    camera_id: str,
    payload: CameraZonesUpdate,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    cam = (
        db.query(Camera)
        .filter(Camera.id == camera_id, Camera.owner_uid == current_user.uid)
        .first()
    )
    if not cam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Camera not found.")

    cam.zones_json = json.dumps([z.model_dump() for z in payload.zones])
    db.commit()
    db.refresh(cam)
    return _serialize_camera(cam, db)


@router.put("/{camera_id}/calibration", response_model=CameraResponse)
def update_camera_calibration(
    camera_id: str,
    payload: CameraCalibrationUpdate,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    cam = (
        db.query(Camera)
        .filter(Camera.id == camera_id, Camera.owner_uid == current_user.uid)
        .first()
    )
    if not cam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Camera not found.")

    cam.calibration_json = json.dumps(payload.calibration.model_dump())
    db.commit()
    db.refresh(cam)
    return _serialize_camera(cam, db)


@router.delete("/{camera_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_camera(
    camera_id: str,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    cam = (
        db.query(Camera)
        .filter(Camera.id == camera_id, Camera.owner_uid == current_user.uid)
        .first()
    )
    if not cam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Camera not found.")

    db.delete(cam)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
