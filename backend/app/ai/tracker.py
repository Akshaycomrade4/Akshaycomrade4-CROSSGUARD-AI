from collections import Counter, deque
from dataclasses import dataclass, field
from typing import Any, Deque, Dict, List, Optional, Set, Tuple

from app.ai.detector import ALL_SUPPORTED_CANONICAL_CLASSES, FrameDetection
from app.config import settings


@dataclass
class TrackPoint:
    frame_index: int
    timestamp_sec: float
    x: float
    y: float
    bounding_box: List[float]
    confidence: float


@dataclass
class TrackState:
    track_id: int
    object_class: str
    points: Deque[TrackPoint] = field(default_factory=deque)
    class_votes: Counter = field(default_factory=Counter)
    last_seen_frame: int = 0
    total_observations: int = 0
    confidence_sum: float = 0.0
    first_seen_time: Optional[float] = None
    last_seen_time: Optional[float] = None
    prev_speed_px: Optional[float] = None
    speed_sum_px: float = 0.0
    speed_samples: int = 0
    max_speed_px: float = 0.0
    sudden_change_detected: bool = False

    def latest_point(self) -> Optional[TrackPoint]:
        return self.points[-1] if self.points else None

    @property
    def stable_class(self) -> str:
        if not self.class_votes:
            return self.object_class
        return self.class_votes.most_common(1)[0][0]

    @property
    def avg_confidence(self) -> float:
        if self.total_observations <= 0:
            pt = self.latest_point()
            return round(pt.confidence, 4) if pt else 0.0
        return round(self.confidence_sum / self.total_observations, 4)

    @property
    def tracking_duration_sec(self) -> float:
        if self.first_seen_time is None or self.last_seen_time is None:
            if len(self.points) >= 2:
                return round(max(0.0, self.points[-1].timestamp_sec - self.points[0].timestamp_sec), 2)
            return 0.0
        return round(max(0.0, self.last_seen_time - self.first_seen_time), 2)

    @property
    def avg_speed_px(self) -> float:
        if self.speed_samples <= 0:
            return 0.0
        return round(self.speed_sum_px / self.speed_samples, 2)

    def estimate_image_velocity(self) -> Tuple[float, float, float]:
        """
        Estimate velocity (vx, vy, speed) in image coordinates (pixels/second).
        Uncalibrated image-space approximation; NOT real-world km/h.
        """
        if len(self.points) < 2:
            return (0.0, 0.0, 0.0)

        # Use recent window (up to last 6 points) for responsive direction/speed estimation
        pts = list(self.points)[-6:]
        first = pts[0]
        last = pts[-1]
        dt = last.timestamp_sec - first.timestamp_sec
        if dt <= 1e-4:
            return (0.0, 0.0, 0.0)

        vx = (last.x - first.x) / dt
        vy = (last.y - first.y) / dt
        speed = (vx * vx + vy * vy) ** 0.5
        return (round(vx, 2), round(vy, 2), round(speed, 2))

    def movement_direction(self, min_speed_px: float = 8.0) -> str:
        """Return cardinal image-plane heading ('N','NE','E',... or 'STATIONARY')."""
        import math

        vx, vy, speed = self.estimate_image_velocity()
        if speed < min_speed_px:
            return "STATIONARY"
        angle = math.degrees(math.atan2(vy, vx))  # y increases downward
        dirs = ("E", "SE", "S", "SW", "W", "NW", "N", "NE")
        idx = int(((angle + 360.0 + 22.5) % 360.0) // 45.0)
        return dirs[idx % 8]

    def estimate_acceleration_px_per_sec2(self) -> float:
        """
        Signed scalar acceleration (px/s^2) along current motion direction when >= 4 points exist.
        Positive indicates acceleration; negative indicates braking/deceleration.
        """
        if len(self.points) < 4:
            return 0.0
        pts = list(self.points)[-6:]
        mid = len(pts) // 2
        early_a, early_b = pts[0], pts[mid]
        late_a, late_b = pts[mid], pts[-1]
        dt1 = early_b.timestamp_sec - early_a.timestamp_sec
        dt2 = late_b.timestamp_sec - late_a.timestamp_sec
        dt_mid = (late_a.timestamp_sec + late_b.timestamp_sec) * 0.5 - (
            early_a.timestamp_sec + early_b.timestamp_sec
        ) * 0.5
        if dt1 <= 1e-4 or dt2 <= 1e-4 or dt_mid <= 1e-4:
            return 0.0
        v1 = ((early_b.x - early_a.x) ** 2 + (early_b.y - early_a.y) ** 2) ** 0.5 / dt1
        v2 = ((late_b.x - late_a.x) ** 2 + (late_b.y - late_a.y) ** 2) ** 0.5 / dt2
        return round((v2 - v1) / dt_mid, 2)


@dataclass
class VirtualCountingLine:
    id: str
    name: str
    p1: Tuple[float, float]  # normalized [0..1] (x, y)
    p2: Tuple[float, float]  # normalized [0..1] (x, y)
    intended_direction: str = "both"  # "both" | "inbound" | "outbound"
    inbound_label: str = "Inbound"
    outbound_label: str = "Outbound"
    counted_track_ids: Set[int] = field(default_factory=set)
    counts_by_class: Dict[str, int] = field(default_factory=dict)
    counts_by_direction: Dict[str, int] = field(
        default_factory=lambda: {"inbound": 0, "outbound": 0}
    )


def _ccw(ax: float, ay: float, bx: float, by: float, cx: float, cy: float) -> float:
    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)


def _segments_intersect(
    p1: Tuple[float, float],
    p2: Tuple[float, float],
    q1: Tuple[float, float],
    q2: Tuple[float, float],
) -> bool:
    """Return True if segment p1->p2 crosses segment q1->q2."""
    d1 = _ccw(q1[0], q1[1], q2[0], q2[1], p1[0], p1[1])
    d2 = _ccw(q1[0], q1[1], q2[0], q2[1], p2[0], p2[1])
    d3 = _ccw(p1[0], p1[1], p2[0], p2[1], q1[0], q1[1])
    d4 = _ccw(p1[0], p1[1], p2[0], p2[1], q2[0], q2[1])

    if ((d1 > 0 and d2 < 0) or (d1 < 0 and d2 > 0)) and (
        (d3 > 0 and d4 < 0) or (d3 < 0 and d4 > 0)
    ):
        return True
    return False


class ByteTrackTrajectoryStore:
    """
    Maintains per-object ByteTrack trajectories and tracks three distinct metrics:
    1. Frame-level detections
    2. Unique tracked objects (deduplicated by persistent track ID)
    3. Virtual counting-line crossings & direction-wise counts
    """

    def __init__(
        self,
        history_len: Optional[int] = None,
        counting_lines: Optional[List[VirtualCountingLine]] = None,
        frame_width: int = 1,
        frame_height: int = 1,
    ) -> None:
        self.history_len = history_len or settings.TRAJECTORY_HISTORY_LEN
        self.tracks: Dict[int, TrackState] = {}
        self.frame_width = max(1, int(frame_width))
        self.frame_height = max(1, int(frame_height))
        self.counting_lines: List[VirtualCountingLine] = counting_lines or []

        self.frame_detections_total: int = 0
        self.frame_detections_by_class: Dict[str, int] = {
            cls: 0 for cls in ALL_SUPPORTED_CANONICAL_CLASSES
        }
        self.confidence_sum_by_class: Dict[str, float] = {
            cls: 0.0 for cls in ALL_SUPPORTED_CANONICAL_CLASSES
        }
        self.confidence_count_by_class: Dict[str, int] = {
            cls: 0 for cls in ALL_SUPPORTED_CANONICAL_CLASSES
        }
        self.confidence_bins: Dict[str, int] = {
            "0.00-0.39": 0,
            "0.40-0.59": 0,
            "0.60-0.79": 0,
            "0.80-1.00": 0,
        }
        self.id_aliases: Dict[int, int] = {}
        self.id_reassociations: int = 0

    @staticmethod
    def _compatible_class_group(cls_name: str) -> str:
        if cls_name in {"car", "bus", "truck", "auto_rickshaw", "e_rickshaw", "unknown_vehicle"}:
            return "four_wheeler"
        if cls_name in {"motorcycle", "bicycle"}:
            return "two_wheeler"
        return cls_name

    def _try_reassociate_occluded_track(
        self,
        det: FrameDetection,
        frame_index: int,
        timestamp_sec: float,
    ) -> Optional[int]:
        """
        Stitch newly assigned ByteTrack IDs back to recently lost tracks of compatible class
        when velocity projection and box size indicate recovery after brief occlusion.
        """
        bw = max(1.0, det.bounding_box[2] - det.bounding_box[0])
        bh = max(1.0, det.bounding_box[3] - det.bounding_box[1])
        det_area = bw * bh
        max_gap_frames = settings.TRACK_MAX_STALE_FRAMES + 16
        det_group = self._compatible_class_group(det.object_class)

        best_tid: Optional[int] = None
        best_score = float("inf")
        search_radius = max(48.0, 1.55 * max(bw, bh))

        for candidate in self.tracks.values():
            gap = frame_index - candidate.last_seen_frame
            if gap < 2 or gap > max_gap_frames:
                continue
            exact_match = candidate.stable_class == det.object_class
            if not exact_match and self._compatible_class_group(candidate.stable_class) != det_group:
                continue
            last_pt = candidate.latest_point()
            if last_pt is None:
                continue

            dt = max(0.0, timestamp_sec - last_pt.timestamp_sec)
            if dt > 2.5:
                continue

            c_bw = max(1.0, last_pt.bounding_box[2] - last_pt.bounding_box[0])
            c_bh = max(1.0, last_pt.bounding_box[3] - last_pt.bounding_box[1])
            area_ratio = det_area / max(1.0, c_bw * c_bh)
            if area_ratio < 0.35 or area_ratio > 2.8:
                continue

            vx, vy, _ = candidate.estimate_image_velocity()
            pred_x = last_pt.x + vx * min(dt, 1.2)
            pred_y = last_pt.y + vy * min(dt, 1.2)
            dist = ((det.center[0] - pred_x) ** 2 + (det.center[1] - pred_y) ** 2) ** 0.5
            effective_score = dist if exact_match else dist * 1.25
            if dist <= search_radius and effective_score < best_score:
                best_score = effective_score
                best_tid = candidate.track_id

        return best_tid

    def set_frame_dimensions(self, width: int, height: int) -> None:
        self.frame_width = max(1, int(width))
        self.frame_height = max(1, int(height))

    def _check_line_crossings(
        self,
        track: TrackState,
        prev_pt: Optional[TrackPoint],
        curr_pt: TrackPoint,
    ) -> None:
        if prev_pt is None or not self.counting_lines:
            return

        p_prev = (prev_pt.x / self.frame_width, prev_pt.y / self.frame_height)
        p_curr = (curr_pt.x / self.frame_width, curr_pt.y / self.frame_height)

        for line in self.counting_lines:
            if track.track_id in line.counted_track_ids:
                continue
            if not _segments_intersect(p_prev, p_curr, line.p1, line.p2):
                continue

            # Direction determined by signed cross product of line vector with movement vector
            lx = line.p2[0] - line.p1[0]
            ly = line.p2[1] - line.p1[1]
            mx = p_curr[0] - p_prev[0]
            my = p_curr[1] - p_prev[1]
            cross = lx * my - ly * mx
            direction = "inbound" if cross >= 0 else "outbound"

            if line.intended_direction != "both" and direction != line.intended_direction:
                continue

            line.counted_track_ids.add(track.track_id)
            obj_cls = track.stable_class
            line.counts_by_class[obj_cls] = line.counts_by_class.get(obj_cls, 0) + 1
            line.counts_by_direction[direction] = line.counts_by_direction.get(direction, 0) + 1

    def update(
        self,
        detections: List[FrameDetection],
        frame_index: int,
        timestamp_sec: float,
    ) -> Dict[int, TrackState]:
        for det in detections:
            self.frame_detections_total += 1
            self.frame_detections_by_class[det.object_class] = (
                self.frame_detections_by_class.get(det.object_class, 0) + 1
            )
            self.confidence_sum_by_class[det.object_class] = (
                self.confidence_sum_by_class.get(det.object_class, 0.0) + float(det.confidence)
            )
            self.confidence_count_by_class[det.object_class] = (
                self.confidence_count_by_class.get(det.object_class, 0) + 1
            )
            if det.confidence < 0.40:
                self.confidence_bins["0.00-0.39"] += 1
            elif det.confidence < 0.60:
                self.confidence_bins["0.40-0.59"] += 1
            elif det.confidence < 0.80:
                self.confidence_bins["0.60-0.79"] += 1
            else:
                self.confidence_bins["0.80-1.00"] += 1

            if det.track_id is None:
                continue

            raw_tid = int(det.track_id)
            canonical_tid = self.id_aliases.get(raw_tid, raw_tid)
            if canonical_tid not in self.tracks:
                stitched = self._try_reassociate_occluded_track(det, frame_index, timestamp_sec)
                if stitched is not None:
                    self.id_aliases[raw_tid] = stitched
                    canonical_tid = stitched
                    self.id_reassociations += 1
            det.track_id = canonical_tid

            if canonical_tid not in self.tracks:
                self.tracks[canonical_tid] = TrackState(
                    track_id=canonical_tid,
                    object_class=det.object_class,
                    points=deque(maxlen=self.history_len),
                    last_seen_frame=frame_index,
                    first_seen_time=timestamp_sec,
                    last_seen_time=timestamp_sec,
                )

            track = self.tracks[canonical_tid]
            prev_pt = track.latest_point()
            track.class_votes[det.object_class] += 1
            track.object_class = track.stable_class
            track.last_seen_frame = frame_index
            track.total_observations += 1
            track.confidence_sum += float(det.confidence)
            if track.first_seen_time is None:
                track.first_seen_time = timestamp_sec
            track.last_seen_time = timestamp_sec

            curr_pt = TrackPoint(
                frame_index=frame_index,
                timestamp_sec=timestamp_sec,
                x=det.center[0],
                y=det.center[1],
                bounding_box=det.bounding_box,
                confidence=det.confidence,
            )
            track.points.append(curr_pt)

            # Only compute speed delta once >= 3 observations exist so frame-2 startup doesn't false-trigger
            if track.total_observations >= 2:
                _, _, curr_speed = track.estimate_image_velocity()
                track.speed_sum_px += curr_speed
                track.speed_samples += 1
                if curr_speed > track.max_speed_px:
                    track.max_speed_px = curr_speed
                if track.total_observations >= 3 and track.prev_speed_px is not None:
                    if abs(curr_speed - track.prev_speed_px) >= settings.RISK_SUDDEN_ACCEL_PX:
                        track.sudden_change_detected = True
                track.prev_speed_px = curr_speed

            self._check_line_crossings(track, prev_pt, curr_pt)

        return self.tracks

    def get_avg_confidence_by_class(self) -> Dict[str, float]:
        avgs: Dict[str, float] = {}
        for cls in ALL_SUPPORTED_CANONICAL_CLASSES:
            cnt = self.confidence_count_by_class.get(cls, 0)
            if cnt > 0:
                avgs[cls] = round(self.confidence_sum_by_class.get(cls, 0.0) / cnt, 4)
            else:
                avgs[cls] = 0.0
        return avgs

    def get_confidence_distribution(self) -> Dict[str, int]:
        return dict(self.confidence_bins)

    def active_tracks(self, current_frame: int, max_stale_frames: Optional[int] = None) -> List[TrackState]:
        stale_limit = max_stale_frames if max_stale_frames is not None else settings.TRACK_MAX_STALE_FRAMES
        return [
            t
            for t in self.tracks.values()
            if (current_frame - t.last_seen_frame) <= stale_limit and t.latest_point() is not None
        ]

    def get_unique_counts_by_class(self) -> Dict[str, int]:
        counts: Dict[str, int] = {cls: 0 for cls in ALL_SUPPORTED_CANONICAL_CLASSES}
        for track in self.tracks.values():
            cls = track.stable_class
            counts[cls] = counts.get(cls, 0) + 1
        return counts

    def get_line_crossing_summary(self) -> Dict[str, Any]:
        total = 0
        by_class: Dict[str, int] = {cls: 0 for cls in ALL_SUPPORTED_CANONICAL_CLASSES}
        by_direction: Dict[str, int] = {"inbound": 0, "outbound": 0}
        lines_detail: List[Dict[str, Any]] = []

        for line in self.counting_lines:
            line_total = len(line.counted_track_ids)
            total += line_total
            for cls, cnt in line.counts_by_class.items():
                by_class[cls] = by_class.get(cls, 0) + cnt
            for direction, cnt in line.counts_by_direction.items():
                by_direction[direction] = by_direction.get(direction, 0) + cnt

            lines_detail.append(
                {
                    "id": line.id,
                    "name": line.name,
                    "total_crossings": line_total,
                    "intended_direction": line.intended_direction,
                    "inbound_label": line.inbound_label,
                    "outbound_label": line.outbound_label,
                    "by_class": dict(line.counts_by_class),
                    "by_direction": dict(line.counts_by_direction),
                }
            )

        return {
            "total": total,
            "by_class": by_class,
            "by_direction": by_direction,
            "lines": lines_detail,
        }
