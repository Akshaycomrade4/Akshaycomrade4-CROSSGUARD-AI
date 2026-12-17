from datetime import datetime, timezone
import json
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.firebase_auth import AuthenticatedUser, get_current_user
from app.models.incident import Incident
from app.schemas.incident import (
    DetectionResponse,
    IncidentResponse,
    IncidentStatusUpdate,
    IncidentValidationUpdate,
)

router = APIRouter(prefix="/api/incidents", tags=["Incidents"])


def _serialize_incident(inc: Incident) -> IncidentResponse:
    try:
        evidence = json.loads(inc.evidence_json or "{}")
    except json.JSONDecodeError:
        evidence = {}

    detections = []
    for det in inc.detections:
        try:
            bbox = json.loads(det.bounding_box or "[]")
        except json.JSONDecodeError:
            bbox = []
        detections.append(
            DetectionResponse(
                id=det.id,
                incident_id=det.incident_id,
                object_class=det.object_class,
                track_id=det.track_id,
                confidence=det.confidence,
                bounding_box=bbox,
                timestamp=det.timestamp,
            )
        )

    return IncidentResponse(
        id=inc.id,
        owner_uid=inc.owner_uid,
        camera_id=inc.camera_id,
        camera_name=inc.camera.name if inc.camera else None,
        intersection=inc.camera.intersection if inc.camera else None,
        video_id=inc.video_id,
        incident_type=inc.incident_type,
        risk_level=inc.risk_level,
        confidence=inc.confidence,
        description=inc.description,
        pedestrian_track_id=inc.pedestrian_track_id,
        vehicle_track_id=inc.vehicle_track_id,
        time_to_conflict=inc.time_to_conflict,
        video_timestamp=inc.video_timestamp,
        evidence=evidence,
        timestamp=inc.timestamp,
        processing_status=inc.processing_status,
        validation_status=getattr(inc, "validation_status", "pending_review") or "pending_review",
        validation_notes=getattr(inc, "validation_notes", "") or "",
        validated_at=getattr(inc, "validated_at", None),
        validated_by=getattr(inc, "validated_by", None),
        alert_latency_ms=getattr(inc, "alert_latency_ms", None),
        detections=detections,
    )


@router.get("", response_model=List[IncidentResponse])
def list_incidents(
    risk_level: Optional[str] = Query(default=None),
    camera_id: Optional[str] = Query(default=None),
    processing_status: Optional[str] = Query(default=None),
    validation_status: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    query = db.query(Incident).filter(Incident.owner_uid == current_user.uid)

    if risk_level and risk_level.upper() != "ALL":
        query = query.filter(Incident.risk_level == risk_level.upper())
    if camera_id and camera_id.upper() != "ALL":
        query = query.filter(Incident.camera_id == camera_id)
    if processing_status and processing_status.upper() != "ALL":
        query = query.filter(Incident.processing_status == processing_status)
    if validation_status and validation_status.upper() != "ALL":
        query = query.filter(Incident.validation_status == validation_status.lower())

    incidents = query.order_by(Incident.timestamp.desc()).all()
    return [_serialize_incident(inc) for inc in incidents]


@router.get("/{incident_id}", response_model=IncidentResponse)
def get_incident(
    incident_id: str,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    inc = (
        db.query(Incident)
        .filter(Incident.id == incident_id, Incident.owner_uid == current_user.uid)
        .first()
    )
    if not inc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found.")
    return _serialize_incident(inc)


@router.patch("/{incident_id}/status", response_model=IncidentResponse)
def update_incident_status(
    incident_id: str,
    payload: IncidentStatusUpdate,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    inc = (
        db.query(Incident)
        .filter(Incident.id == incident_id, Incident.owner_uid == current_user.uid)
        .first()
    )
    if not inc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found.")

    inc.processing_status = payload.processing_status.strip()
    db.commit()
    db.refresh(inc)
    return _serialize_incident(inc)


@router.post("/{incident_id}/validate", response_model=IncidentResponse)
def validate_incident(
    incident_id: str,
    payload: IncidentValidationUpdate,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    inc = (
        db.query(Incident)
        .filter(Incident.id == incident_id, Incident.owner_uid == current_user.uid)
        .first()
    )
    if not inc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found.")

    inc.validation_status = payload.validation_status
    inc.validation_notes = payload.validation_notes.strip()
    if payload.validation_status == "pending_review":
        inc.validated_at = None
        inc.validated_by = None
    else:
        inc.validated_at = datetime.now(timezone.utc)
        inc.validated_by = current_user.email or current_user.uid
    db.commit()
    db.refresh(inc)
    return _serialize_incident(inc)
