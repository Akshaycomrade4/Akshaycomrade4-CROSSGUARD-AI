from datetime import datetime, timezone
from typing import Optional
from sqlalchemy import DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class Incident(Base):
    __tablename__ = "incidents"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, index=True)
    owner_uid: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    camera_id: Mapped[Optional[str]] = mapped_column(
        String(64),
        ForeignKey("cameras.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    video_id: Mapped[Optional[str]] = mapped_column(
        String(64),
        ForeignKey("video_jobs.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    incident_type: Mapped[str] = mapped_column(
        String(120),
        nullable=False,
        default="Pedestrian-Vehicle Proximity Risk",
    )
    risk_level: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    confidence: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    pedestrian_track_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    vehicle_track_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    time_to_conflict: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    video_timestamp: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    evidence_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    timestamp: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        index=True,
    )
    processing_status: Mapped[str] = mapped_column(
        String(48),
        nullable=False,
        default="Logged",
        index=True,
    )
    validation_status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="pending_review",
        index=True,
    )
    validation_notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    validated_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    validated_by: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    alert_latency_ms: Mapped[Optional[float]] = mapped_column(Float, nullable=True)

    camera = relationship("Camera", back_populates="incidents")
    detections = relationship(
        "Detection",
        back_populates="incident",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    latency_logs = relationship(
        "AlertLatencyLog",
        back_populates="incident",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class VideoJob(Base):
    __tablename__ = "video_jobs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, index=True)
    owner_uid: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    camera_id: Mapped[Optional[str]] = mapped_column(
        String(64),
        ForeignKey("cameras.id", ondelete="SET NULL"),
        nullable=True,
    )
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    stored_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    content_type: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    file_size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    file_hash: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="UPLOADED", index=True)
    fps: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    frame_count: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    width: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    height: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    duration_sec: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    processed_frames: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    summary_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class TrackedObject(Base):
    __tablename__ = "tracked_objects"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    video_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("video_jobs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    owner_uid: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    camera_id: Mapped[Optional[str]] = mapped_column(
        String(64),
        ForeignKey("cameras.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    track_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    object_class: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    avg_confidence: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    points_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_observations: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    tracking_duration_sec: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    direction: Mapped[str] = mapped_column(String(24), nullable=False, default="STATIONARY")
    avg_speed_px: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    max_speed_px: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    sudden_change_detected: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    trajectory_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )


class AlertLatencyLog(Base):
    __tablename__ = "alert_latency_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    incident_id: Mapped[Optional[str]] = mapped_column(
        String(64),
        ForeignKey("incidents.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    video_id: Mapped[Optional[str]] = mapped_column(
        String(64),
        ForeignKey("video_jobs.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    owner_uid: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    camera_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    frame_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    frame_capture_ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    detection_done_ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    tracking_done_ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    risk_done_ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    alert_created_ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    alert_persisted_ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    inference_ms: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    tracking_ms: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    risk_ms: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    alert_generation_latency_ms: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    total_pipeline_ms: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        index=True,
    )

    incident = relationship("Incident", back_populates="latency_logs")


class GroundTruthAnnotation(Base):
    __tablename__ = "ground_truth_annotations"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, index=True)
    owner_uid: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    video_id: Mapped[Optional[str]] = mapped_column(
        String(64),
        ForeignKey("video_jobs.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    camera_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    frame_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    timestamp_sec: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    frame_width: Mapped[int] = mapped_column(Integer, nullable=False, default=640)
    frame_height: Mapped[int] = mapped_column(Integer, nullable=False, default=480)
    annotations_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    collision_gt_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        index=True,
    )


class ModelEvaluation(Base):
    __tablename__ = "model_evaluations"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, index=True)
    owner_uid: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    video_id: Mapped[Optional[str]] = mapped_column(
        String(64),
        ForeignKey("video_jobs.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    model_name: Mapped[str] = mapped_column(String(128), nullable=False)
    config_label: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    imgsz: Mapped[int] = mapped_column(Integer, nullable=False, default=960)
    conf_threshold: Mapped[float] = mapped_column(Float, nullable=False, default=0.25)
    frames_evaluated: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    precision: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    recall: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    f1_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    map50: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    map50_95: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    per_class_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    confusion_matrix_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    tracking_metrics_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    collision_metrics_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    avg_inference_ms: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    processing_fps: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        index=True,
    )
