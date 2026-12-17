import json
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import cv2
import numpy as np
from sqlalchemy.orm import Session

from app.ai.collision_predictor import RiskAssessment
from app.config import settings
from app.models.detection import Detection
from app.models.incident import AlertLatencyLog, Incident


def format_video_clock(seconds: float) -> str:
    total = max(0, int(seconds))
    hrs = total // 3600
    mins = (total % 3600) // 60
    secs = total % 60
    return f"{hrs:02d}:{mins:02d}:{secs:02d}"


def _save_evidence_snapshot(
    frame: Optional[np.ndarray],
    video_id: Optional[str],
    incident_id: str,
    assessment: RiskAssessment,
) -> Optional[str]:
    if frame is None or not video_id:
        return None

    try:
        out_dir = Path(settings.PROCESSED_DIR) / video_id
        out_dir.mkdir(parents=True, exist_ok=True)
        annotated = frame.copy()

        ped_box = [int(v) for v in assessment.evidence.get("pedestrian_bbox", [0, 0, 0, 0])]
        veh_box = [int(v) for v in assessment.evidence.get("vehicle_bbox", [0, 0, 0, 0])]
        risk_color = (
            (68, 68, 239)
            if assessment.risk_level == "HIGH"
            else (11, 158, 245)
            if assessment.risk_level == "MEDIUM"
            else (94, 197, 34)
        )

        cv2.rectangle(annotated, (ped_box[0], ped_box[1]), (ped_box[2], ped_box[3]), (238, 211, 34), 2)
        cv2.putText(
            annotated,
            f"PED-{assessment.pedestrian_track_id}",
            (ped_box[0], max(14, ped_box[1] - 6)),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.5,
            (238, 211, 34),
            1,
        )

        cv2.rectangle(annotated, (veh_box[0], veh_box[1]), (veh_box[2], veh_box[3]), risk_color, 2)
        cv2.putText(
            annotated,
            f"{assessment.vehicle_class.upper()} #{assessment.vehicle_track_id} [{assessment.risk_level}]",
            (veh_box[0], max(14, veh_box[1] - 6)),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.5,
            risk_color,
            1,
        )

        filename = f"{incident_id}.jpg"
        cv2.imwrite(str(out_dir / filename), annotated)
        return f"/api/videos/{video_id}/evidence/{filename}"
    except Exception:
        return None


class AlertService:
    """Persists risk assessments, detections, and evidence frame references in SQLite."""

    def record_risk_assessment(
        self,
        db: Session,
        owner_uid: str,
        assessment: RiskAssessment,
        camera_id: Optional[str],
        video_id: Optional[str],
        video_time_sec: float,
        evidence_frame: Optional[np.ndarray] = None,
        frame_index: int = 0,
        frame_capture_ts: Optional[datetime] = None,
        detection_done_ts: Optional[datetime] = None,
        tracking_done_ts: Optional[datetime] = None,
        risk_done_ts: Optional[datetime] = None,
        inference_ms: float = 0.0,
        tracking_ms: float = 0.0,
        risk_ms: float = 0.0,
    ) -> Incident:
        incident_id = f"INC-{uuid.uuid4().hex[:10].upper()}"
        alert_created_ts = datetime.now(timezone.utc)
        now = alert_created_ts
        video_ts = format_video_clock(video_time_sec)

        cap_ts = frame_capture_ts or alert_created_ts
        det_ts = detection_done_ts or alert_created_ts
        trk_ts = tracking_done_ts or alert_created_ts
        rsk_ts = risk_done_ts or alert_created_ts
        alert_latency_ms = round(max(0.0, (alert_created_ts - cap_ts).total_seconds() * 1000.0), 2)

        evidence_url = _save_evidence_snapshot(evidence_frame, video_id, incident_id, assessment)
        evidence_payload = dict(assessment.evidence)
        evidence_payload["alert_generation_latency_ms"] = alert_latency_ms
        if evidence_url:
            evidence_payload["evidence_image_url"] = evidence_url

        status_label = (
            "Active Warning"
            if assessment.risk_level == "HIGH"
            else "Under Review"
            if assessment.risk_level == "MEDIUM"
            else "Logged"
        )

        incident = Incident(
            id=incident_id,
            owner_uid=owner_uid,
            camera_id=camera_id,
            video_id=video_id,
            incident_type=assessment.incident_type,
            risk_level=assessment.risk_level,
            confidence=assessment.confidence,
            description=assessment.explanation,
            pedestrian_track_id=f"PED-{assessment.pedestrian_track_id}",
            vehicle_track_id=f"VEH-{assessment.vehicle_track_id}",
            time_to_conflict=assessment.time_to_conflict_sec,
            video_timestamp=video_ts,
            evidence_json=json.dumps(evidence_payload),
            timestamp=now,
            processing_status=status_label,
            validation_status="pending_review",
            alert_latency_ms=alert_latency_ms,
        )
        db.add(incident)

        ped_bbox = assessment.evidence.get("pedestrian_bbox", [0, 0, 0, 0])
        veh_bbox = assessment.evidence.get("vehicle_bbox", [0, 0, 0, 0])

        db.add(
            Detection(
                incident_id=incident_id,
                object_class=assessment.pedestrian_class,
                track_id=f"PED-{assessment.pedestrian_track_id}",
                confidence=assessment.confidence,
                bounding_box=json.dumps(ped_bbox),
                timestamp=now,
            )
        )
        db.add(
            Detection(
                incident_id=incident_id,
                object_class=assessment.vehicle_class,
                track_id=f"VEH-{assessment.vehicle_track_id}",
                confidence=assessment.confidence,
                bounding_box=json.dumps(veh_bbox),
                timestamp=now,
            )
        )

        db.flush()
        alert_persisted_ts = datetime.now(timezone.utc)
        total_pipeline_ms = round(max(0.0, (alert_persisted_ts - cap_ts).total_seconds() * 1000.0), 2)

        db.add(
            AlertLatencyLog(
                incident_id=incident_id,
                video_id=video_id,
                owner_uid=owner_uid,
                camera_id=camera_id,
                frame_index=frame_index,
                frame_capture_ts=cap_ts,
                detection_done_ts=det_ts,
                tracking_done_ts=trk_ts,
                risk_done_ts=rsk_ts,
                alert_created_ts=alert_created_ts,
                alert_persisted_ts=alert_persisted_ts,
                inference_ms=round(float(inference_ms), 2),
                tracking_ms=round(float(tracking_ms), 2),
                risk_ms=round(float(risk_ms), 2),
                alert_generation_latency_ms=alert_latency_ms,
                total_pipeline_ms=total_pipeline_ms,
            )
        )

        db.commit()
        db.refresh(incident)
        return incident


alert_service = AlertService()
