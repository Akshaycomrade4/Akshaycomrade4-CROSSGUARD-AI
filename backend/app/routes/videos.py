import json
import logging
from pathlib import Path
from typing import List, Optional

logger = logging.getLogger("crossguard.video")

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.firebase_auth import AuthenticatedUser, get_current_user
from app.models.camera import Camera
from app.models.incident import VideoJob
from app.schemas.incident import (
    VideoProcessRequest,
    VideoStatusResponse,
    VideoUploadResponse,
)
from app.services.video_service import process_video_background, save_and_validate_upload

router = APIRouter(prefix="/api/videos", tags=["Videos"])


def _serialize_video_status(job: VideoJob) -> VideoStatusResponse:
    try:
        summary = json.loads(job.summary_json or "{}")
    except json.JSONDecodeError:
        summary = {}

    return VideoStatusResponse(
        video_id=job.id,
        camera_id=job.camera_id,
        original_filename=job.original_filename,
        file_size_bytes=job.file_size_bytes,
        status=job.status,
        fps=job.fps,
        frame_count=job.frame_count,
        width=job.width,
        height=job.height,
        duration_sec=job.duration_sec,
        processed_frames=job.processed_frames,
        summary=summary,
        error_message=job.error_message,
        created_at=job.created_at,
        completed_at=job.completed_at,
    )


@router.get("", response_model=List[VideoStatusResponse])
def list_video_jobs(
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    jobs = (
        db.query(VideoJob)
        .filter(VideoJob.owner_uid == current_user.uid)
        .order_by(VideoJob.created_at.desc())
        .limit(20)
        .all()
    )
    return [_serialize_video_status(job) for job in jobs]


@router.post("/upload", response_model=VideoUploadResponse, status_code=status.HTTP_201_CREATED)
async def upload_video(
    file: UploadFile = File(...),
    camera_id: Optional[str] = Form(default=None),
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    validated_camera_id: Optional[str] = None
    if camera_id and camera_id.strip():
        cam = (
            db.query(Camera)
            .filter(Camera.id == camera_id.strip(), Camera.owner_uid == current_user.uid)
            .first()
        )
        if not cam:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Camera '{camera_id}' was not found for this user.",
            )
        validated_camera_id = cam.id

    job = await save_and_validate_upload(
        upload_file=file,
        db=db,
        owner_uid=current_user.uid,
        camera_id=validated_camera_id,
    )

    return VideoUploadResponse(
        video_id=job.id,
        original_filename=job.original_filename,
        file_size_bytes=job.file_size_bytes,
        status=job.status,
        fps=job.fps,
        frame_count=job.frame_count,
        width=job.width,
        height=job.height,
        duration_sec=job.duration_sec,
        message="Video uploaded and validated. Call POST /api/videos/{video_id}/process to run AI analysis.",
    )


@router.get("/{video_id}/status", response_model=VideoStatusResponse)
def get_video_status(
    video_id: str,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    job = (
        db.query(VideoJob)
        .filter(VideoJob.id == video_id, VideoJob.owner_uid == current_user.uid)
        .first()
    )
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video job not found.")
    return _serialize_video_status(job)


@router.post(
    "/{video_id}/process",
    response_model=VideoStatusResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def start_video_processing(
    video_id: str,
    background_tasks: BackgroundTasks,
    payload: Optional[VideoProcessRequest] = None,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    job = (
        db.query(VideoJob)
        .filter(VideoJob.id == video_id, VideoJob.owner_uid == current_user.uid)
        .first()
    )
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video job not found.")

    force_reprocess = bool(payload and payload.force_reprocess)
    if job.status == "PROCESSING" and not force_reprocess:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Video is already being processed. Pass force_reprocess=true to retry an interrupted job.",
        )

    if job.status == "COMPLETED" and not force_reprocess:
        logger.info("Skipping duplicate reprocess request for completed job_id=%s", job.id)
        return _serialize_video_status(job)

    target_camera = payload.camera_id if payload and payload.camera_id else job.camera_id
    if target_camera:
        cam = (
            db.query(Camera)
            .filter(Camera.id == target_camera, Camera.owner_uid == current_user.uid)
            .first()
        )
        if not cam:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Camera '{target_camera}' not found.",
            )
        job.camera_id = cam.id

    job.status = "QUEUED"
    job.error_message = None
    db.commit()
    db.refresh(job)

    conf_threshold = payload.confidence_threshold if payload else None
    background_tasks.add_task(
        process_video_background,
        video_id=job.id,
        owner_uid=current_user.uid,
        camera_id=job.camera_id,
        confidence_threshold=conf_threshold,
    )

    return _serialize_video_status(job)


@router.get("/{video_id}/timeline")
def get_video_timeline(
    video_id: str,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    job = (
        db.query(VideoJob)
        .filter(VideoJob.id == video_id, VideoJob.owner_uid == current_user.uid)
        .first()
    )
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video job not found.")

    timeline_path = (Path(settings.PROCESSED_DIR) / video_id / "timeline.json").resolve()
    if timeline_path.is_file():
        return json.loads(timeline_path.read_text(encoding="utf-8"))

    try:
        summary = json.loads(job.summary_json or "{}")
    except json.JSONDecodeError:
        summary = {}
    return {
        "video_id": job.id,
        "width": job.width,
        "height": job.height,
        "fps": job.fps,
        "frames": summary.get("frame_timeline", []),
    }


@router.get("/{video_id}/evidence/{filename}")
def get_evidence_image(
    video_id: str,
    filename: str,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    job = (
        db.query(VideoJob)
        .filter(VideoJob.id == video_id, VideoJob.owner_uid == current_user.uid)
        .first()
    )
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video job not found.")

    safe_name = Path(filename).name
    target = (Path(settings.PROCESSED_DIR) / video_id / safe_name).resolve()
    processed_root = (Path(settings.PROCESSED_DIR) / video_id).resolve()
    if processed_root not in target.parents or not target.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Evidence frame not found.")

    return FileResponse(str(target), media_type="image/jpeg")


def _stream_file_range(file_path: Path, start: int, end: int, chunk_size: int = 262144):
    with file_path.open("rb") as fh:
        fh.seek(start)
        remaining = end - start + 1
        while remaining > 0:
            chunk = fh.read(min(chunk_size, remaining))
            if not chunk:
                break
            remaining -= len(chunk)
            yield chunk


@router.get("/{video_id}/processed")
def get_processed_video(
    video_id: str,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    job = (
        db.query(VideoJob)
        .filter(VideoJob.id == video_id, VideoJob.owner_uid == current_user.uid)
        .first()
    )
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video job not found.")

    target = (Path(settings.PROCESSED_DIR) / video_id / "annotated.mp4").resolve()
    processed_root = (Path(settings.PROCESSED_DIR) / video_id).resolve()
    if processed_root not in target.parents or not target.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Processed annotated video is not available for this job.",
        )

    file_size = target.stat().st_size
    range_header = request.headers.get("range")
    if range_header and range_header.startswith("bytes="):
        parts = range_header.replace("bytes=", "").split("-", 1)
        start = int(parts[0]) if parts[0] else 0
        end = int(parts[1]) if len(parts) > 1 and parts[1] else file_size - 1
        start = max(0, start)
        end = min(file_size - 1, end)
        if start > end:
            raise HTTPException(status_code=status.HTTP_416_RANGE_NOT_SATISFIABLE)
        headers = {
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Accept-Ranges": "bytes",
            "Content-Length": str(end - start + 1),
        }
        return StreamingResponse(
            _stream_file_range(target, start, end),
            status_code=status.HTTP_206_PARTIAL_CONTENT,
            media_type="video/mp4",
            headers=headers,
        )

    return FileResponse(
        str(target),
        media_type="video/mp4",
        filename=f"{video_id}_annotated.mp4",
        headers={"Accept-Ranges": "bytes"},
    )


@router.get("/{video_id}/detection-stats")
def get_video_detection_stats(
    video_id: str,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    job = (
        db.query(VideoJob)
        .filter(VideoJob.id == video_id, VideoJob.owner_uid == current_user.uid)
        .first()
    )
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video job not found.")

    try:
        summary = json.loads(job.summary_json or "{}")
    except json.JSONDecodeError:
        summary = {}

    return {
        "video_id": job.id,
        "status": job.status,
        "model_used": summary.get("model_used"),
        "imgsz": summary.get("imgsz"),
        "frames_read": summary.get("frames_read", 0),
        "frames_analyzed": summary.get("frames_analyzed", 0),
        "frames_skipped": summary.get("frames_skipped", 0),
        "processing_duration_sec": summary.get("processing_duration_sec", 0.0),
        "processing_fps": summary.get("processing_fps", 0.0),
        "avg_inference_ms": summary.get("avg_inference_ms", 0.0),
        "total_frame_detections": summary.get("total_detections", 0),
        "unique_tracked_objects": summary.get("unique_tracked_objects", {"total": 0, "by_class": {}}),
        "frame_detections": summary.get("frame_detections", {"total": 0, "by_class": {}}),
        "avg_confidence_by_class": summary.get("avg_confidence_by_class", {}),
        "confidence_distribution": summary.get("confidence_distribution", {}),
        "counting_line_crossings": summary.get("counting_line_crossings", {"total": 0}),
        "annotated_video_available": bool(
            (Path(settings.PROCESSED_DIR) / video_id / "annotated.mp4").is_file()
        ),
    }
