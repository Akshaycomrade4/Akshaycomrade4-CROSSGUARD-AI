from typing import Dict, List, Optional, Tuple
from app.ai.collision_predictor import CollisionPredictor, RiskAssessment
from app.ai.tracker import TrackState


RISK_RANK = {"LOW": 1, "MEDIUM": 2, "HIGH": 3}


class RiskService:
    """
    Evaluates active tracks with temporal persistence, hysteresis, and duplicate
    alert suppression for continuing pedestrian/two-wheeler interactions.
    """

    def __init__(
        self,
        predictor: Optional[CollisionPredictor] = None,
        cooldown_sec: float = 3.5,
        persistence_required: int = 1,
    ) -> None:
        self.predictor = predictor or CollisionPredictor()
        self.cooldown_sec = cooldown_sec
        self.persistence_required = max(1, int(persistence_required))
        self._last_reported: Dict[Tuple[int, int], Tuple[float, str, str]] = {}
        self._pair_streaks: Dict[Tuple[int, int], Tuple[str, int]] = {}

    def evaluate_frame_risks(
        self,
        active_tracks: List[TrackState],
        video_time_sec: float,
    ) -> List[RiskAssessment]:
        raw_assessments = self.predictor.evaluate_tracks(active_tracks)
        filtered: List[RiskAssessment] = []
        current_keys = set()

        for item in raw_assessments:
            pair_key = (item.pedestrian_track_id, item.vehicle_track_id)
            current_keys.add(pair_key)

            # Temporal persistence tracking for MEDIUM/HIGH stability
            prev_level_s, prev_count = self._pair_streaks.get(pair_key, (item.risk_level, 0))
            if prev_level_s == item.risk_level:
                streak = prev_count + 1
            else:
                streak = 1
            self._pair_streaks[pair_key] = (item.risk_level, streak)

            # Allow immediate escalation on acute HIGH (TCPA <= 1.0s or restricted zone),
            # otherwise require persistence_required consecutive evaluations
            acute_high = item.risk_level == "HIGH" and (
                (item.time_to_conflict_sec is not None and item.time_to_conflict_sec <= 1.0)
                or "Restricted Zone" in item.incident_type
            )
            if not acute_high and streak < self.persistence_required:
                continue

            prev = self._last_reported.get(pair_key)
            if prev is not None:
                prev_time, prev_level, prev_type = prev
                within_cooldown = (video_time_sec - prev_time) < self.cooldown_sec
                same_or_lower_severity = RISK_RANK.get(item.risk_level, 0) <= RISK_RANK.get(prev_level, 0)
                same_type = item.incident_type == prev_type
                if (within_cooldown and same_or_lower_severity) or (
                    same_or_lower_severity
                    and same_type
                    and (video_time_sec - prev_time) < self.cooldown_sec * 2.0
                ):
                    continue

            self._last_reported[pair_key] = (video_time_sec, item.risk_level, item.incident_type)
            filtered.append(item)

        # Clean up streaks for pairs no longer active (hysteresis reset)
        for stale_key in [k for k in self._pair_streaks if k not in current_keys]:
            self._pair_streaks.pop(stale_key, None)

        return filtered
