import hashlib
import json
import logging
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import cv2
from fastapi import HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.ai.annotator import create_browser_video_writer, render_annotated_frame
from app.ai.calibration import CameraCalibrator
from app.ai.collision_predictor import CollisionPredictor
from app.ai.detector import ALL_SUPPORTED_CANONICAL_CLASSES, ModelUnavailableError
from app.config import settings
from app.database import SessionLocal
from app.models.camera import Camera
from app.models.incident import AlertLatencyLog, Incident, TrackedObject, VideoJob
from app.services.alert_service import alert_service
from app.services.detection_service import detection_service
from app.services.risk_service import RiskService
from app.services.tracking_service import TrackingService
from app.services.trajectory_service import TrajectoryService

logger = logging.getLogger("crossguard.video")
if not logger.handlers:
    handler = logging.StreamHandler()
    handler.setFormatter(
        logging.Formatter("%(asctime)s [%(levelname)s] %(name)s - %(message)s")
    )
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)


def _has_valid_video_signature(file_path: Path) -> bool:
    try:
        with file_path.open("rb") as fh:
            header = fh.read(16)
    except OSError:
        return False

    if len(header) < 12:
        return False

    if header[4:8] == b"ftyp":
        return True
    if header[0:4] == b"RIFF" and header[8:12] == b"AVI ":
        return True
    return False


def extract_video_metadata(file_path: Path) -> Dict[str, Any]:
    """Validate that OpenCV can open and read at least one frame and extract metadata."""
    if not _has_valid_video_signature(file_path):
        raise ValueError("File signature does not match a valid MP4, MOV, or AVI video container.")

    cap = cv2.VideoCapture(str(file_path))
    if not cap.isOpened():
        cap.release()
        raise ValueError("Unable to open uploaded file as a video stream.")

    try:
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
        frame_count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
        ok, _ = cap.read()
        if not ok or width <= 0 or height <= 0:
            raise ValueError("Video stream contains no readable frames or is corrupted.")

        duration_sec = round(frame_count / fps, 2) if fps > 0 and frame_count > 0 else None
        return {
            "fps": round(fps, 2) if fps > 0 else 25.0,
            "frame_count": frame_count,
            "width": width,
            "height": height,
            "duration_sec": duration_sec,
        }
    finally:
        cap.release()


async def save_and_validate_upload(
    upload_file: UploadFile,
    db: Session,
    owner_uid: str,
    camera_id: Optional[str] = None,
) -> VideoJob:
    """Securely validate extension, size, and video readability, then persist VideoJob."""
    original_name = Path(upload_file.filename or "upload.mp4").name
    ext = Path(original_name).suffix.lower()

    if ext not in settings.allowed_extensions_set:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Unsupported file extension '{ext}'. "
                f"Allowed formats: {', '.join(sorted(settings.allowed_extensions_set))}."
            ),
        )

    settings.ensure_directories()
    video_id = f"VID-{uuid.uuid4().hex[:12].upper()}"
    safe_stored_name = f"{video_id}_{uuid.uuid4().hex[:8]}{ext}"
    dest_path = (Path(settings.UPLOAD_DIR) / safe_stored_name).resolve()

    upload_root = Path(settings.UPLOAD_DIR).resolve()
    if upload_root not in dest_path.parents:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid upload path.",
        )

    total_bytes = 0
    sha256_hasher = hashlib.sha256()
    chunk_size = 1024 * 1024  # 1 MB streaming chunks (does not load video into RAM)
    try:
        with dest_path.open("wb") as buffer:
            while True:
                chunk = await upload_file.read(chunk_size)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > settings.max_upload_bytes:
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail=f"Uploaded video exceeds {settings.MAX_UPLOAD_SIZE_MB} MB limit.",
                    )
                sha256_hasher.update(chunk)
                buffer.write(chunk)

        if total_bytes == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Uploaded file is empty.",
            )

        file_hash = sha256_hasher.hexdigest()
        meta = extract_video_metadata(dest_path)
    except HTTPException:
        dest_path.unlink(missing_ok=True)
        raise
    except ValueError as exc:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid or corrupted video file: {exc}",
        ) from exc
    except Exception as exc:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to store uploaded video: {exc}",
        ) from exc
    finally:
        await upload_file.close()

    job = VideoJob(
        id=video_id,
        owner_uid=owner_uid,
        camera_id=camera_id,
        original_filename=original_name,
        stored_filename=safe_stored_name,
        content_type=upload_file.content_type or "video/mp4",
        file_size_bytes=total_bytes,
        file_hash=file_hash,
        status="UPLOADED",
        fps=meta["fps"],
        frame_count=meta["frame_count"],
        width=meta["width"],
        height=meta["height"],
        duration_sec=meta["duration_sec"],
        processed_frames=0,
        summary_json=json.dumps({"calibrated": False}),
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    logger.info(
        "Video uploaded job_id=%s filename=%s size_bytes=%s frames=%s dims=%sx%s",
        job.id,
        job.original_filename,
        total_bytes,
        meta["frame_count"],
        meta["width"],
        meta["height"],
    )
    return job


def _load_camera_config(db: Session, camera_id: Optional[str], owner_uid: str) -> Dict[str, Any]:
    if not camera_id:
        return {"zones": [], "calibration": {}}
    cam = (
        db.query(Camera)
        .filter(Camera.id == camera_id, Camera.owner_uid == owner_uid)
        .first()
    )
    if not cam:
        return {"zones": [], "calibration": {}}
    try:
        zones = json.loads(cam.zones_json or "[]")
        if not isinstance(zones, list):
            zones = []
    except json.JSONDecodeError:
        zones = []
    try:
        calibration = json.loads(getattr(cam, "calibration_json", "{}") or "{}")
        if not isinstance(calibration, dict):
            calibration = {}
    except json.JSONDecodeError:
        calibration = {}
    return {"zones": zones, "calibration": calibration}


def process_video_background(
    video_id: str,
    owner_uid: str,
    camera_id: Optional[str] = None,
    confidence_threshold: Optional[float] = None,
) -> None:
    """
    Background worker running YOLO11 + ByteTrack + unique vehicle/line counting +
    zone-aware trajectory collision-risk classification over an uploaded video file.
    """
    db = SessionLocal()
    tracking_service = TrackingService()
    trajectory_service = TrajectoryService()
    job_start = time.perf_counter()

    try:
        job = (
            db.query(VideoJob)
            .filter(VideoJob.id == video_id, VideoJob.owner_uid == owner_uid)
            .first()
        )
        if not job:
            logger.warning("Background job aborted: job_id=%s not found for owner", video_id)
            return

        # Ensure explicit reprocessing of an existing video job never duplicates SQLite incidents/tracks/logs
        old_incidents = db.query(Incident).filter(Incident.video_id == job.id).all()
        if old_incidents:
            for old_inc in old_incidents:
                db.delete(old_inc)
        db.query(TrackedObject).filter(TrackedObject.video_id == job.id).delete()
        db.query(AlertLatencyLog).filter(AlertLatencyLog.video_id == job.id).delete()

        job.status = "PROCESSING"
        job.processed_frames = 0
        job.error_message = None
        db.commit()

        video_path = Path(settings.UPLOAD_DIR) / job.stored_filename
        if not video_path.is_file():
            reason = "Uploaded video file is missing from server storage."
            job.status = "FAILED"
            job.error_message = reason
            db.commit()
            logger.error("job_id=%s filename=%s failure_reason=%s", job.id, job.original_filename, reason)
            return

        target_camera = camera_id or job.camera_id
        cam_cfg = _load_camera_config(db, target_camera, owner_uid)
        camera_zones = cam_cfg["zones"]
        camera_calibration = cam_cfg["calibration"]

        detector = detection_service.create_session_detector(
            confidence_threshold=confidence_threshold
        )
        detector.load_model()
        if hasattr(detector, "reset_tracker_state"):
            detector.reset_tracker_state()

        cap = cv2.VideoCapture(str(video_path))
        if not cap.isOpened():
            reason = "OpenCV failed to open uploaded video for processing."
            job.status = "FAILED"
            job.error_message = reason
            db.commit()
            logger.error("job_id=%s filename=%s failure_reason=%s", job.id, job.original_filename, reason)
            return

        fps = float(cap.get(cv2.CAP_PROP_FPS) or job.fps or 25.0)
        if fps <= 0:
            fps = 25.0
        frame_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or job.width or 640)
        frame_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or job.height or 480)
        total_video_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or job.frame_count or 0)

        calibrator = CameraCalibrator(
            calibration_data=camera_calibration,
            frame_width=frame_w,
            frame_height=frame_h,
        )
        store = tracking_service.create_store(
            zones=camera_zones,
            frame_width=frame_w,
            frame_height=frame_h,
        )
        predictor = CollisionPredictor(
            zones=camera_zones,
            frame_width=frame_w,
            frame_height=frame_h,
            calibrator=calibrator,
        )
        risk_service = RiskService(
            predictor=predictor,
            persistence_required=settings.RISK_PERSISTENCE_EVALS,
        )

        frame_step = max(1, settings.PROCESS_EVERY_N_FRAMES)
        frame_idx = 0
        analyzed_frames = 0
        skipped_frames = 0
        total_inference_ms = 0.0
        total_tracking_ms = 0.0
        total_risk_ms = 0.0
        incidents_created = 0
        risk_counts = {"HIGH": 0, "MEDIUM": 0, "LOW": 0}
        frame_timeline: List[Dict[str, Any]] = []
        max_timeline_frames = 3000

        out_dir = Path(settings.PROCESSED_DIR) / job.id
        out_dir.mkdir(parents=True, exist_ok=True)
        annotated_video_path = out_dir / "annotated.mp4"
        video_writer = None
        annotated_codec = "none"
        if getattr(settings, "GENERATE_ANNOTATED_VIDEO", True):
            video_writer, annotated_codec = create_browser_video_writer(
                output_path=annotated_video_path,
                fps=fps,
                width=frame_w,
                height=frame_h,
            )

        last_detections: List[Any] = []
        last_track_risk_map: Dict[int, str] = {}
        last_risk_banner: Optional[str] = None
        peak_rss_mb: Optional[float] = None
        try:
            import psutil

            proc = psutil.Process()
            peak_rss_mb = round(proc.memory_info().rss / (1024 * 1024), 2)
        except Exception:
            proc = None

        logger.info(
            "Starting video job_id=%s filename=%s total_frames=%s stride=%s imgsz=%s zones=%s writer=%s",
            job.id,
            job.original_filename,
            total_video_frames,
            frame_step,
            getattr(detector, "imgsz", settings.YOLO_IMGSZ),
            len(camera_zones),
            annotated_codec,
        )

        try:
            while True:
                frame_capture_ts = datetime.now(timezone.utc)
                ok, frame = cap.read()
                if not ok:
                    break

                video_time_sec = round(frame_idx / fps, 3)

                if frame_idx % frame_step == 0:
                    t_inf_start = time.perf_counter()
                    raw_res = detector.track_frame(
                        frame,
                        conf_threshold=confidence_threshold,
                    )
                    if isinstance(raw_res, tuple) and len(raw_res) == 2:
                        detections, det_ms = raw_res
                    else:
                        detections = raw_res
                        det_ms = round((time.perf_counter() - t_inf_start) * 1000.0, 2)
                    detection_done_ts = datetime.now(timezone.utc)

                    total_inference_ms += det_ms
                    analyzed_frames += 1

                    t_trk_start = time.perf_counter()
                    tracking_service.update_tracks(
                        store=store,
                        detections=detections,
                        frame_index=frame_idx,
                        timestamp_sec=video_time_sec,
                    )
                    active_tracks = tracking_service.get_active_tracks(
                        store=store,
                        current_frame=frame_idx,
                    )
                    trk_ms = (time.perf_counter() - t_trk_start) * 1000.0
                    total_tracking_ms += trk_ms
                    tracking_done_ts = datetime.now(timezone.utc)

                    t_rsk_start = time.perf_counter()
                    assessments = risk_service.evaluate_frame_risks(
                        active_tracks=active_tracks,
                        video_time_sec=video_time_sec,
                    )
                    risk_ms = (time.perf_counter() - t_rsk_start) * 1000.0
                    total_risk_ms += risk_ms
                    risk_done_ts = datetime.now(timezone.utc)

                    track_risk_map: Dict[int, str] = {}
                    highest_frame_risk: Optional[str] = None
                    for item in assessments:
                        alert_service.record_risk_assessment(
                            db=db,
                            owner_uid=owner_uid,
                            assessment=item,
                            camera_id=target_camera,
                            video_id=job.id,
                            video_time_sec=video_time_sec,
                            evidence_frame=frame,
                            frame_index=frame_idx,
                            frame_capture_ts=frame_capture_ts,
                            detection_done_ts=detection_done_ts,
                            tracking_done_ts=tracking_done_ts,
                            risk_done_ts=risk_done_ts,
                            inference_ms=det_ms,
                            tracking_ms=trk_ms,
                            risk_ms=risk_ms,
                        )
                        incidents_created += 1
                        risk_counts[item.risk_level] = risk_counts.get(item.risk_level, 0) + 1
                        if item.risk_level == "HIGH":
                            highest_frame_risk = "HIGH"
                        elif item.risk_level == "MEDIUM" and highest_frame_risk != "HIGH":
                            highest_frame_risk = "MEDIUM"
                        elif highest_frame_risk is None:
                            highest_frame_risk = item.risk_level
                        for tid in (item.pedestrian_track_id, item.vehicle_track_id):
                            prev_r = track_risk_map.get(tid)
                            if prev_r != "HIGH":
                                track_risk_map[tid] = item.risk_level

                    last_detections = detections
                    last_track_risk_map = track_risk_map
                    last_risk_banner = highest_frame_risk

                    # Save compact detection annotations for video overlay playback
                    if len(frame_timeline) < max_timeline_frames:
                        frame_timeline.append(
                            {
                                "frame": frame_idx,
                                "t": video_time_sec,
                                "visible_count": len(detections),
                                "detections": [
                                    {
                                        "cls": d.object_class,
                                        "tid": d.track_id,
                                        "conf": round(d.confidence, 2),
                                        "bbox": d.bounding_box,
                                        "dir": (
                                            store.tracks[d.track_id].movement_direction()
                                            if d.track_id is not None and d.track_id in store.tracks
                                            else "STATIONARY"
                                        ),
                                        "risk": track_risk_map.get(d.track_id) if d.track_id is not None else None,
                                    }
                                    for d in detections
                                ],
                            }
                        )

                    if proc is not None and analyzed_frames % 25 == 0:
                        rss_mb = round(proc.memory_info().rss / (1024 * 1024), 2)
                        if peak_rss_mb is None or rss_mb > peak_rss_mb:
                            peak_rss_mb = rss_mb

                    # Periodically commit progress so status polling reflects live advancement
                    if analyzed_frames % 25 == 0:
                        job.processed_frames = analyzed_frames
                        db.commit()
                else:
                    skipped_frames += 1

                if video_writer is not None:
                    annotated_img = render_annotated_frame(
                        frame=frame,
                        detections=last_detections,
                        store=store,
                        track_risk_map=last_track_risk_map,
                        video_time_sec=video_time_sec,
                        camera_zones=camera_zones,
                        active_risk_banner=last_risk_banner,
                    )
                    video_writer.write(annotated_img)

                frame_idx += 1
        finally:
            cap.release()
            if video_writer is not None:
                video_writer.release()

        duration_sec = round(time.perf_counter() - job_start, 2)
        processing_fps = round(analyzed_frames / max(0.01, duration_sec), 2) if analyzed_frames else 0.0
        unique_by_class = store.get_unique_counts_by_class()
        unique_total = len(store.tracks)
        line_summary = store.get_line_crossing_summary()
        frame_by_class = store.frame_detections_by_class
        avg_confidence_by_class = store.get_avg_confidence_by_class()
        confidence_distribution = store.get_confidence_distribution()

        # Persist unique tracked objects & trajectories to SQLite
        track_durations: List[float] = []
        for tr in store.tracks.values():
            vx, vy, _ = tr.estimate_image_velocity()
            dur = tr.tracking_duration_sec
            track_durations.append(dur)
            db.add(
                TrackedObject(
                    video_id=job.id,
                    owner_uid=owner_uid,
                    camera_id=target_camera,
                    track_id=tr.track_id,
                    object_class=tr.stable_class,
                    avg_confidence=tr.avg_confidence,
                    points_count=len(tr.points),
                    total_observations=tr.total_observations,
                    tracking_duration_sec=dur,
                    direction=tr.movement_direction(),
                    avg_speed_px=tr.avg_speed_px,
                    max_speed_px=round(tr.max_speed_px, 2),
                    sudden_change_detected=1 if tr.sudden_change_detected else 0,
                    trajectory_json=json.dumps(
                        [
                            {
                                "x": p.x,
                                "y": p.y,
                                "t": round(p.timestamp_sec, 2),
                                "conf": round(p.confidence, 3),
                            }
                            for p in list(tr.points)[-20:]
                        ]
                    ),
                )
            )
        avg_track_duration_sec = (
            round(sum(track_durations) / len(track_durations), 2) if track_durations else 0.0
        )

        pedestrian_frame_dets = frame_by_class.get("person", 0)
        two_wheeler_frame_dets = frame_by_class.get("bicycle", 0) + frame_by_class.get("motorcycle", 0)
        four_wheeler_frame_dets = (
            frame_by_class.get("car", 0)
            + frame_by_class.get("bus", 0)
            + frame_by_class.get("truck", 0)
            + frame_by_class.get("auto_rickshaw", 0)
            + frame_by_class.get("e_rickshaw", 0)
            + frame_by_class.get("unknown_vehicle", 0)
        )
        vehicle_frame_dets = two_wheeler_frame_dets + four_wheeler_frame_dets

        avg_inference_ms = round(total_inference_ms / analyzed_frames, 2) if analyzed_frames else 0.0
        avg_tracking_ms = round(total_tracking_ms / analyzed_frames, 2) if analyzed_frames else 0.0
        avg_risk_ms = round(total_risk_ms / analyzed_frames, 2) if analyzed_frames else 0.0

        model_name = Path(getattr(detector, "model_path", settings.YOLO_MODEL_PATH)).name
        custom_rickshaw_supported = bool(getattr(detector, "custom_rickshaw_supported", False))
        supported_classes = list(
            getattr(detector, "supported_classes", ["person", "bicycle", "car", "motorcycle", "bus", "truck"])
        )

        annotated_video_url = (
            f"/api/videos/{job.id}/processed"
            if annotated_video_path.is_file() and annotated_video_path.stat().st_size > 0
            else None
        )

        # Save full frame_timeline JSON to backend/processed/<video_id>/timeline.json
        # so long videos never bloat SQLite summary_json while keeping full frame overlays
        timeline_url = None
        if frame_timeline:
            (out_dir / "timeline.json").write_text(
                json.dumps(
                    {
                        "video_id": job.id,
                        "width": frame_w,
                        "height": frame_h,
                        "fps": fps,
                        "frames": frame_timeline,
                    }
                ),
                encoding="utf-8",
            )
            timeline_url = f"/api/videos/{job.id}/timeline"

        summary = {
            "calibrated": calibrator.is_calibrated,
            "calibration_method": calibrator.method if calibrator.is_calibrated else "none",
            "measurement_note": (
                f"Calibrated ground-plane measurements active ({calibrator.method})."
                if calibrator.is_calibrated
                else "Trajectories and proximity metrics are uncalibrated image-pixel measurements; "
                "not real-world speed or validated collision predictions."
            ),
            "model_used": model_name,
            "imgsz": getattr(detector, "imgsz", settings.YOLO_IMGSZ),
            "confidence_config": {
                "base_threshold": confidence_threshold
                if confidence_threshold is not None
                else settings.YOLO_CONFIDENCE_THRESHOLD,
                "iou_threshold": getattr(detector, "iou_threshold", settings.YOLO_IOU_THRESHOLD),
                "class_thresholds": getattr(detector, "class_thresholds", settings.class_confidence_map),
            },
            "supported_classes": supported_classes,
            "custom_rickshaw_supported": custom_rickshaw_supported,
            "video_duration_sec": job.duration_sec,
            "processing_duration_sec": duration_sec,
            "processing_fps": processing_fps,
            "peak_memory_mb": peak_rss_mb,
            "avg_inference_ms": avg_inference_ms,
            "avg_tracking_ms": avg_tracking_ms,
            "avg_risk_ms": avg_risk_ms,
            "frames_read": frame_idx,
            "frames_analyzed": analyzed_frames,
            "frames_skipped": skipped_frames,
            "frame_stride": frame_step,
            # Metric 1: Frame-level detections & confidence stats
            "total_detections": store.frame_detections_total,
            "pedestrian_detections": pedestrian_frame_dets,
            "two_wheeler_detections": two_wheeler_frame_dets,
            "four_wheeler_detections": four_wheeler_frame_dets,
            "vehicle_detections": vehicle_frame_dets,
            "class_counts": {cls: frame_by_class.get(cls, 0) for cls in ALL_SUPPORTED_CANONICAL_CLASSES},
            "frame_detections": {
                "total": store.frame_detections_total,
                "by_class": {cls: frame_by_class.get(cls, 0) for cls in ALL_SUPPORTED_CANONICAL_CLASSES},
            },
            "avg_confidence_by_class": avg_confidence_by_class,
            "confidence_distribution": confidence_distribution,
            # Metric 2: Unique tracked objects (deduplicated by persistent ByteTrack ID + occlusion stitching)
            "unique_track_ids": unique_total,
            "id_reassociations": store.id_reassociations,
            "avg_tracking_duration_sec": avg_track_duration_sec,
            "unique_tracked_objects": {
                "total": unique_total,
                "by_class": unique_by_class,
            },
            # Metric 3: Virtual counting-line crossings & directions
            "counting_line_crossings": line_summary,
            # Risk & trajectory outputs
            "incidents_created": incidents_created,
            "risk_counts": risk_counts,
            "sample_trajectories": trajectory_service.summarize_trajectories(store),
            "annotated_video_url": annotated_video_url,
            "annotated_video_codec": annotated_codec,
            "timeline_url": timeline_url,
            "timeline_frame_count": len(frame_timeline),
            "frame_timeline": frame_timeline if len(frame_timeline) <= 300 else [],
        }

        job.processed_frames = analyzed_frames
        job.summary_json = json.dumps(summary)
        job.status = "COMPLETED"
        job.completed_at = datetime.now(timezone.utc)
        db.commit()

        logger.info(
            "Completed job_id=%s filename=%s total_frames=%s frames_processed=%s "
            "detections=%s unique_tracks=%s line_crossings=%s incidents=%s "
            "avg_yolo_ms=%.2f avg_track_ms=%.2f duration_sec=%.2f",
            job.id,
            job.original_filename,
            frame_idx,
            analyzed_frames,
            store.frame_detections_total,
            unique_total,
            line_summary["total"],
            incidents_created,
            avg_inference_ms,
            avg_tracking_ms,
            duration_sec,
        )

    except ModelUnavailableError as exc:
        reason = str(exc)
        job = db.query(VideoJob).filter(VideoJob.id == video_id).first()
        if job:
            job.status = "FAILED"
            job.error_message = reason
            db.commit()
        logger.error("Failed job_id=%s failure_reason=%s", video_id, reason)
    except Exception as exc:
        reason = f"Video processing error: {exc}"
        job = db.query(VideoJob).filter(VideoJob.id == video_id).first()
        if job:
            job.status = "FAILED"
            job.error_message = reason
            db.commit()
        logger.exception("Failed job_id=%s failure_reason=%s", video_id, reason)
    finally:
        db.close()
