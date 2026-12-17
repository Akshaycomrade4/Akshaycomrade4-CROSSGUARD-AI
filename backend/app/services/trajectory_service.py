from typing import Any, Dict, List
from app.ai.tracker import ByteTrackTrajectoryStore


class TrajectoryService:
    """Summarizes tracked object paths and uncalibrated image-space velocities."""

    def summarize_trajectories(
        self,
        store: ByteTrackTrajectoryStore,
        max_tracks: int = 40,
    ) -> List[Dict[str, Any]]:
        summaries: List[Dict[str, Any]] = []
        # Sort by most observations first so meaningful tracks appear at the top
        ordered = sorted(
            store.tracks.values(),
            key=lambda tr: tr.total_observations,
            reverse=True,
        )
        for track in ordered[:max_tracks]:
            vx, vy, speed = track.estimate_image_velocity()
            summaries.append(
                {
                    "track_id": track.track_id,
                    "object_class": track.stable_class,
                    "avg_confidence": track.avg_confidence,
                    "direction": track.movement_direction(),
                    "points_count": len(track.points),
                    "total_observations": track.total_observations,
                    "tracking_duration_sec": track.tracking_duration_sec,
                    "sudden_change_detected": track.sudden_change_detected,
                    "acceleration_px_per_sec2": track.estimate_acceleration_px_per_sec2(),
                    "velocity_px_per_sec": {"vx": vx, "vy": vy, "speed": speed},
                    "avg_speed_px": track.avg_speed_px,
                    "max_speed_px": round(track.max_speed_px, 2),
                    "calibrated": False,
                    "recent_points": [
                        {"x": p.x, "y": p.y, "t": round(p.timestamp_sec, 2)}
                        for p in list(track.points)[-10:]
                    ],
                }
            )
        return summaries
