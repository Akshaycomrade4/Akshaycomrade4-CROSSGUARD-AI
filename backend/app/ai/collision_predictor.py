import math
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Tuple

from app.ai.calibration import CameraCalibrator
from app.ai.tracker import TrackState, _segments_intersect
from app.config import settings

PEDESTRIAN_CLASSES = {"person"}
VEHICLE_CLASSES = {"bicycle", "motorcycle", "car", "bus", "truck", "auto_rickshaw", "e_rickshaw", "unknown_vehicle"}
TWO_WHEELER_CLASSES = {"bicycle", "motorcycle"}
FOUR_WHEELER_CLASSES = {"car", "bus", "truck", "auto_rickshaw", "e_rickshaw", "unknown_vehicle"}

SAFETY_POLYGON_TYPES = {
    "road_region",
    "pedestrian_crossing",
    "vehicle_lane",
    "motorcycle_approach",
    "conflict_zone",
    "restricted_zone",
    "warning_zone",
}


def bbox_edge_distance_px(box_a: List[float], box_b: List[float]) -> float:
    """Minimum Euclidean gap (px) between two axis-aligned bounding boxes (0.0 if overlapping)."""
    ax1, ay1, ax2, ay2 = box_a
    bx1, by1, bx2, by2 = box_b
    dx = max(0.0, max(ax1, bx1) - min(ax2, bx2))
    dy = max(0.0, max(ay1, by1) - min(ay2, by2))
    return math.hypot(dx, dy)


def project_bbox(box: List[float], vx: float, vy: float, dt: float) -> List[float]:
    shift_x = vx * dt
    shift_y = vy * dt
    return [box[0] + shift_x, box[1] + shift_y, box[2] + shift_x, box[3] + shift_y]


def bbox_iou_and_containment(box_a: List[float], box_b: List[float]) -> Tuple[float, float]:
    """Return (IoU, containment_of_a_inside_b) for two [x1, y1, x2, y2] boxes."""
    ax1, ay1, ax2, ay2 = box_a
    bx1, by1, bx2, by2 = box_b
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    iw = max(0.0, ix2 - ix1)
    ih = max(0.0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0.0:
        return (0.0, 0.0)
    area_a = max(1e-6, (ax2 - ax1) * (ay2 - ay1))
    area_b = max(1e-6, (bx2 - bx1) * (by2 - by1))
    union = area_a + area_b - inter
    return (inter / max(1e-6, union), inter / area_a)


def point_in_polygon(nx: float, ny: float, points: List[Dict[str, float]]) -> bool:
    """Ray-casting check for normalized point (nx, ny) inside normalized polygon points."""
    if len(points) < 3:
        return False
    inside = False
    j = len(points) - 1
    for i in range(len(points)):
        xi, yi = float(points[i]["x"]), float(points[i]["y"])
        xj, yj = float(points[j]["x"]), float(points[j]["y"])
        intersect = ((yi > ny) != (yj > ny)) and (
            nx < (xj - xi) * (ny - yi) / ((yj - yi) if (yj - yi) != 0 else 1e-9) + xi
        )
        if intersect:
            inside = not inside
        j = i
    return inside


@dataclass
class RiskAssessment:
    pedestrian_track_id: int
    vehicle_track_id: int
    pedestrian_class: str
    vehicle_class: str
    incident_type: str
    risk_level: str  # LOW | MEDIUM | HIGH
    risk_score: float  # 0.0 - 100.0
    confidence: float
    distance_px: float
    min_predicted_gap_px: float
    time_to_conflict_sec: Optional[float]
    is_approaching: bool
    explanation: str
    evidence: Dict[str, Any]


class CollisionPredictor:
    """
    Trajectory-based collision-risk estimator evaluating:
    - Pedestrian-vs-vehicle AND motorcycle/bicycle-vs-four-wheeler interactions
    - Relative velocity, Time to Closest Point of Approach (TCPA), and DCPA
    - Predicted trajectory intersection over configurable prediction horizon
    - Rider-on-motorcycle separation & stationary-pedestrian guards
    - Receding-object suppression (moving away does not raise collision alerts)
    - Camera safety polygon zones & optional real-world metric calibration
    """

    def __init__(
        self,
        proximity_high_px: Optional[float] = None,
        proximity_medium_px: Optional[float] = None,
        ttc_high_sec: Optional[float] = None,
        ttc_medium_sec: Optional[float] = None,
        lookahead_sec: Optional[float] = None,
        zones: Optional[List[Dict[str, Any]]] = None,
        frame_width: int = 1,
        frame_height: int = 1,
        calibrator: Optional[CameraCalibrator] = None,
    ) -> None:
        self.frame_width = max(1, int(frame_width))
        self.frame_height = max(1, int(frame_height))
        scale = 1.0
        if self.frame_width > 1 and self.frame_height > 1:
            diag = math.hypot(self.frame_width, self.frame_height)
            scale = min(1.5, max(0.50, diag / 974.0))

        base_high = (
            proximity_high_px
            if proximity_high_px is not None
            else settings.RISK_PROXIMITY_HIGH_PX * scale
        )
        base_med = (
            proximity_medium_px
            if proximity_medium_px is not None
            else settings.RISK_PROXIMITY_MEDIUM_PX * scale
        )
        self.proximity_high_px = base_high
        self.proximity_medium_px = base_med
        self.ttc_high_sec = ttc_high_sec if ttc_high_sec is not None else settings.RISK_TTC_HIGH_SEC
        self.ttc_medium_sec = (
            ttc_medium_sec if ttc_medium_sec is not None else settings.RISK_TTC_MEDIUM_SEC
        )
        self.lookahead_sec = (
            lookahead_sec if lookahead_sec is not None else settings.RISK_PREDICTION_HORIZON_SEC
        )
        self.zones = [
            z
            for z in (zones or [])
            if z.get("type") in SAFETY_POLYGON_TYPES and len(z.get("points") or []) >= 3
        ]
        self.calibrator = calibrator or CameraCalibrator(
            frame_width=self.frame_width,
            frame_height=self.frame_height,
        )

    def set_frame_dimensions(self, width: int, height: int) -> None:
        self.frame_width = max(1, int(width))
        self.frame_height = max(1, int(height))

    def _matching_zones(self, x_px: float, y_px: float) -> List[Dict[str, str]]:
        if not self.zones:
            return []
        nx = x_px / self.frame_width
        ny = y_px / self.frame_height
        matched = []
        for zone in self.zones:
            if point_in_polygon(nx, ny, zone.get("points") or []):
                matched.append({"type": zone.get("type", ""), "name": zone.get("name", "")})
        return matched

    @staticmethod
    def _is_motorcycle_rider(primary: TrackState, secondary: TrackState) -> bool:
        """
        Suppress false positives when a detected `person` is the rider sitting on a
        detected `motorcycle` or `bicycle` (bbox overlap OR torso-above-vehicle geometry + aligned velocity).
        """
        if primary.stable_class not in PEDESTRIAN_CLASSES or secondary.stable_class not in TWO_WHEELER_CLASSES:
            return False
        ped_pt = primary.latest_point()
        veh_pt = secondary.latest_point()
        if ped_pt is None or veh_pt is None:
            return False

        p_box = ped_pt.bounding_box
        v_box = veh_pt.bounding_box
        iou, ped_in_veh = bbox_iou_and_containment(p_box, v_box)

        # Seated rider check: upper torso often extends above bike box vertically while sharing horizontal column
        pw = max(1.0, p_box[2] - p_box[0])
        vw = max(1.0, v_box[2] - v_box[0])
        vh = max(1.0, v_box[3] - v_box[1])
        h_overlap = max(0.0, min(p_box[2], v_box[2]) - max(p_box[0], v_box[0]))
        seated_geometry = (
            h_overlap >= 0.42 * min(pw, vw)
            and p_box[3] >= (v_box[1] - 0.12 * vh)
            and p_box[1] <= v_box[3]
        )

        if iou < settings.RISK_RIDER_OVERLAP_IOU and ped_in_veh < 0.35 and not seated_geometry:
            return False

        pvx, pvy, ped_speed = primary.estimate_image_velocity()
        vvx, vvy, veh_speed = secondary.estimate_image_velocity()
        if ped_speed < 5.0 and veh_speed < 5.0:
            return True
        vel_diff = math.hypot(vvx - pvx, vvy - pvy)
        return vel_diff <= max(28.0, veh_speed * 0.50)

    def _compute_risk_score(
        self,
        distance_px: float,
        dcpa_px: float,
        tcpa_sec: Optional[float],
        is_approaching: bool,
        paths_intersect: bool,
        in_conflict_zone: bool,
        vehicle_in_crossing: bool,
        vehicle_in_restricted: bool,
        sudden_motion: bool,
    ) -> float:
        score = 0.0
        if vehicle_in_restricted:
            score += 45.0
        if is_approaching:
            score += 18.0
        if paths_intersect:
            score += 24.0
        if in_conflict_zone or vehicle_in_crossing:
            score += 15.0
        if sudden_motion:
            score += 10.0

        if tcpa_sec is not None:
            if tcpa_sec <= self.ttc_high_sec:
                score += 28.0
            elif tcpa_sec <= self.ttc_medium_sec:
                score += 16.0
            else:
                score += 6.0

        if dcpa_px <= self.proximity_high_px:
            score += 22.0
        elif dcpa_px <= self.proximity_medium_px:
            score += 12.0
        elif distance_px <= self.proximity_medium_px * 1.35:
            score += 4.0

        return round(min(100.0, max(0.0, score)), 1)

    def evaluate_pair(self, primary: TrackState, secondary: TrackState) -> Optional[RiskAssessment]:
        if len(primary.points) < 2 or len(secondary.points) < 2:
            return None

        p_pt = primary.latest_point()
        s_pt = secondary.latest_point()
        if p_pt is None or s_pt is None:
            return None

        if self._is_motorcycle_rider(primary, secondary):
            return None

        rx = s_pt.x - p_pt.x
        ry = s_pt.y - p_pt.y
        distance_px = math.hypot(rx, ry)

        pvx, pvy, p_speed = primary.estimate_image_velocity()
        svx, svy, s_speed = secondary.estimate_image_velocity()
        p_moving = p_speed >= settings.RISK_STATIONARY_SPEED_PX
        s_moving = s_speed >= settings.RISK_STATIONARY_SPEED_PX

        p_zones = self._matching_zones(p_pt.x, p_pt.y)
        s_zones = self._matching_zones(s_pt.x, s_pt.y)
        p_zone_types = {z["type"] for z in p_zones}
        s_zone_types = {z["type"] for z in s_zones}

        if self.zones and not p_zones and not s_zones:
            return None

        # Relative velocity in consistent image px/sec
        rvx = svx - pvx
        rvy = svy - pvy
        rel_speed_sq = rvx * rvx + rvy * rvy

        # Approaching iff closing speed along separation vector >= 10 px/s (avoids bbox jitter alerts)
        dot_rv = rx * rvx + ry * rvy
        closing_speed = -dot_rv / max(distance_px, 1e-3)
        is_approaching = closing_speed >= 10.0

        tcpa_sec: Optional[float] = None
        dcpa_px = distance_px
        dcpa_point_p = (p_pt.x, p_pt.y)
        dcpa_point_s = (s_pt.x, s_pt.y)
        edge_distance_px = bbox_edge_distance_px(p_pt.bounding_box, s_pt.bounding_box)
        edge_dcpa_px = edge_distance_px

        if is_approaching and rel_speed_sq > 1e-3:
            t_closest = -dot_rv / rel_speed_sq
            t_clamped = max(0.0, min(self.lookahead_sec, t_closest))
            cx = rx + rvx * t_clamped
            cy = ry + rvy * t_clamped
            dcpa_px = math.hypot(cx, cy)
            dcpa_point_p = (p_pt.x + pvx * t_clamped, p_pt.y + pvy * t_clamped)
            dcpa_point_s = (s_pt.x + svx * t_clamped, s_pt.y + svy * t_clamped)
            p_proj_box = project_bbox(p_pt.bounding_box, pvx, pvy, t_clamped)
            s_proj_box = project_bbox(s_pt.bounding_box, svx, svy, t_clamped)
            edge_dcpa_px = bbox_edge_distance_px(p_proj_box, s_proj_box)
            if t_closest <= self.lookahead_sec:
                tcpa_sec = round(t_closest, 2)

        # For heavy large-bodied vehicles (bus/truck), account for bumper/edge clearance
        heavy_vehicle = (
            primary.stable_class in {"bus", "truck"}
            or secondary.stable_class in {"bus", "truck"}
        )
        effective_dcpa_px = min(dcpa_px, edge_dcpa_px + 30.0) if heavy_vehicle else dcpa_px

        # Objects moving away from each other should not produce collision alerts
        if not is_approaching and "restricted_zone" not in s_zone_types:
            if distance_px > self.proximity_high_px or not (p_moving or s_moving):
                return None
            if "conflict_zone" not in (p_zone_types | s_zone_types):
                return None

        # Predicted trajectory intersection over configurable horizon
        p_future = (p_pt.x + pvx * self.lookahead_sec, p_pt.y + pvy * self.lookahead_sec)
        s_future = (s_pt.x + svx * self.lookahead_sec, s_pt.y + svy * self.lookahead_sec)
        paths_intersect = _segments_intersect(
            (p_pt.x, p_pt.y),
            p_future,
            (s_pt.x, s_pt.y),
            s_future,
        )

        vehicle_in_crossing = "pedestrian_crossing" in s_zone_types
        in_conflict_zone = "conflict_zone" in (p_zone_types | s_zone_types)
        vehicle_in_restricted = "restricted_zone" in s_zone_types
        p_accel = primary.estimate_acceleration_px_per_sec2()
        s_accel = secondary.estimate_acceleration_px_per_sec2()
        accelerating_into_conflict = len(secondary.points) >= 4 and s_accel >= 30.0
        braking_detected = len(secondary.points) >= 4 and s_accel <= -35.0
        sudden_motion = (
            primary.sudden_change_detected
            or secondary.sudden_change_detected
            or accelerating_into_conflict
            or s_accel <= -45.0
        )

        cos_heading = (
            (pvx * svx + pvy * svy) / max(1e-6, p_speed * s_speed)
            if p_moving and s_moving
            else 0.0
        )
        pedestrian_crossing_behavior = (
            primary.stable_class in PEDESTRIAN_CLASSES
            and p_moving
            and s_moving
            and is_approaching
            and (paths_intersect or vehicle_in_crossing)
            and abs(cos_heading) < 0.65
        )
        head_on_approach = (
            p_moving and s_moving and is_approaching and cos_heading <= -0.70
        )

        # Same-direction parallel lane guard (suppresses steady overtaking/adjacent-lane flow)
        if p_moving and s_moving and not vehicle_in_restricted and not paths_intersect:
            if cos_heading >= 0.80 and effective_dcpa_px > self.proximity_high_px * 0.45:
                return None

        # Car-vs-car / four-wheeler-vs-four-wheeler interaction: skip distant non-intersecting ambient flow
        both_four_wheelers = (
            primary.stable_class in FOUR_WHEELER_CLASSES
            and secondary.stable_class in FOUR_WHEELER_CLASSES
        )
        if (
            both_four_wheelers
            and not paths_intersect
            and not in_conflict_zone
            and not vehicle_in_restricted
            and not head_on_approach
            and effective_dcpa_px > self.proximity_high_px * 0.70
        ):
            return None

        # Stationary vulnerable road user / parked two-wheeler guard beside passing traffic
        if (
            (primary.stable_class in PEDESTRIAN_CLASSES or primary.stable_class in TWO_WHEELER_CLASSES)
            and not p_moving
            and not paths_intersect
            and not in_conflict_zone
            and not vehicle_in_crossing
            and not vehicle_in_restricted
        ):
            if not s_moving:
                return None
            if not is_approaching or effective_dcpa_px > self.proximity_high_px * 0.70:
                return None
            risk_level = (
                "MEDIUM"
                if (
                    tcpa_sec is not None
                    and tcpa_sec <= self.ttc_medium_sec
                    and effective_dcpa_px <= self.proximity_high_px * 0.45
                )
                else "LOW"
            )
        elif (
            vehicle_in_restricted
            or (vehicle_in_crossing and "pedestrian_crossing" in p_zone_types and is_approaching)
            or (
                pedestrian_crossing_behavior
                and tcpa_sec is not None
                and tcpa_sec <= self.ttc_high_sec
                and effective_dcpa_px <= self.proximity_medium_px
            )
            or (
                is_approaching
                and tcpa_sec is not None
                and tcpa_sec <= self.ttc_high_sec
                and (effective_dcpa_px <= self.proximity_high_px or paths_intersect)
            )
            or (
                is_approaching
                and paths_intersect
                and effective_dcpa_px <= self.proximity_high_px
                and (p_moving and s_moving)
            )
        ):
            # If the approaching vehicle is genuinely decelerating with moderate TCPA (> 1.4s), downgrade HIGH -> MEDIUM
            if (
                braking_detected
                and not vehicle_in_restricted
                and tcpa_sec is not None
                and tcpa_sec > 1.4
                and edge_distance_px > 25.0
            ):
                risk_level = "MEDIUM"
            else:
                risk_level = "HIGH"
        elif (
            is_approaching
            and (
                paths_intersect
                or pedestrian_crossing_behavior
                or in_conflict_zone
                or (sudden_motion and distance_px <= self.proximity_medium_px)
                or (
                    tcpa_sec is not None
                    and tcpa_sec <= self.ttc_medium_sec
                    and effective_dcpa_px <= self.proximity_medium_px
                )
                or (distance_px <= self.proximity_medium_px and effective_dcpa_px < distance_px)
            )
        ):
            risk_level = "MEDIUM"
        elif distance_px <= self.proximity_medium_px * 1.45 and (p_moving or s_moving):
            risk_level = "LOW"
        else:
            return None

        risk_score = self._compute_risk_score(
            distance_px=distance_px,
            dcpa_px=effective_dcpa_px,
            tcpa_sec=tcpa_sec,
            is_approaching=is_approaching,
            paths_intersect=paths_intersect,
            in_conflict_zone=in_conflict_zone,
            vehicle_in_crossing=vehicle_in_crossing or pedestrian_crossing_behavior,
            vehicle_in_restricted=vehicle_in_restricted,
            sudden_motion=accelerating_into_conflict or sudden_motion,
        )

        p_label = f"{primary.stable_class.title()} #{primary.track_id}"
        s_label = f"{secondary.stable_class.title()} #{secondary.track_id}"

        if vehicle_in_restricted:
            incident_type = "Restricted Zone Vehicle Intrusion"
        elif vehicle_in_crossing or pedestrian_crossing_behavior:
            incident_type = "Pedestrian Crossing Conflict" if pedestrian_crossing_behavior else "Vehicle Entering Pedestrian Crossing"
        elif head_on_approach and risk_level in {"HIGH", "MEDIUM"}:
            incident_type = "Head-On Approach Conflict"
        elif secondary.stable_class in TWO_WHEELER_CLASSES and risk_level == "HIGH":
            incident_type = "Dangerous Two-Wheeler Approach"
        elif primary.stable_class in TWO_WHEELER_CLASSES and secondary.stable_class in FOUR_WHEELER_CLASSES:
            incident_type = "Two-Wheeler & Vehicle Trajectory Conflict"
        elif paths_intersect or in_conflict_zone:
            incident_type = "Intersection Trajectory Conflict"
        else:
            incident_type = f"{primary.stable_class.title()}-{secondary.stable_class.title()} Proximity Risk"

        # Optional real-world metric calibration
        is_calibrated = self.calibrator.is_calibrated
        dist_m = self.calibrator.distance_meters((p_pt.x, p_pt.y), (s_pt.x, s_pt.y)) if is_calibrated else None
        dcpa_m = self.calibrator.distance_meters(dcpa_point_p, dcpa_point_s) if is_calibrated else None
        p_kmh = (
            self.calibrator.speed_kmh(
                (primary.points[0].x, primary.points[0].y),
                (p_pt.x, p_pt.y),
                max(1e-4, p_pt.timestamp_sec - primary.points[0].timestamp_sec),
            )
            if is_calibrated and len(primary.points) >= 2
            else None
        )
        s_kmh = (
            self.calibrator.speed_kmh(
                (secondary.points[0].x, secondary.points[0].y),
                (s_pt.x, s_pt.y),
                max(1e-4, s_pt.timestamp_sec - secondary.points[0].timestamp_sec),
            )
            if is_calibrated and len(secondary.points) >= 2
            else None
        )

        tcpa_phrase = f"TCPA {tcpa_sec:.2f}s" if tcpa_sec is not None else "no TCPA convergence within horizon"
        sep_phrase = f"{dcpa_m:.2f} m" if dcpa_m is not None else f"{dcpa_px:.1f} px"
        if risk_level == "HIGH":
            explanation = (
                f"{s_label} and {p_label} have {'intersecting' if paths_intersect else 'converging'} "
                f"predicted paths with short {tcpa_phrase} and predicted separation {sep_phrase}."
            )
        elif risk_level == "MEDIUM":
            explanation = (
                f"{s_label} is approaching {p_label} with decreasing predicted separation "
                f"({sep_phrase}, {tcpa_phrase})."
            )
        else:
            explanation = (
                f"Objects {s_label} and {p_label} detected nearby ({sep_phrase}), "
                "with no severe trajectory conflict predicted."
            )

        if is_calibrated:
            explanation += f" [Calibrated ({self.calibrator.method}); estimate only, not safety-certified.]"
        else:
            explanation += " [Uncalibrated image-space estimate; not real-world km/h or validated collision prediction.]"

        avg_conf = round((p_pt.confidence + s_pt.confidence) / 2.0, 4)
        zone_names = sorted({z["name"] for z in (p_zones + s_zones) if z.get("name")})
        conflict_x = round((dcpa_point_p[0] + dcpa_point_s[0]) / 2.0, 1)
        conflict_y = round((dcpa_point_p[1] + dcpa_point_s[1]) / 2.0, 1)

        evidence = {
            "calibrated": is_calibrated,
            "calibration_method": self.calibrator.method if is_calibrated else "none",
            "measurement_unit": "meters_and_kmh" if is_calibrated else "image_pixels_and_seconds",
            "warning": (
                "Calibrated ground-plane estimate."
                if is_calibrated
                else "Uncalibrated image-coordinate estimate; not real-world speed or confirmed collision."
            ),
            "risk_score": risk_score,
            "distance_px": round(distance_px, 2),
            "min_predicted_gap_px": round(dcpa_px, 2),
            "effective_dcpa_px": round(effective_dcpa_px, 2),
            "edge_distance_px": round(edge_distance_px, 2),
            "edge_dcpa_px": round(edge_dcpa_px, 2),
            "relative_speed_px_per_sec": round(math.sqrt(rel_speed_sq), 2),
            "closing_speed_px_per_sec": round(closing_speed, 2),
            "cos_heading": round(cos_heading, 3),
            "pedestrian_crossing_behavior": pedestrian_crossing_behavior,
            "braking_detected": braking_detected,
            "distance_m": dist_m,
            "dcpa_m": dcpa_m,
            "tcpa_sec": tcpa_sec,
            "is_approaching": is_approaching,
            "paths_intersect": paths_intersect,
            "pedestrian_moving": p_moving,
            "sudden_motion_detected": sudden_motion,
            "primary_direction": primary.movement_direction(),
            "secondary_direction": secondary.movement_direction(),
            "primary_acceleration_px_s2": p_accel,
            "secondary_acceleration_px_s2": s_accel,
            "zones_triggered": zone_names,
            "predicted_conflict_point": {"x": conflict_x, "y": conflict_y},
            "pedestrian_velocity_px_per_sec": {"vx": pvx, "vy": pvy, "speed": p_speed},
            "vehicle_velocity_px_per_sec": {"vx": svx, "vy": svy, "speed": s_speed},
            "pedestrian_speed_kmh": p_kmh,
            "vehicle_speed_kmh": s_kmh,
            "pedestrian_trajectory": [
                {"x": p.x, "y": p.y, "t": round(p.timestamp_sec, 2)} for p in primary.points
            ],
            "vehicle_trajectory": [
                {"x": p.x, "y": p.y, "t": round(p.timestamp_sec, 2)} for p in secondary.points
            ],
            "pedestrian_bbox": p_pt.bounding_box,
            "vehicle_bbox": s_pt.bounding_box,
        }

        return RiskAssessment(
            pedestrian_track_id=primary.track_id,
            vehicle_track_id=secondary.track_id,
            pedestrian_class=primary.stable_class,
            vehicle_class=secondary.stable_class,
            incident_type=incident_type,
            risk_level=risk_level,
            risk_score=risk_score,
            confidence=avg_conf,
            distance_px=round(distance_px, 2),
            min_predicted_gap_px=round(dcpa_px, 2),
            time_to_conflict_sec=tcpa_sec,
            is_approaching=is_approaching,
            explanation=explanation,
            evidence=evidence,
        )

    def evaluate_tracks(self, active_tracks: List[TrackState]) -> List[RiskAssessment]:
        all_pedestrians = [t for t in active_tracks if t.stable_class in PEDESTRIAN_CLASSES]
        two_wheelers = [t for t in active_tracks if t.stable_class in TWO_WHEELER_CLASSES]
        four_wheelers = [t for t in active_tracks if t.stable_class in FOUR_WHEELER_CLASSES]
        all_vehicles = [t for t in active_tracks if t.stable_class in VEHICLE_CLASSES]

        # Exclude riders seated on motorcycles/bicycles from being evaluated as independent
        # crossing pedestrians against other vehicles (their motion is already represented by the bike).
        mounted_rider_ids = {
            ped.track_id
            for ped in all_pedestrians
            if any(self._is_motorcycle_rider(ped, tw) for tw in two_wheelers)
        }
        pedestrians = [p for p in all_pedestrians if p.track_id not in mounted_rider_ids]

        assessments: List[RiskAssessment] = []
        seen_pairs = set()

        # 1. Pedestrian vs any vehicle (including motorcycles & bicycles)
        for ped in pedestrians:
            for veh in all_vehicles:
                key = (ped.track_id, veh.track_id)
                if key in seen_pairs:
                    continue
                seen_pairs.add(key)
                result = self.evaluate_pair(ped, veh)
                if result is not None:
                    assessments.append(result)

        # 2. Motorcycle / bicycle vs four-wheeler interactions
        for tw in two_wheelers:
            for fw in four_wheelers:
                key = (tw.track_id, fw.track_id)
                if key in seen_pairs:
                    continue
                seen_pairs.add(key)
                result = self.evaluate_pair(tw, fw)
                if result is not None:
                    assessments.append(result)

        # 3. Four-wheeler vs four-wheeler interactions (e.g., car-vs-car / intersection conflict)
        for i in range(len(four_wheelers)):
            for j in range(i + 1, len(four_wheelers)):
                fw_a = four_wheelers[i]
                fw_b = four_wheelers[j]
                key = (min(fw_a.track_id, fw_b.track_id), max(fw_a.track_id, fw_b.track_id))
                if key in seen_pairs:
                    continue
                seen_pairs.add(key)
                result = self.evaluate_pair(fw_a, fw_b)
                if result is not None:
                    assessments.append(result)

        # 4. Two-wheeler vs two-wheeler interactions (excluding parallel flow handled inside evaluate_pair)
        for i in range(len(two_wheelers)):
            for j in range(i + 1, len(two_wheelers)):
                tw_a = two_wheelers[i]
                tw_b = two_wheelers[j]
                key = (min(tw_a.track_id, tw_b.track_id), max(tw_a.track_id, tw_b.track_id))
                if key in seen_pairs:
                    continue
                seen_pairs.add(key)
                result = self.evaluate_pair(tw_a, tw_b)
                if result is not None:
                    assessments.append(result)

        return assessments
