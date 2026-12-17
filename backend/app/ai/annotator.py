from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
import cv2
import numpy as np

from app.ai.detector import FrameDetection
from app.ai.tracker import ByteTrackTrajectoryStore

# BGR colors matching frontend RealDetectionOverlay.jsx palette
CLASS_BGR_COLORS: Dict[str, Tuple[int, int, int]] = {
    "car": (94, 197, 34),           # Green  #22C55E
    "motorcycle": (22, 115, 249),   # Orange #F97316
    "bus": (246, 130, 59),          # Blue   #3B82F6
    "truck": (247, 85, 168),        # Purple #A855F7
    "person": (238, 211, 34),       # Cyan   #22D3EE
    "bicycle": (153, 72, 236),      # Pink   #EC4899
    "auto_rickshaw": (8, 179, 234), # Amber  #EAB308
    "e_rickshaw": (8, 179, 234),    # Amber  #EAB308
    "unknown_vehicle": (184, 163, 148), # Slate #94A3B8
}

RISK_BGR_COLORS: Dict[str, Tuple[int, int, int]] = {
    "HIGH": (68, 68, 239),     # Red   #EF4444
    "MEDIUM": (8, 179, 234),   # Amber #EAB308
    "LOW": (94, 197, 34),      # Green #22C55E
}


def create_browser_video_writer(
    output_path: Path,
    fps: float,
    width: int,
    height: int,
) -> Tuple[Optional[cv2.VideoWriter], str]:
    """
    Create an OpenCV VideoWriter prioritizing browser-playable H.264 (avc1) via Windows
    Media Foundation (CAP_MSMF), falling back cleanly to mp4v if unavailable.
    """
    output_path.parent.mkdir(parents=True, exist_ok=True)
    safe_fps = float(fps) if fps and fps > 0 else 25.0
    size = (max(1, int(width)), max(1, int(height)))

    candidates = [
        (cv2.CAP_MSMF, "H264", "avc1"),
        (cv2.CAP_ANY, "avc1", "avc1"),
        (cv2.CAP_ANY, "mp4v", "mp4v"),
    ]
    for api_pref, fourcc_str, codec_label in candidates:
        try:
            fourcc = cv2.VideoWriter_fourcc(*fourcc_str)
            if api_pref == cv2.CAP_ANY:
                writer = cv2.VideoWriter(str(output_path), fourcc, safe_fps, size)
            else:
                writer = cv2.VideoWriter(str(output_path), api_pref, fourcc, safe_fps, size)
            if writer is not None and writer.isOpened():
                return writer, codec_label
            if writer is not None:
                writer.release()
        except Exception:
            continue

    return None, "none"


def draw_camera_zones(
    frame: np.ndarray,
    zones: List[Dict[str, Any]],
) -> None:
    if not zones:
        return
    h, w = frame.shape[:2]
    for zone in zones:
        pts = zone.get("points") or []
        ztype = str(zone.get("type") or "")
        if ztype == "counting_line" and len(pts) >= 2:
            p1 = (int(float(pts[0]["x"]) * w), int(float(pts[0]["y"]) * h))
            p2 = (int(float(pts[1]["x"]) * w), int(float(pts[1]["y"]) * h))
            cv2.line(frame, p1, p2, (94, 197, 34), 2, cv2.LINE_AA)
        elif len(pts) >= 3:
            poly = np.array(
                [[int(float(p["x"]) * w), int(float(p["y"]) * h)] for p in pts],
                dtype=np.int32,
            )
            color = (
                (68, 68, 239)
                if ztype == "conflict_zone"
                else (238, 211, 34)
                if ztype == "pedestrian_crossing"
                else (8, 179, 234)
                if ztype == "warning_zone"
                else (246, 130, 59)
            )
            cv2.polylines(frame, [poly], isClosed=True, color=color, thickness=1, lineType=cv2.LINE_AA)


def render_annotated_frame(
    frame: np.ndarray,
    detections: List[FrameDetection],
    store: ByteTrackTrajectoryStore,
    track_risk_map: Dict[int, str],
    video_time_sec: float,
    camera_zones: Optional[List[Dict[str, Any]]] = None,
    active_risk_banner: Optional[str] = None,
) -> np.ndarray:
    """
    Render real YOLO11 detections, persistent ByteTrack IDs, trajectories,
    movement direction, risk indicators, and a consistent color legend onto a frame copy.
    """
    canvas = frame.copy()
    h, w = canvas.shape[:2]

    if camera_zones:
        draw_camera_zones(canvas, camera_zones)

    font_scale = max(0.38, min(0.55, w / 1600.0))
    thickness = 1 if w < 500 else 2

    # 1. Draw fading trajectory lines for currently visible tracks
    for det in detections:
        if det.track_id is None:
            continue
        track = store.tracks.get(det.track_id)
        if track is None or len(track.points) < 2:
            continue
        color = CLASS_BGR_COLORS.get(det.object_class, (180, 180, 180))
        pts = list(track.points)[-20:]
        for i in range(1, len(pts)):
            p0 = (int(pts[i - 1].x), int(pts[i - 1].bounding_box[3] * 0.85 + pts[i - 1].bounding_box[1] * 0.15))
            p1 = (int(pts[i].x), int(pts[i].bounding_box[3] * 0.85 + pts[i].bounding_box[1] * 0.15))
            cv2.line(canvas, p0, p1, (15, 23, 42), thickness + 2, cv2.LINE_AA)
            cv2.line(canvas, p0, p1, color, max(1, thickness), cv2.LINE_AA)

    # 2. Draw class-colored bounding boxes, labels, confidence %, direction, and risk pill
    for det in detections:
        x1, y1, x2, y2 = [int(round(v)) for v in det.bounding_box]
        x1, y1 = max(0, x1), max(0, y1)
        x2, y2 = min(w - 1, x2), min(h - 1, y2)
        color = CLASS_BGR_COLORS.get(det.object_class, (180, 180, 180))

        cv2.rectangle(canvas, (x1, y1), (x2, y2), (10, 15, 30), thickness + 2)
        cv2.rectangle(canvas, (x1, y1), (x2, y2), color, thickness)

        track = store.tracks.get(det.track_id) if det.track_id is not None else None
        direction = track.movement_direction() if track else "STATIONARY"
        dir_suffix = f" {direction}" if direction != "STATIONARY" else ""
        tid_part = f" #{det.track_id}" if det.track_id is not None else ""
        cls_label = det.object_class.upper().replace("_", "-")
        label = f"{cls_label}{tid_part} {int(round(det.confidence * 100))}%{dir_suffix}"

        (tw, th), baseline = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, font_scale, 1)
        pill_y1 = max(0, y1 - th - 8) if y1 >= th + 10 else min(h - th - 8, y1 + 2)
        pill_x2 = min(w - 1, x1 + tw + 8)
        cv2.rectangle(canvas, (x1, pill_y1), (pill_x2, pill_y1 + th + 6), (15, 23, 42), -1)
        cv2.rectangle(canvas, (x1, pill_y1), (pill_x2, pill_y1 + th + 6), color, 1)
        cv2.putText(
            canvas,
            label,
            (x1 + 4, pill_y1 + th + 2),
            cv2.FONT_HERSHEY_SIMPLEX,
            font_scale,
            (248, 250, 252),
            1,
            cv2.LINE_AA,
        )

        risk_lvl = track_risk_map.get(det.track_id) if det.track_id is not None else None
        if risk_lvl and risk_lvl in RISK_BGR_COLORS:
            r_col = RISK_BGR_COLORS[risk_lvl]
            rx1 = min(w - 60, pill_x2 + 3)
            (rw, _), _ = cv2.getTextSize(risk_lvl, cv2.FONT_HERSHEY_SIMPLEX, font_scale, 1)
            cv2.rectangle(canvas, (rx1, pill_y1), (min(w - 1, rx1 + rw + 8), pill_y1 + th + 6), r_col, -1)
            cv2.putText(
                canvas,
                risk_lvl,
                (rx1 + 4, pill_y1 + th + 2),
                cv2.FONT_HERSHEY_SIMPLEX,
                font_scale,
                (255, 255, 255),
                1,
                cv2.LINE_AA,
            )

    # 3. Top HUD bar + consistent class color legend
    hud_h = 26 if w < 500 else 30
    overlay_bar = canvas.copy()
    cv2.rectangle(overlay_bar, (0, 0), (w, hud_h), (10, 17, 32), -1)
    cv2.addWeighted(overlay_bar, 0.78, canvas, 0.22, 0, canvas)

    hud_text = (
        f"CROSSGUARD AI | t={video_time_sec:.2f}s | Visible:{len(detections)} | Unique:{len(store.tracks)}"
    )
    if active_risk_banner:
        hud_text += f" | ALERT:{active_risk_banner}"
    cv2.putText(
        canvas,
        hud_text,
        (8, hud_h - 8),
        cv2.FONT_HERSHEY_SIMPLEX,
        max(0.35, font_scale * 0.92),
        (226, 232, 240),
        1,
        cv2.LINE_AA,
    )

    # Bottom compact legend
    legend_items = [
        ("Car", CLASS_BGR_COLORS["car"]),
        ("Moto", CLASS_BGR_COLORS["motorcycle"]),
        ("Bus", CLASS_BGR_COLORS["bus"]),
        ("Truck", CLASS_BGR_COLORS["truck"]),
        ("Ped", CLASS_BGR_COLORS["person"]),
    ]
    lx = 8
    ly = h - 10
    for name, bgr in legend_items:
        if lx + 65 > w:
            break
        cv2.rectangle(canvas, (lx, ly - 9), (lx + 9, ly), bgr, -1)
        cv2.putText(
            canvas,
            name,
            (lx + 12, ly),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.35,
            (241, 245, 249),
            1,
            cv2.LINE_AA,
        )
        lx += 54

    return canvas
