import json
import uuid
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.firebase_auth import AuthenticatedUser, get_current_user
from app.models.incident import GroundTruthAnnotation, ModelEvaluation, VideoJob
from app.schemas.evaluation import (
    EvaluationResultResponse,
    EvaluationRunRequest,
    GroundTruthAnnotationCreate,
    GroundTruthAnnotationResponse,
)
from app.services.evaluation_service import run_video_ground_truth_evaluation

router = APIRouter(prefix="/api/evaluation", tags=["Evaluation"])


def _serialize_annotation(row: GroundTruthAnnotation) -> GroundTruthAnnotationResponse:
    try:
        ann = json.loads(row.annotations_json or "[]")
    except json.JSONDecodeError:
        ann = []
    try:
        col_gt = json.loads(row.collision_gt_json or "[]")
    except json.JSONDecodeError:
        col_gt = []

    return GroundTruthAnnotationResponse(
        id=row.id,
        owner_uid=row.owner_uid,
        video_id=row.video_id,
        camera_id=row.camera_id,
        frame_index=row.frame_index,
        timestamp_sec=row.timestamp_sec,
        frame_width=row.frame_width,
        frame_height=row.frame_height,
        annotations=ann,
        collision_gt=col_gt,
        notes=row.notes,
        created_at=row.created_at,
    )


def _serialize_evaluation(row: ModelEvaluation) -> EvaluationResultResponse:
    def _load(raw: str, default):
        try:
            return json.loads(raw or "{}")
        except json.JSONDecodeError:
            return default

    return EvaluationResultResponse(
        id=row.id,
        owner_uid=row.owner_uid,
        video_id=row.video_id,
        model_name=row.model_name,
        config_label=row.config_label,
        imgsz=row.imgsz,
        conf_threshold=row.conf_threshold,
        frames_evaluated=row.frames_evaluated,
        precision=row.precision,
        recall=row.recall,
        f1_score=row.f1_score,
        map50=row.map50,
        map50_95=row.map50_95,
        per_class=_load(row.per_class_json, {}),
        confusion_matrix=_load(row.confusion_matrix_json, {}),
        tracking_metrics=_load(row.tracking_metrics_json, {}),
        collision_metrics=_load(row.collision_metrics_json, {}),
        avg_inference_ms=row.avg_inference_ms,
        processing_fps=row.processing_fps,
        notes=row.notes,
        created_at=row.created_at,
    )


@router.post("/annotations", response_model=GroundTruthAnnotationResponse, status_code=status.HTTP_201_CREATED)
def create_ground_truth_annotation(
    payload: GroundTruthAnnotationCreate,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    if payload.video_id:
        job = (
            db.query(VideoJob)
            .filter(VideoJob.id == payload.video_id, VideoJob.owner_uid == current_user.uid)
            .first()
        )
        if not job:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Video job '{payload.video_id}' not found.",
            )

    gt = GroundTruthAnnotation(
        id=f"GT-{uuid.uuid4().hex[:10].upper()}",
        owner_uid=current_user.uid,
        video_id=payload.video_id,
        camera_id=payload.camera_id,
        frame_index=payload.frame_index,
        timestamp_sec=payload.timestamp_sec,
        frame_width=payload.frame_width,
        frame_height=payload.frame_height,
        annotations_json=json.dumps([a.model_dump() for a in payload.annotations]),
        collision_gt_json=json.dumps([c.model_dump() for c in payload.collision_gt]),
        notes=payload.notes.strip(),
    )
    db.add(gt)
    db.commit()
    db.refresh(gt)
    return _serialize_annotation(gt)


@router.get("/annotations", response_model=List[GroundTruthAnnotationResponse])
def list_ground_truth_annotations(
    video_id: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    query = db.query(GroundTruthAnnotation).filter(
        GroundTruthAnnotation.owner_uid == current_user.uid
    )
    if video_id:
        query = query.filter(GroundTruthAnnotation.video_id == video_id)
    rows = query.order_by(GroundTruthAnnotation.frame_index.asc()).all()
    return [_serialize_annotation(r) for r in rows]


@router.delete("/annotations/{annotation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_ground_truth_annotation(
    annotation_id: str,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    row = (
        db.query(GroundTruthAnnotation)
        .filter(
            GroundTruthAnnotation.id == annotation_id,
            GroundTruthAnnotation.owner_uid == current_user.uid,
        )
        .first()
    )
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Annotation not found.")
    db.delete(row)
    db.commit()


@router.post("/run", response_model=EvaluationResultResponse, status_code=status.HTTP_201_CREATED)
def run_evaluation(
    payload: EvaluationRunRequest,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    query = db.query(GroundTruthAnnotation).filter(
        GroundTruthAnnotation.owner_uid == current_user.uid
    )
    if payload.video_id:
        query = query.filter(GroundTruthAnnotation.video_id == payload.video_id)
    gt_rows = query.order_by(GroundTruthAnnotation.frame_index.asc()).all()
    if not gt_rows:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ground-truth annotations required for accuracy evaluation.",
        )

    target_video_id = payload.video_id or gt_rows[0].video_id
    if not target_video_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A valid video_id linked to the ground-truth annotations is required.",
        )

    job = (
        db.query(VideoJob)
        .filter(VideoJob.id == target_video_id, VideoJob.owner_uid == current_user.uid)
        .first()
    )
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video job not found.")

    video_path = Path(settings.UPLOAD_DIR) / job.stored_filename
    if not video_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Uploaded video file not found on disk.",
        )

    gt_frames = []
    for row in gt_rows:
        if row.video_id != target_video_id:
            continue
        try:
            ann = json.loads(row.annotations_json or "[]")
        except json.JSONDecodeError:
            ann = []
        gt_frames.append(
            {
                "frame_index": row.frame_index,
                "timestamp_sec": row.timestamp_sec,
                "annotations": ann,
            }
        )

    if not gt_frames:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No ground-truth frames found for the specified video_id.",
        )

    res = run_video_ground_truth_evaluation(
        video_path=str(video_path),
        ground_truth_frames=gt_frames,
        model_path=payload.model_path or settings.YOLO_MODEL_PATH,
        imgsz=payload.imgsz,
        conf_threshold=payload.conf_threshold,
        iou_threshold=payload.iou_threshold,
    )
    det_m = res["detection_metrics"]
    trk_m = res["tracking_metrics"]

    model_name = Path(payload.model_path or settings.YOLO_MODEL_PATH).name
    eval_row = ModelEvaluation(
        id=f"EVAL-{uuid.uuid4().hex[:10].upper()}",
        owner_uid=current_user.uid,
        video_id=target_video_id,
        model_name=model_name,
        config_label=payload.config_label.strip(),
        imgsz=payload.imgsz,
        conf_threshold=payload.conf_threshold,
        frames_evaluated=det_m["frames_evaluated"],
        precision=det_m["precision"],
        recall=det_m["recall"],
        f1_score=det_m["f1_score"],
        map50=det_m["map50"],
        map50_95=det_m["map50_95"],
        per_class_json=json.dumps(det_m["per_class"]),
        confusion_matrix_json=json.dumps(det_m["confusion_matrix"]),
        tracking_metrics_json=json.dumps(trk_m),
        collision_metrics_json=json.dumps({}),
        avg_inference_ms=res["avg_inference_ms"],
        processing_fps=res["processing_fps"],
        notes=payload.notes.strip(),
    )
    db.add(eval_row)
    db.commit()
    db.refresh(eval_row)
    return _serialize_evaluation(eval_row)


@router.get("/results", response_model=List[EvaluationResultResponse])
def list_evaluation_results(
    video_id: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    query = db.query(ModelEvaluation).filter(ModelEvaluation.owner_uid == current_user.uid)
    if video_id:
        query = query.filter(ModelEvaluation.video_id == video_id)
    rows = query.order_by(ModelEvaluation.created_at.desc()).all()
    return [_serialize_evaluation(r) for r in rows]
