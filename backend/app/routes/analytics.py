import json
import math
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional, Tuple

import statistics
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.ai.detector import ALL_SUPPORTED_CANONICAL_CLASSES
from app.database import get_db
from app.firebase_auth import AuthenticatedUser, get_current_user
from app.models.camera import Camera
from app.models.detection import Detection
from app.models.incident import (
    AlertLatencyLog,
    GroundTruthAnnotation,
    Incident,
    ModelEvaluation,
    TrackedObject,
    VideoJob,
)
from app.schemas.analytics import (
    AlertLatencyResponse,
    AlertLatencyTrendPoint,
    AnalyticsOverviewResponse,
    CameraHotspotStat,
    DailyTrendPoint,
    DailyTrendsResponse,
    DetectionAccuracyResponse,
    DetectionStatsResponse,
    FalseAlarmRateResponse,
    HotspotsResponse,
    HotspotZone,
    HourlyTrendPoint,
    HourlyTrendsResponse,
    ModelComparisonItem,
    ModelComparisonResponse,
    RiskDistributionResponse,
    TrackingPerformanceResponse,
)

router = APIRouter(prefix="/api/analytics", tags=["Analytics"])


def _to_utc_aware(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _resolve_date_window(
    range_key: str,
    start_date: Optional[str],
    end_date: Optional[str],
) -> Tuple[Optional[datetime], Optional[datetime], str]:
    key = (range_key or "all").lower().strip()
    now_utc = datetime.now(timezone.utc)

    if key == "today":
        start = datetime(now_utc.year, now_utc.month, now_utc.day, tzinfo=timezone.utc)
        return start, now_utc, "today"
    if key in {"7d", "7days"}:
        return now_utc - timedelta(days=7), now_utc, "7d"
    if key in {"30d", "30days"}:
        return now_utc - timedelta(days=30), now_utc, "30d"
    if key == "custom":
        start_dt: Optional[datetime] = None
        end_dt: Optional[datetime] = None
        try:
            if start_date:
                parsed = datetime.strptime(start_date[:10], "%Y-%m-%d")
                start_dt = parsed.replace(tzinfo=timezone.utc)
            if end_date:
                parsed = datetime.strptime(end_date[:10], "%Y-%m-%d")
                end_dt = parsed.replace(hour=23, minute=59, second=59, microsecond=999999, tzinfo=timezone.utc)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Dates must use YYYY-MM-DD format.",
            ) from exc
        return start_dt, end_dt, "custom"

    return None, None, "all"


def _within_window(dt: Optional[datetime], start_dt: Optional[datetime], end_dt: Optional[datetime]) -> bool:
    aware = _to_utc_aware(dt)
    if aware is None:
        return start_dt is None and end_dt is None
    if start_dt and aware < start_dt:
        return False
    if end_dt and aware > end_dt:
        return False
    return True


def _deduplicate_completed_jobs(jobs: List[VideoJob]) -> List[VideoJob]:
    """
    Keep only the latest COMPLETED VideoJob per (file_hash or job_id, camera_id) so
    re-uploading/reprocessing identical footage never inflates historical metrics.
    """
    ordered = sorted(
        jobs,
        key=lambda j: _to_utc_aware(j.completed_at or j.created_at) or datetime.min.replace(tzinfo=timezone.utc),
        reverse=True,
    )
    seen = set()
    unique_jobs: List[VideoJob] = []
    for job in ordered:
        dedup_key = (job.file_hash or job.id, job.camera_id or "__unassigned__")
        if dedup_key in seen:
            continue
        seen.add(dedup_key)
        unique_jobs.append(job)
    return unique_jobs


def _haversine_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def _build_proximity_hotspot_zones(cam_stats: List[CameraHotspotStat], radius_threshold_m: float = 550.0) -> List[HotspotZone]:
    eligible = [
        c
        for c in cam_stats
        if c.gps_available and c.latitude is not None and c.longitude is not None and c.total_incidents > 0
    ]
    if not eligible:
        return []

    visited = set()
    zones: List[HotspotZone] = []
    cluster_idx = 0

    for idx, seed in enumerate(eligible):
        if seed.camera_id in visited:
            continue
        cluster = [seed]
        visited.add(seed.camera_id)

        for other in eligible[idx + 1:]:
            if other.camera_id in visited:
                continue
            dist = _haversine_meters(seed.latitude, seed.longitude, other.latitude, other.longitude)
            if dist <= radius_threshold_m:
                cluster.append(other)
                visited.add(other.camera_id)

        cluster_idx += 1
        c_lat = sum(c.latitude for c in cluster) / len(cluster)
        c_lng = sum(c.longitude for c in cluster) / len(cluster)
        max_dist = max(
            (_haversine_meters(c_lat, c_lng, c.latitude, c.longitude) for c in cluster),
            default=0.0,
        )
        high_r = sum(c.high_risk for c in cluster)
        med_r = sum(c.medium_risk for c in cluster)
        low_r = sum(c.low_risk for c in cluster)
        total_r = sum(c.total_incidents for c in cluster)
        level = "HIGH" if high_r > 0 else "MEDIUM" if med_r > 0 else "LOW"

        zones.append(
            HotspotZone(
                zone_id=f"HZ-{cluster_idx:02d}",
                label=", ".join(c.intersection or c.camera_name for c in cluster),
                center_lat=round(c_lat, 6),
                center_lng=round(c_lng, 6),
                radius_m=round(max(180.0, max_dist + 160.0), 1),
                risk_level=level,
                total_incidents=total_r,
                high_risk=high_r,
                medium_risk=med_r,
                low_risk=low_r,
                camera_ids=[c.camera_id for c in cluster],
                camera_names=[c.camera_name for c in cluster],
            )
        )

    zones.sort(key=lambda z: (z.high_risk, z.total_incidents), reverse=True)
    return zones


@router.get("/overview", response_model=AnalyticsOverviewResponse)
def get_analytics_overview(
    range: str = Query(default="all"),
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    start_dt, end_dt, range_applied = _resolve_date_window(range, start_date, end_date)

    cameras = db.query(Camera).filter(Camera.owner_uid == current_user.uid).all()
    all_incidents = db.query(Incident).filter(Incident.owner_uid == current_user.uid).all()
    incidents = [i for i in all_incidents if _within_window(i.timestamp, start_dt, end_dt)]

    all_completed_jobs = (
        db.query(VideoJob)
        .filter(VideoJob.owner_uid == current_user.uid, VideoJob.status == "COMPLETED")
        .all()
    )
    window_jobs = [
        j for j in all_completed_jobs if _within_window(j.completed_at or j.created_at, start_dt, end_dt)
    ]
    dedup_jobs = _deduplicate_completed_jobs(window_jobs)

    ped_count = 0
    two_wheeler_count = 0
    four_wheeler_count = 0
    total_detections = 0
    frame_by_class: Dict[str, int] = {cls: 0 for cls in ALL_SUPPORTED_CANONICAL_CLASSES}

    unique_objects_tracked = 0
    unique_by_class: Dict[str, int] = {cls: 0 for cls in ALL_SUPPORTED_CANONICAL_CLASSES}
    counting_line_crossings_total = 0

    for job in dedup_jobs:
        try:
            summary = json.loads(job.summary_json or "{}")
        except json.JSONDecodeError:
            summary = {}

        if "total_detections" in summary:
            total_detections += int(summary.get("total_detections") or 0)
            ped_count += int(summary.get("pedestrian_detections") or 0)
            two_wheeler_count += int(summary.get("two_wheeler_detections") or 0)
            four_wheeler_count += int(summary.get("four_wheeler_detections") or 0)

        frame_block = (summary.get("frame_detections") or {}).get("by_class") or summary.get("class_counts") or {}
        for cls, cnt in frame_block.items():
            frame_by_class[cls] = frame_by_class.get(cls, 0) + int(cnt or 0)

        unique_block = summary.get("unique_tracked_objects") or {}
        if unique_block:
            unique_objects_tracked += int(unique_block.get("total") or 0)
            for cls, cnt in (unique_block.get("by_class") or {}).items():
                unique_by_class[cls] = unique_by_class.get(cls, 0) + int(cnt or 0)
        elif "unique_track_ids" in summary:
            unique_objects_tracked += int(summary.get("unique_track_ids") or 0)

        crossings_block = summary.get("counting_line_crossings") or {}
        counting_line_crossings_total += int(crossings_block.get("total") or 0)

    if total_detections == 0 and incidents:
        incident_ids = [inc.id for inc in incidents]
        detections = db.query(Detection).filter(Detection.incident_id.in_(incident_ids)).all()
        total_detections = len(detections)
        for d in detections:
            frame_by_class[d.object_class] = frame_by_class.get(d.object_class, 0) + 1
        ped_count = sum(1 for d in detections if d.object_class == "person")
        two_wheeler_count = sum(1 for d in detections if d.object_class in {"bicycle", "motorcycle"})
        four_wheeler_count = sum(1 for d in detections if d.object_class in {"car", "bus", "truck"})

    unique_peds = unique_by_class.get("person", 0)
    unique_vehicles = sum(
        unique_by_class.get(cls, 0)
        for cls in ("bicycle", "motorcycle", "car", "bus", "truck", "auto_rickshaw", "e_rickshaw", "unknown_vehicle")
    )

    return AnalyticsOverviewResponse(
        total_cameras=len(cameras),
        online_cameras=sum(1 for c in cameras if c.status == "ONLINE"),
        total_videos_processed=len(window_jobs),
        unique_videos_processed=len(dedup_jobs),
        total_incidents=len(incidents),
        high_risk_events=sum(1 for i in incidents if i.risk_level == "HIGH"),
        medium_risk_events=sum(1 for i in incidents if i.risk_level == "MEDIUM"),
        low_risk_events=sum(1 for i in incidents if i.risk_level == "LOW"),
        total_detections_logged=total_detections,
        pedestrian_detections_logged=ped_count,
        two_wheeler_detections_logged=two_wheeler_count,
        four_wheeler_detections_logged=four_wheeler_count,
        unique_objects_tracked=unique_objects_tracked,
        unique_pedestrians_tracked=unique_peds,
        unique_vehicles_tracked=unique_vehicles,
        unique_by_class=unique_by_class,
        frame_by_class=frame_by_class,
        counting_line_crossings_total=counting_line_crossings_total,
        range_applied=range_applied,
        measurement_note=(
            "Counts reflect deduplicated SQLite records from processed videos. "
            "Frame detections, unique tracked objects, and counting-line crossings are strictly separated."
        ),
    )


@router.get("/risk-distribution", response_model=RiskDistributionResponse)
def get_risk_distribution(
    range: str = Query(default="all"),
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    start_dt, end_dt, range_applied = _resolve_date_window(range, start_date, end_date)
    all_incidents = db.query(Incident).filter(Incident.owner_uid == current_user.uid).all()
    incidents = [i for i in all_incidents if _within_window(i.timestamp, start_dt, end_dt)]

    high = sum(1 for i in incidents if i.risk_level == "HIGH")
    medium = sum(1 for i in incidents if i.risk_level == "MEDIUM")
    low = sum(1 for i in incidents if i.risk_level == "LOW")
    return RiskDistributionResponse(
        high=high,
        medium=medium,
        low=low,
        total=len(incidents),
        range_applied=range_applied,
    )


@router.get("/hourly-trends", response_model=HourlyTrendsResponse)
def get_hourly_trends(
    camera_id: Optional[str] = Query(default=None),
    range: str = Query(default="all"),
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    start_dt, end_dt, range_applied = _resolve_date_window(range, start_date, end_date)
    query = db.query(Incident).filter(Incident.owner_uid == current_user.uid)
    if camera_id and camera_id.upper() != "ALL":
        query = query.filter(Incident.camera_id == camera_id)

    incidents = [i for i in query.all() if _within_window(i.timestamp, start_dt, end_dt)]
    buckets = defaultdict(lambda: {"total": 0, "HIGH": 0, "MEDIUM": 0, "LOW": 0})
    for inc in incidents:
        aware = _to_utc_aware(inc.timestamp)
        if aware is None:
            continue
        hour_label = f"{aware.hour:02d}:00"
        buckets[hour_label]["total"] += 1
        if inc.risk_level in buckets[hour_label]:
            buckets[hour_label][inc.risk_level] += 1

    points = [
        HourlyTrendPoint(
            hour=hour,
            total_incidents=vals["total"],
            high_risk=vals["HIGH"],
            medium_risk=vals["MEDIUM"],
            low_risk=vals["LOW"],
        )
        for hour, vals in sorted(buckets.items())
    ]

    return HourlyTrendsResponse(
        trends=points,
        camera_filter=camera_id,
        range_applied=range_applied,
    )


@router.get("/daily-trends", response_model=DailyTrendsResponse)
def get_daily_trends(
    range: str = Query(default="all"),
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    start_dt, end_dt, range_applied = _resolve_date_window(range, start_date, end_date)

    all_completed_jobs = (
        db.query(VideoJob)
        .filter(VideoJob.owner_uid == current_user.uid, VideoJob.status == "COMPLETED")
        .all()
    )
    window_jobs = [
        j for j in all_completed_jobs if _within_window(j.completed_at or j.created_at, start_dt, end_dt)
    ]
    dedup_jobs = _deduplicate_completed_jobs(window_jobs)

    all_incidents = db.query(Incident).filter(Incident.owner_uid == current_user.uid).all()
    incidents = [i for i in all_incidents if _within_window(i.timestamp, start_dt, end_dt)]

    by_day = defaultdict(lambda: {
        "pedestrians": 0,
        "cars": 0,
        "motorcycles": 0,
        "bicycles": 0,
        "buses": 0,
        "trucks": 0,
        "two_wheelers": 0,
        "total_frame_detections": 0,
        "unique_objects": 0,
        "unique_pedestrians": 0,
        "unique_motorcycles": 0,
        "unique_cars": 0,
        "unique_vehicles": 0,
        "line_crossings": 0,
        "high_risk": 0,
        "medium_risk": 0,
        "low_risk": 0,
        "total_incidents": 0,
    })

    for job in dedup_jobs:
        dt = _to_utc_aware(job.completed_at or job.created_at)
        if dt is None:
            continue
        day_key = dt.strftime("%Y-%m-%d")
        try:
            summary = json.loads(job.summary_json or "{}")
        except json.JSONDecodeError:
            summary = {}

        frame_cls = (summary.get("frame_detections") or {}).get("by_class") or summary.get("class_counts") or {}
        uniq_cls = (summary.get("unique_tracked_objects") or {}).get("by_class") or {}
        uniq_total = int((summary.get("unique_tracked_objects") or {}).get("total") or summary.get("unique_track_ids") or 0)
        cross_total = int((summary.get("counting_line_crossings") or {}).get("total") or 0)

        p = int(frame_cls.get("person") or 0)
        c = int(frame_cls.get("car") or 0)
        m = int(frame_cls.get("motorcycle") or 0)
        bi = int(frame_cls.get("bicycle") or 0)
        bu = int(frame_cls.get("bus") or 0)
        tr = int(frame_cls.get("truck") or 0)

        up = int(uniq_cls.get("person") or 0)
        um = int(uniq_cls.get("motorcycle") or 0)
        uc = int(uniq_cls.get("car") or 0)
        uv = sum(int(uniq_cls.get(k) or 0) for k in ("bicycle", "motorcycle", "car", "bus", "truck", "auto_rickshaw", "e_rickshaw", "unknown_vehicle"))

        row = by_day[day_key]
        row["pedestrians"] += p
        row["cars"] += c
        row["motorcycles"] += m
        row["bicycles"] += bi
        row["buses"] += bu
        row["trucks"] += tr
        row["two_wheelers"] += m + bi
        row["total_frame_detections"] += int(summary.get("total_detections") or (p + c + m + bi + bu + tr))
        row["unique_objects"] += uniq_total
        row["unique_pedestrians"] += up
        row["unique_motorcycles"] += um
        row["unique_cars"] += uc
        row["unique_vehicles"] += uv
        row["line_crossings"] += cross_total

    for inc in incidents:
        dt = _to_utc_aware(inc.timestamp)
        if dt is None:
            continue
        day_key = dt.strftime("%Y-%m-%d")
        row = by_day[day_key]
        row["total_incidents"] += 1
        if inc.risk_level == "HIGH":
            row["high_risk"] += 1
        elif inc.risk_level == "MEDIUM":
            row["medium_risk"] += 1
        elif inc.risk_level == "LOW":
            row["low_risk"] += 1

    points = [DailyTrendPoint(date=day, **vals) for day, vals in sorted(by_day.items())]
    return DailyTrendsResponse(
        trends=points,
        range_applied=range_applied,
        total_days=len(points),
    )


@router.get("/hotspots", response_model=HotspotsResponse)
def get_hotspot_analytics(
    range: str = Query(default="all"),
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    start_dt, end_dt, _ = _resolve_date_window(range, start_date, end_date)
    cameras = db.query(Camera).filter(Camera.owner_uid == current_user.uid).all()
    all_incidents = db.query(Incident).filter(Incident.owner_uid == current_user.uid).all()
    incidents = [i for i in all_incidents if _within_window(i.timestamp, start_dt, end_dt)]

    completed_jobs = (
        db.query(VideoJob)
        .filter(VideoJob.owner_uid == current_user.uid, VideoJob.status == "COMPLETED")
        .all()
    )
    jobs_by_cam = defaultdict(int)
    for j in completed_jobs:
        if j.camera_id:
            jobs_by_cam[j.camera_id] += 1

    by_cam = defaultdict(lambda: {"HIGH": 0, "MEDIUM": 0, "LOW": 0, "total": 0})
    unassigned_count = 0
    for inc in incidents:
        if not inc.camera_id:
            unassigned_count += 1
            continue
        by_cam[inc.camera_id]["total"] += 1
        if inc.risk_level in by_cam[inc.camera_id]:
            by_cam[inc.camera_id][inc.risk_level] += 1

    cam_stats = []
    gps_pending = 0
    for cam in cameras:
        counts = by_cam.get(cam.id, {"HIGH": 0, "MEDIUM": 0, "LOW": 0, "total": 0})
        gps_ok = bool(getattr(cam, "gps_available", 1))
        if not gps_ok:
            gps_pending += 1
        cam_stats.append(
            CameraHotspotStat(
                camera_id=cam.id,
                camera_name=cam.name,
                intersection=cam.intersection,
                location=cam.location,
                status=cam.status,
                latitude=cam.latitude if gps_ok else None,
                longitude=cam.longitude if gps_ok else None,
                gps_available=gps_ok,
                total_incidents=counts["total"],
                high_risk=counts["HIGH"],
                medium_risk=counts["MEDIUM"],
                low_risk=counts["LOW"],
                videos_processed=jobs_by_cam.get(cam.id, 0),
            )
        )

    repeated = sorted(
        [c for c in cam_stats if c.total_incidents > 0],
        key=lambda item: (item.high_risk, item.total_incidents),
        reverse=True,
    )
    hotspot_zones = _build_proximity_hotspot_zones(cam_stats)

    return HotspotsResponse(
        cameras=cam_stats,
        repeated_conflict_locations=repeated,
        hotspot_zones=hotspot_zones,
        gps_pending_cameras=gps_pending,
        unassigned_incidents=unassigned_count,
        total_incidents=len(incidents),
    )


@router.get("/detection-stats", response_model=DetectionStatsResponse)
def get_detection_stats(
    range: str = Query(default="all"),
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    start_dt, end_dt, range_applied = _resolve_date_window(range, start_date, end_date)
    all_completed = (
        db.query(VideoJob)
        .filter(VideoJob.owner_uid == current_user.uid, VideoJob.status == "COMPLETED")
        .all()
    )
    window_jobs = [
        j for j in all_completed if _within_window(j.completed_at or j.created_at, start_dt, end_dt)
    ]
    dedup_jobs = _deduplicate_completed_jobs(window_jobs)

    if not dedup_jobs:
        return DetectionStatsResponse(
            status="INSUFFICIENT DATA",
            total_frame_detections=0,
            total_unique_tracked=0,
            by_class_frame={cls: 0 for cls in ALL_SUPPORTED_CANONICAL_CLASSES},
            by_class_unique={cls: 0 for cls in ALL_SUPPORTED_CANONICAL_CLASSES},
            avg_confidence_by_class={cls: 0.0 for cls in ALL_SUPPORTED_CANONICAL_CLASSES},
            confidence_distribution={
                "0.00-0.39": 0,
                "0.40-0.59": 0,
                "0.60-0.79": 0,
                "0.80-1.00": 0,
            },
            avg_processing_fps=None,
            avg_inference_ms=None,
            videos_measured=0,
            range_applied=range_applied,
        )

    by_class_frame: Dict[str, int] = {cls: 0 for cls in ALL_SUPPORTED_CANONICAL_CLASSES}
    by_class_unique: Dict[str, int] = {cls: 0 for cls in ALL_SUPPORTED_CANONICAL_CLASSES}
    conf_weighted_sum: Dict[str, float] = {cls: 0.0 for cls in ALL_SUPPORTED_CANONICAL_CLASSES}
    conf_weighted_cnt: Dict[str, int] = {cls: 0 for cls in ALL_SUPPORTED_CANONICAL_CLASSES}
    conf_dist: Dict[str, int] = {
        "0.00-0.39": 0,
        "0.40-0.59": 0,
        "0.60-0.79": 0,
        "0.80-1.00": 0,
    }
    fps_vals: List[float] = []
    inf_vals: List[float] = []
    total_frame_dets = 0
    total_unique = 0

    for job in dedup_jobs:
        try:
            summary = json.loads(job.summary_json or "{}")
        except json.JSONDecodeError:
            summary = {}

        frame_cls = (summary.get("frame_detections") or {}).get("by_class") or summary.get("class_counts") or {}
        uniq_cls = (summary.get("unique_tracked_objects") or {}).get("by_class") or {}
        avg_conf_cls = summary.get("avg_confidence_by_class") or {}
        dist_cls = summary.get("confidence_distribution") or {}

        total_frame_dets += int(summary.get("total_detections") or 0)
        total_unique += int(
            (summary.get("unique_tracked_objects") or {}).get("total")
            or summary.get("unique_track_ids")
            or 0
        )

        for cls, cnt in frame_cls.items():
            c_int = int(cnt or 0)
            by_class_frame[cls] = by_class_frame.get(cls, 0) + c_int
            if cls in avg_conf_cls and c_int > 0 and float(avg_conf_cls[cls] or 0) > 0:
                conf_weighted_sum[cls] = conf_weighted_sum.get(cls, 0.0) + float(avg_conf_cls[cls]) * c_int
                conf_weighted_cnt[cls] = conf_weighted_cnt.get(cls, 0) + c_int

        for cls, cnt in uniq_cls.items():
            by_class_unique[cls] = by_class_unique.get(cls, 0) + int(cnt or 0)

        for bucket, cnt in dist_cls.items():
            conf_dist[bucket] = conf_dist.get(bucket, 0) + int(cnt or 0)

        if summary.get("processing_fps"):
            fps_vals.append(float(summary["processing_fps"]))
        elif summary.get("frames_analyzed") and summary.get("processing_duration_sec"):
            dur = max(0.01, float(summary["processing_duration_sec"]))
            fps_vals.append(float(summary["frames_analyzed"]) / dur)

        if summary.get("avg_inference_ms"):
            inf_vals.append(float(summary["avg_inference_ms"]))

    avg_conf_final = {
        cls: (
            round(conf_weighted_sum[cls] / conf_weighted_cnt[cls], 4)
            if conf_weighted_cnt.get(cls, 0) > 0
            else 0.0
        )
        for cls in ALL_SUPPORTED_CANONICAL_CLASSES
    }

    return DetectionStatsResponse(
        status="LIVE SQLITE",
        total_frame_detections=total_frame_dets,
        total_unique_tracked=total_unique,
        by_class_frame=by_class_frame,
        by_class_unique=by_class_unique,
        avg_confidence_by_class=avg_conf_final,
        confidence_distribution=conf_dist,
        avg_processing_fps=round(sum(fps_vals) / len(fps_vals), 2) if fps_vals else None,
        avg_inference_ms=round(sum(inf_vals) / len(inf_vals), 2) if inf_vals else None,
        videos_measured=len(dedup_jobs),
        range_applied=range_applied,
    )


@router.get("/alert-latency", response_model=AlertLatencyResponse)
def get_alert_latency_analytics(
    range: str = Query(default="all"),
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    start_dt, end_dt, _ = _resolve_date_window(range, start_date, end_date)
    rows = (
        db.query(AlertLatencyLog)
        .filter(AlertLatencyLog.owner_uid == current_user.uid)
        .order_by(AlertLatencyLog.created_at.asc())
        .all()
    )
    filtered = [r for r in rows if _within_window(r.created_at, start_dt, end_dt)]

    if not filtered:
        return AlertLatencyResponse(
            status="INSUFFICIENT DATA",
            message="No alert latency measurements available yet.",
            alerts_measured=0,
            trend=[],
        )

    latencies = sorted(float(r.alert_generation_latency_ms) for r in filtered)
    inferences = [float(r.inference_ms) for r in filtered]
    totals = [float(r.total_pipeline_ms) for r in filtered]
    p95_idx = min(len(latencies) - 1, int(math.ceil(0.95 * len(latencies)) - 1))

    trend = [
        AlertLatencyTrendPoint(
            timestamp=(_to_utc_aware(r.created_at) or datetime.now(timezone.utc)).isoformat(),
            incident_id=r.incident_id,
            video_id=r.video_id,
            inference_ms=round(float(r.inference_ms), 2),
            tracking_ms=round(float(r.tracking_ms), 2),
            risk_ms=round(float(r.risk_ms), 2),
            alert_generation_latency_ms=round(float(r.alert_generation_latency_ms), 2),
            total_pipeline_ms=round(float(r.total_pipeline_ms), 2),
        )
        for r in filtered[-100:]
    ]

    return AlertLatencyResponse(
        status="MEASURED",
        message=f"Measured across {len(filtered)} persisted collision alert(s).",
        alerts_measured=len(filtered),
        avg_alert_latency_ms=round(sum(latencies) / len(latencies), 2),
        median_alert_latency_ms=round(statistics.median(latencies), 2),
        min_alert_latency_ms=round(latencies[0], 2),
        max_alert_latency_ms=round(latencies[-1], 2),
        p95_alert_latency_ms=round(latencies[p95_idx], 2),
        avg_inference_ms=round(sum(inferences) / len(inferences), 2),
        avg_total_pipeline_ms=round(sum(totals) / len(totals), 2),
        trend=trend,
    )


@router.get("/false-alarm-rate", response_model=FalseAlarmRateResponse)
def get_false_alarm_rate(
    range: str = Query(default="all"),
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    start_dt, end_dt, _ = _resolve_date_window(range, start_date, end_date)
    all_incidents = db.query(Incident).filter(Incident.owner_uid == current_user.uid).all()
    incidents = [i for i in all_incidents if _within_window(i.timestamp, start_dt, end_dt)]

    tp = sum(1 for i in incidents if getattr(i, "validation_status", "pending_review") == "true_positive")
    fp = sum(1 for i in incidents if getattr(i, "validation_status", "pending_review") == "false_positive")
    uncertain = sum(1 for i in incidents if getattr(i, "validation_status", "pending_review") == "uncertain")
    pending = sum(
        1
        for i in incidents
        if getattr(i, "validation_status", "pending_review") in {"pending_review", None, ""}
    )

    # True Negatives must come from explicitly evaluated non-collision ground-truth samples
    tn = 0
    gt_rows = (
        db.query(GroundTruthAnnotation)
        .filter(GroundTruthAnnotation.owner_uid == current_user.uid)
        .all()
    )
    for gt in gt_rows:
        try:
            col_gt = json.loads(gt.collision_gt_json or "[]")
        except json.JSONDecodeError:
            col_gt = []
        tn += sum(1 for ev in col_gt if ev.get("is_collision_risk") is False)

    eval_rows = (
        db.query(ModelEvaluation)
        .filter(ModelEvaluation.owner_uid == current_user.uid)
        .all()
    )
    for ev in eval_rows:
        try:
            cm = json.loads(ev.collision_metrics_json or "{}")
            tn += int(cm.get("tn") or 0)
        except (json.JSONDecodeError, TypeError, ValueError):
            pass

    validated_samples = tp + fp
    evaluation_samples = validated_samples + tn

    fdr_pct = round((fp / validated_samples) * 100.0, 2) if validated_samples > 0 else None
    fpr_pct = round((fp / (fp + tn)) * 100.0, 2) if (fp + tn) > 0 and tn > 0 else None

    if validated_samples == 0:
        status_str = "PENDING REVIEW" if len(incidents) > 0 else "INSUFFICIENT DATA"
        msg = "Insufficient validated samples to calculate false alarm rate."
    elif fpr_pct is None:
        status_str = "VALIDATED"
        msg = (
            f"False Discovery Rate (FP/(TP+FP)) computed from {validated_samples} reviewed alert(s). "
            "True Negative ground-truth samples are needed to compute FPR = FP/(FP+TN)."
        )
    else:
        status_str = "VALIDATED"
        msg = f"FPR and FDR computed across {evaluation_samples} validated alert/ground-truth samples."

    return FalseAlarmRateResponse(
        status=status_str,
        message=msg,
        total_alerts=len(incidents),
        true_positives=tp,
        false_positives=fp,
        uncertain=uncertain,
        pending_review=pending,
        true_negatives=tn,
        validated_samples=validated_samples,
        evaluation_samples=evaluation_samples,
        false_positive_rate_pct=fpr_pct,
        false_discovery_rate_pct=fdr_pct,
    )


@router.get("/detection-accuracy", response_model=DetectionAccuracyResponse)
def get_detection_accuracy(
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    rows = (
        db.query(ModelEvaluation)
        .filter(ModelEvaluation.owner_uid == current_user.uid)
        .order_by(ModelEvaluation.created_at.desc())
        .all()
    )
    if not rows:
        return DetectionAccuracyResponse(
            status="INSUFFICIENT DATA",
            message="Ground-truth annotations required for accuracy evaluation.",
            evaluations_count=0,
            frames_evaluated=0,
        )

    latest = rows[0]
    try:
        per_class = json.loads(latest.per_class_json or "{}")
    except json.JSONDecodeError:
        per_class = {}
    try:
        confusion = json.loads(latest.confusion_matrix_json or "{}")
    except json.JSONDecodeError:
        confusion = {}
    try:
        collision_m = json.loads(latest.collision_metrics_json or "{}")
    except json.JSONDecodeError:
        collision_m = {}

    return DetectionAccuracyResponse(
        status="VALIDATED",
        message=f"Evaluated on {latest.frames_evaluated} ground-truth annotated frame(s) ({latest.config_label}).",
        evaluations_count=len(rows),
        frames_evaluated=latest.frames_evaluated,
        precision=latest.precision,
        recall=latest.recall,
        f1_score=latest.f1_score,
        map50=latest.map50,
        map50_95=latest.map50_95,
        per_class=per_class,
        confusion_matrix=confusion,
        collision_metrics=collision_m,
        latest_model=latest.model_name,
        latest_config=latest.config_label,
    )


@router.get("/tracking-performance", response_model=TrackingPerformanceResponse)
def get_tracking_performance(
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    jobs = (
        db.query(VideoJob)
        .filter(VideoJob.owner_uid == current_user.uid, VideoJob.status == "COMPLETED")
        .all()
    )
    dedup_jobs = _deduplicate_completed_jobs(jobs)
    dedup_ids = [j.id for j in dedup_jobs]

    total_unique = 0
    total_reassoc = 0
    durations: List[float] = []
    for j in dedup_jobs:
        try:
            s = json.loads(j.summary_json or "{}")
        except json.JSONDecodeError:
            s = {}
        total_unique += int(
            (s.get("unique_tracked_objects") or {}).get("total")
            or s.get("unique_track_ids")
            or 0
        )
        total_reassoc += int(s.get("id_reassociations") or 0)
        if s.get("avg_tracking_duration_sec"):
            durations.append(float(s["avg_tracking_duration_sec"]))

    tracked_rows = (
        db.query(TrackedObject)
        .filter(TrackedObject.owner_uid == current_user.uid, TrackedObject.video_id.in_(dedup_ids))
        .all()
        if dedup_ids
        else []
    )
    avg_pts = (
        round(sum(r.points_count for r in tracked_rows) / len(tracked_rows), 2)
        if tracked_rows
        else None
    )
    if tracked_rows:
        durations = [float(r.tracking_duration_sec) for r in tracked_rows]

    evals = (
        db.query(ModelEvaluation)
        .filter(ModelEvaluation.owner_uid == current_user.uid)
        .order_by(ModelEvaluation.created_at.desc())
        .all()
    )
    id_switches = None
    frag = None
    idf1 = None
    hota = None
    eval_seq_count = 0
    for ev in evals:
        try:
            tm = json.loads(ev.tracking_metrics_json or "{}")
        except json.JSONDecodeError:
            tm = {}
        if tm.get("available"):
            eval_seq_count += 1
            if id_switches is None:
                id_switches = tm.get("id_switches")
                frag = tm.get("track_fragmentations")
                idf1 = tm.get("idf1")
                hota = tm.get("hota")

    if not dedup_jobs and eval_seq_count == 0:
        return TrackingPerformanceResponse(
            status="INSUFFICIENT DATA",
            message="Process a video or evaluate ground-truth tracking annotations to view metrics.",
            total_unique_tracks=0,
            total_id_reassociations=0,
        )

    status_str = "VALIDATED" if eval_seq_count > 0 else "MEASURED"
    msg = (
        f"Tracking stability validated across {eval_seq_count} ground-truth sequence(s)."
        if eval_seq_count > 0
        else "Track counts and occlusion reassociations measured from processed videos; ID switches/IDF1 require tracked ground-truth frames."
    )

    return TrackingPerformanceResponse(
        status=status_str,
        message=msg,
        total_unique_tracks=total_unique,
        total_id_reassociations=total_reassoc,
        avg_track_duration_sec=round(sum(durations) / len(durations), 2) if durations else None,
        avg_points_per_track=avg_pts,
        id_switches=id_switches,
        track_fragmentations=frag,
        idf1=idf1,
        hota=hota,
        evaluated_sequences=eval_seq_count,
    )


@router.get("/model-comparison", response_model=ModelComparisonResponse)
def get_model_comparison(
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    rows = (
        db.query(ModelEvaluation)
        .filter(ModelEvaluation.owner_uid == current_user.uid)
        .order_by(ModelEvaluation.created_at.desc())
        .all()
    )
    if not rows:
        return ModelComparisonResponse(
            status="INSUFFICIENT DATA",
            message="Run ground-truth model evaluation (/api/evaluation/run) to compare configurations.",
            models=[],
        )

    items: List[ModelComparisonItem] = []
    for r in rows:
        try:
            tm = json.loads(r.tracking_metrics_json or "{}")
        except json.JSONDecodeError:
            tm = {}
        items.append(
            ModelComparisonItem(
                evaluation_id=r.id,
                config_label=r.config_label,
                model_name=r.model_name,
                imgsz=r.imgsz,
                conf_threshold=r.conf_threshold,
                frames_evaluated=r.frames_evaluated,
                precision=r.precision,
                recall=r.recall,
                f1_score=r.f1_score,
                map50=r.map50,
                map50_95=r.map50_95,
                id_switches=tm.get("id_switches"),
                idf1=tm.get("idf1"),
                avg_inference_ms=r.avg_inference_ms,
                processing_fps=r.processing_fps,
                created_at=(_to_utc_aware(r.created_at) or datetime.now(timezone.utc)).isoformat(),
            )
        )

    return ModelComparisonResponse(
        status="VALIDATED",
        message=f"Comparing {len(items)} evaluated model configuration(s).",
        models=items,
    )
