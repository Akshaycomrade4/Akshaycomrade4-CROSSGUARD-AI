import math
from typing import Any, Dict, List, Optional, Tuple
import cv2
import numpy as np


class CameraCalibrator:
    """
    Per-camera calibration helper supporting:
    1. 4-point planar homography (normalized/pixel image points -> ground-plane meters)
    2. Uniform pixels_per_meter scale approximation
    When no valid calibration is configured, `is_calibrated` is False and all
    measurements stay explicitly in image pixels (never fabricated km/h).
    """

    def __init__(
        self,
        calibration_data: Optional[Dict[str, Any]] = None,
        frame_width: int = 1,
        frame_height: int = 1,
    ) -> None:
        self.raw = calibration_data or {}
        self.frame_width = max(1, int(frame_width))
        self.frame_height = max(1, int(frame_height))
        self.method: str = str(self.raw.get("method") or "none")
        self.enabled: bool = bool(self.raw.get("enabled", False))
        self.pixels_per_meter: Optional[float] = None
        self._homography_matrix: Optional[np.ndarray] = None

        if self.enabled:
            self._initialize()

    @property
    def is_calibrated(self) -> bool:
        return self.enabled and (
            self._homography_matrix is not None or self.pixels_per_meter is not None
        )

    def _initialize(self) -> None:
        if self.method == "homography_4pt":
            img_pts = self.raw.get("image_points") or []
            world_pts = self.raw.get("world_points_m") or []
            if len(img_pts) == 4 and len(world_pts) == 4:
                src = np.array(
                    [
                        [
                            float(p["x"]) * (self.frame_width if float(p["x"]) <= 1.0 else 1.0),
                            float(p["y"]) * (self.frame_height if float(p["y"]) <= 1.0 else 1.0),
                        ]
                        for p in img_pts
                    ],
                    dtype=np.float32,
                )
                dst = np.array(
                    [[float(p["x"]), float(p["y"])] for p in world_pts],
                    dtype=np.float32,
                )
                self._homography_matrix = cv2.getPerspectiveTransform(src, dst)
        elif self.method == "pixels_per_meter":
            ppm = float(self.raw.get("pixels_per_meter") or 0.0)
            if ppm > 0.0:
                self.pixels_per_meter = ppm

    def image_to_ground_meters(self, x_px: float, y_px: float) -> Optional[Tuple[float, float]]:
        if not self.is_calibrated:
            return None
        if self._homography_matrix is not None:
            pt = np.array([[[float(x_px), float(y_px)]]], dtype=np.float32)
            transformed = cv2.perspectiveTransform(pt, self._homography_matrix)
            return (float(transformed[0][0][0]), float(transformed[0][0][1]))
        if self.pixels_per_meter is not None:
            return (float(x_px) / self.pixels_per_meter, float(y_px) / self.pixels_per_meter)
        return None

    def distance_meters(
        self,
        p1: Tuple[float, float],
        p2: Tuple[float, float],
    ) -> Optional[float]:
        g1 = self.image_to_ground_meters(p1[0], p1[1])
        g2 = self.image_to_ground_meters(p2[0], p2[1])
        if g1 is None or g2 is None:
            return None
        return round(math.hypot(g2[0] - g1[0], g2[1] - g1[1]), 2)

    def speed_kmh(
        self,
        p_start: Tuple[float, float],
        p_end: Tuple[float, float],
        dt_sec: float,
    ) -> Optional[float]:
        if dt_sec <= 1e-4:
            return None
        dist_m = self.distance_meters(p_start, p_end)
        if dist_m is None:
            return None
        mps = dist_m / dt_sec
        return round(mps * 3.6, 2)
