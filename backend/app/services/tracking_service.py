from typing import Any, Dict, List, Optional

from app.ai.detector import FrameDetection
from app.ai.tracker import ByteTrackTrajectoryStore, TrackState, VirtualCountingLine


def build_counting_lines_from_zones(zones: Optional[List[Dict[str, Any]]]) -> List[VirtualCountingLine]:
    """
    Build VirtualCountingLine instances from configured camera zones (`type == 'counting_line'`).
    Falls back to a standard mid-frame virtual counting line when none are configured.
    """
    lines: List[VirtualCountingLine] = []
    if zones:
        for zone in zones:
            if zone.get("type") != "counting_line":
                continue
            pts = zone.get("points") or []
            if len(pts) < 2:
                continue
            p1 = (float(pts[0]["x"]), float(pts[0]["y"]))
            p2 = (float(pts[1]["x"]), float(pts[1]["y"]))
            lines.append(
                VirtualCountingLine(
                    id=str(zone.get("id") or f"line-{len(lines) + 1}"),
                    name=str(zone.get("name") or f"Counting Line #{len(lines) + 1}"),
                    p1=p1,
                    p2=p2,
                    intended_direction=str(zone.get("intended_direction") or "both"),
                    inbound_label=str(zone.get("inbound_label") or "Inbound"),
                    outbound_label=str(zone.get("outbound_label") or "Outbound"),
                )
            )

    if not lines:
        lines.append(
            VirtualCountingLine(
                id="default-midline",
                name="Default Mid-Frame Counting Line",
                p1=(0.05, 0.55),
                p2=(0.95, 0.55),
                intended_direction="both",
                inbound_label="Downward / Approaching",
                outbound_label="Upward / Receding",
            )
        )

    return lines


class TrackingService:
    """Creates and manages per-video ByteTrack trajectory stores and virtual counting lines."""

    def create_store(
        self,
        history_len: Optional[int] = None,
        zones: Optional[List[Dict[str, Any]]] = None,
        frame_width: int = 1,
        frame_height: int = 1,
    ) -> ByteTrackTrajectoryStore:
        lines = build_counting_lines_from_zones(zones)
        return ByteTrackTrajectoryStore(
            history_len=history_len,
            counting_lines=lines,
            frame_width=frame_width,
            frame_height=frame_height,
        )

    def update_tracks(
        self,
        store: ByteTrackTrajectoryStore,
        detections: List[FrameDetection],
        frame_index: int,
        timestamp_sec: float,
    ) -> Dict[int, TrackState]:
        return store.update(detections=detections, frame_index=frame_index, timestamp_sec=timestamp_sec)

    def get_active_tracks(
        self,
        store: ByteTrackTrajectoryStore,
        current_frame: int,
        max_stale_frames: Optional[int] = None,
    ) -> List[TrackState]:
        return store.active_tracks(current_frame=current_frame, max_stale_frames=max_stale_frames)
