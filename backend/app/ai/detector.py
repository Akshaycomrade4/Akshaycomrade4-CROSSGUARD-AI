from dataclasses import dataclass
from pathlib import Path
from threading import Lock
import time
from typing import Any, Dict, List, Optional, Tuple
import cv2
import numpy as np

from app.config import settings

CANONICAL_CLASS_ALIASES: Dict[str, str] = {
    "person": "person",
    "pedestrian": "person",
    "bicycle": "bicycle",
    "cycle": "bicycle",
    "car": "car",
    "motorcycle": "motorcycle",
    "motorbike": "motorcycle",
    "scooter": "motorcycle",
    "two_wheeler": "motorcycle",
    "two-wheeler": "motorcycle",
    "bus": "bus",
    "truck": "truck",
    "auto_rickshaw": "auto_rickshaw",
    "auto-rickshaw": "auto_rickshaw",
    "autorickshaw": "auto_rickshaw",
    "e_rickshaw": "e_rickshaw",
    "e-rickshaw": "e_rickshaw",
    "erickshaw": "e_rickshaw",
}

ALL_SUPPORTED_CANONICAL_CLASSES = (
    "person",
    "bicycle",
    "motorcycle",
    "car",
    "bus",
    "truck",
    "auto_rickshaw",
    "e_rickshaw",
    "unknown_vehicle",
)

TARGET_COCO_CLASSES = {
    0: "person",
    1: "bicycle",
    2: "car",
    3: "motorcycle",
    5: "bus",
    7: "truck",
}


class ModelUnavailableError(RuntimeError):
    """Raised when YOLO11 weights or Ultralytics runtime cannot be loaded."""


@dataclass
class FrameDetection:
    object_class: str
    coco_class_id: int
    confidence: float
    bounding_box: List[float]  # [x1, y1, x2, y2] in original frame pixels
    center: Tuple[float, float]
    track_id: Optional[int] = None
    raw_class: Optional[str] = None
    classification_verified: bool = True


_MODEL_CACHE: Dict[str, Any] = {}
_MODEL_CACHE_LOCK = Lock()
_BYTETRACK_YAML_CACHE: Optional[Tuple[Tuple[float, float, float, int, float], str]] = None


def build_bytetrack_yaml() -> str:
    """
    Persist a configurable ByteTrack YAML file driven by Settings so
    track_buffer, match_thresh, and activation thresholds are tuned for CPU frame skipping.
    Cached in memory so per-frame inference avoids redundant disk writes.
    """
    global _BYTETRACK_YAML_CACHE
    sig = (
        settings.BYTETRACK_TRACK_HIGH_THRESH,
        settings.BYTETRACK_TRACK_LOW_THRESH,
        settings.BYTETRACK_NEW_TRACK_THRESH,
        settings.BYTETRACK_TRACK_BUFFER,
        settings.BYTETRACK_MATCH_THRESH,
    )
    out_path = Path(settings.PROCESSED_DIR) / "crossguard_bytetrack.yaml"
    if _BYTETRACK_YAML_CACHE is not None and _BYTETRACK_YAML_CACHE[0] == sig and out_path.is_file():
        return _BYTETRACK_YAML_CACHE[1]

    settings.ensure_directories()
    yaml_content = (
        "tracker_type: bytetrack\n"
        f"track_high_thresh: {settings.BYTETRACK_TRACK_HIGH_THRESH}\n"
        f"track_low_thresh: {settings.BYTETRACK_TRACK_LOW_THRESH}\n"
        f"new_track_thresh: {settings.BYTETRACK_NEW_TRACK_THRESH}\n"
        f"track_buffer: {settings.BYTETRACK_TRACK_BUFFER}\n"
        f"match_thresh: {settings.BYTETRACK_MATCH_THRESH}\n"
        "fuse_score: true\n"
    )
    out_path.write_text(yaml_content, encoding="utf-8")
    _BYTETRACK_YAML_CACHE = (sig, str(out_path))
    return str(out_path)


def _box_iou(a: List[float], b: List[float]) -> float:
    ix1, iy1 = max(a[0], b[0]), max(a[1], b[1])
    ix2, iy2 = min(a[2], b[2]), min(a[3], b[3])
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    if inter <= 0.0:
        return 0.0
    area_a = max(1e-6, (a[2] - a[0]) * (a[3] - a[1]))
    area_b = max(1e-6, (b[2] - b[0]) * (b[3] - b[1]))
    return inter / max(1e-6, area_a + area_b - inter)


_SAME_BODY_VEHICLE_CLASSES = {"car", "bus", "truck", "auto_rickshaw", "e_rickshaw", "unknown_vehicle"}
_SAME_BODY_TWO_WHEELER_CLASSES = {"motorcycle", "bicycle"}


def _resolve_inference_device() -> Optional[str]:
    mode = str(getattr(settings, "YOLO_DEVICE", "auto") or "auto").strip().lower()
    if mode == "cpu":
        return "cpu"
    if mode == "cuda":
        return "0"
    return None  # Let Ultralytics auto-select GPU if available, else CPU


class YOLO11Detector:
    """
    Extensible YOLO11 object detector & ByteTrack tracker wrapper.
    Supports baseline COCO road classes and automatically maps custom Indian traffic
    classes (auto_rickshaw, e_rickshaw) ONLY when present in the loaded model weights.
    """

    def __init__(
        self,
        model_path: Optional[str] = None,
        confidence_threshold: Optional[float] = None,
        iou_threshold: Optional[float] = None,
        imgsz: Optional[int] = None,
        max_det: Optional[int] = None,
        class_thresholds: Optional[Dict[str, float]] = None,
    ) -> None:
        self.model_path = model_path or settings.YOLO_MODEL_PATH
        self.confidence_threshold = (
            confidence_threshold
            if confidence_threshold is not None
            else settings.YOLO_CONFIDENCE_THRESHOLD
        )
        self.iou_threshold = (
            iou_threshold if iou_threshold is not None else settings.YOLO_IOU_THRESHOLD
        )
        self.imgsz = imgsz if imgsz is not None else settings.YOLO_IMGSZ
        self.max_det = max_det if max_det is not None else settings.YOLO_MAX_DET
        self.class_thresholds = class_thresholds or settings.class_confidence_map
        self._model: Any = None
        self._load_error: Optional[str] = None
        self._target_class_map: Dict[int, str] = dict(TARGET_COCO_CLASSES)
        self._custom_rickshaw_classes: List[str] = []

    @property
    def is_loaded(self) -> bool:
        return self._model is not None

    @property
    def load_error(self) -> Optional[str]:
        return self._load_error

    @property
    def custom_rickshaw_supported(self) -> bool:
        return len(self._custom_rickshaw_classes) > 0

    @property
    def supported_classes(self) -> List[str]:
        return sorted(set(self._target_class_map.values()))

    def _inspect_model_classes(self, model: Any) -> None:
        names_dict = getattr(model, "names", None)
        if not isinstance(names_dict, dict) or not names_dict:
            self._target_class_map = dict(TARGET_COCO_CLASSES)
            self._custom_rickshaw_classes = []
            return

        mapped: Dict[int, str] = {}
        custom_found: List[str] = []
        for cls_id, raw_name in names_dict.items():
            norm = str(raw_name).strip().lower().replace(" ", "_")
            canonical = CANONICAL_CLASS_ALIASES.get(norm)
            if canonical:
                mapped[int(cls_id)] = canonical
                if canonical in {"auto_rickshaw", "e_rickshaw"} and canonical not in custom_found:
                    custom_found.append(canonical)

        self._target_class_map = mapped if mapped else dict(TARGET_COCO_CLASSES)
        self._custom_rickshaw_classes = custom_found

    def load_model(self) -> Any:
        if self._model is not None:
            return self._model

        with _MODEL_CACHE_LOCK:
            cached = _MODEL_CACHE.get(self.model_path)
            if cached is not None:
                self._model = cached
                self._inspect_model_classes(cached)
                self._load_error = None
                return self._model

            try:
                import torch
                from ultralytics import YOLO

                if getattr(settings, "CPU_NUM_THREADS", 0) > 0:
                    torch.set_num_threads(int(settings.CPU_NUM_THREADS))
                    cv2.setNumThreads(int(settings.CPU_NUM_THREADS))

                self._ensure_tracker_compatibility()
                loaded = YOLO(self.model_path)
                _MODEL_CACHE[self.model_path] = loaded
                self._model = loaded
                self._inspect_model_classes(loaded)
                self._load_error = None
                return self._model
            except Exception as exc:
                self._load_error = f"Failed to load YOLO model '{self.model_path}': {exc}"
                raise ModelUnavailableError(self._load_error) from exc

    def reset_tracker_state(self) -> None:
        """Reset Ultralytics persistent tracker state between separate video jobs."""
        if self._model is None:
            return
        predictor = getattr(self._model, "predictor", None)
        if predictor is not None and hasattr(predictor, "trackers"):
            predictor.trackers = []

    @staticmethod
    def _ensure_tracker_compatibility() -> None:
        """
        Ultralytics ByteTrack prefers `lap`, whose compiled Cython extension may be blocked
        by Windows Application Control policies. If `lap` cannot load, force pure-NumPy
        `linear_sum_assignment` via `use_lap=False` in ultralytics matching.
        """
        try:
            import lap  # noqa: F401
        except Exception:
            try:
                import sys
                import types

                if "lap" not in sys.modules:
                    stub = types.ModuleType("lap")
                    stub.__version__ = "0.0.0-fallback"
                    sys.modules["lap"] = stub

                from ultralytics.trackers.utils import matching

                orig_linear_assignment = matching.linear_assignment

                def _linear_assignment_no_lap(cost_matrix, thresh, use_lap=True):
                    return orig_linear_assignment(cost_matrix, thresh, use_lap=False)

                matching.linear_assignment = _linear_assignment_no_lap
            except Exception:
                pass

    @staticmethod
    def preprocess_frame(frame: np.ndarray, enhance_contrast: bool = False) -> np.ndarray:
        if not enhance_contrast:
            return frame
        lab = cv2.cvtColor(frame, cv2.COLOR_BGR2LAB)
        l_ch, a_ch, b_ch = cv2.split(lab)
        clahe = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8))
        l_eq = clahe.apply(l_ch)
        merged = cv2.merge((l_eq, a_ch, b_ch))
        return cv2.cvtColor(merged, cv2.COLOR_LAB2BGR)

    def _effective_base_confidence(self, override: Optional[float]) -> float:
        if override is not None:
            return max(0.15, min(float(override), min(self.class_thresholds.values())))
        return min(self.confidence_threshold, min(self.class_thresholds.values()))

    def _passes_class_confidence(
        self,
        canonical_class: str,
        conf: float,
        override: Optional[float],
    ) -> bool:
        class_min = self.class_thresholds.get(canonical_class, self.confidence_threshold)
        if override is not None:
            if canonical_class in {"person", "bicycle", "motorcycle"}:
                class_min = min(class_min, max(0.18, float(override) * 0.75))
            else:
                class_min = max(class_min, float(override))
        return conf >= class_min

    def _parse_results(
        self,
        results: Any,
        conf_override: Optional[float] = None,
    ) -> List[FrameDetection]:
        detections: List[FrameDetection] = []
        if not results:
            return detections

        result = results[0]
        boxes = getattr(result, "boxes", None)
        if boxes is None or getattr(boxes, "xyxy", None) is None:
            return detections

        xyxy_list = boxes.xyxy.cpu().tolist()
        if not xyxy_list:
            return detections
        conf_list = boxes.conf.cpu().tolist()
        cls_list = boxes.cls.cpu().tolist()
        id_list = (
            boxes.id.cpu().tolist()
            if getattr(boxes, "id", None) is not None
            else [None] * len(xyxy_list)
        )

        orig_shape = getattr(result, "orig_shape", None)
        frame_h = float(orig_shape[0]) if orig_shape and len(orig_shape) >= 2 else 720.0
        frame_w = float(orig_shape[1]) if orig_shape and len(orig_shape) >= 2 else 1280.0
        frame_area = max(1.0, frame_h * frame_w)

        for xyxy, conf, cls_id, tid in zip(xyxy_list, conf_list, cls_list, id_list):
            int_cls = int(cls_id)
            raw_cls = self._target_class_map.get(int_cls)
            if raw_cls is None:
                continue

            conf_val = round(float(conf), 4)
            if not self._passes_class_confidence(raw_cls, conf_val, conf_override):
                continue

            x1, y1, x2, y2 = [round(float(v), 2) for v in xyxy]
            cx = round((x1 + x2) / 2.0, 2)
            cy = round((y1 + y2) / 2.0, 2)

            canonical_class = raw_cls
            verified = True
            # Standard COCO YOLO11n lacks auto_rickshaw/e_rickshaw and often misclassifies
            # compact, upright three-wheelers as 'truck' or 'bus'. Never guess auto_rickshaw;
            # instead mark ambiguous/compact heavy-vehicle detections as 'unknown_vehicle'.
            if not self.custom_rickshaw_supported and raw_cls in {"truck", "bus"}:
                bw = max(1.0, x2 - x1)
                bh = max(1.0, y2 - y1)
                aspect = bw / bh
                area_ratio = (bw * bh) / frame_area
                if conf_val < settings.CONF_VERIFIED_HEAVY_VEHICLE or (
                    conf_val < 0.68 and aspect <= 1.35 and area_ratio < 0.08
                ):
                    canonical_class = "unknown_vehicle"
                    verified = False

            detections.append(
                FrameDetection(
                    object_class=canonical_class,
                    coco_class_id=int_cls,
                    confidence=conf_val,
                    bounding_box=[x1, y1, x2, y2],
                    center=(cx, cy),
                    track_id=int(tid) if tid is not None else None,
                    raw_class=raw_cls,
                    classification_verified=verified,
                )
            )

        # Deduplicate duplicate multi-class predictions (e.g., overlapping car + bus/truck on same body
        # or motorcycle + bicycle on same two-wheeler) while strictly keeping person + motorcycle pairs intact.
        if len(detections) > 1:
            sorted_dets = sorted(detections, key=lambda d: d.confidence, reverse=True)
            kept: List[FrameDetection] = []
            for cand in sorted_dets:
                dup = False
                if cand.object_class in _SAME_BODY_VEHICLE_CLASSES:
                    for existing in kept:
                        if (
                            existing.object_class in _SAME_BODY_VEHICLE_CLASSES
                            and _box_iou(cand.bounding_box, existing.bounding_box) >= 0.62
                        ):
                            dup = True
                            break
                elif cand.object_class in _SAME_BODY_TWO_WHEELER_CLASSES:
                    for existing in kept:
                        if (
                            existing.object_class in _SAME_BODY_TWO_WHEELER_CLASSES
                            and _box_iou(cand.bounding_box, existing.bounding_box) >= 0.65
                        ):
                            dup = True
                            break
                if not dup:
                    kept.append(cand)
            detections = kept

        return detections

    def detect_frame(
        self,
        frame: np.ndarray,
        conf_threshold: Optional[float] = None,
        imgsz: Optional[int] = None,
    ) -> List[FrameDetection]:
        model = self.load_model()
        prep = self.preprocess_frame(frame, settings.ENABLE_CONTRAST_ENHANCEMENT)
        base_conf = self._effective_base_confidence(conf_threshold)
        predict_kwargs: Dict[str, Any] = {
            "source": prep,
            "imgsz": imgsz or self.imgsz,
            "conf": base_conf,
            "iou": self.iou_threshold,
            "max_det": self.max_det,
            "classes": list(self._target_class_map.keys()),
            "verbose": False,
        }
        dev = _resolve_inference_device()
        if dev is not None:
            predict_kwargs["device"] = dev
        results = model.predict(**predict_kwargs)
        return self._parse_results(results, conf_override=conf_threshold)

    def track_frame(
        self,
        frame: np.ndarray,
        conf_threshold: Optional[float] = None,
        tracker_config: Optional[str] = None,
        imgsz: Optional[int] = None,
    ) -> Tuple[List[FrameDetection], float]:
        model = self.load_model()
        prep = self.preprocess_frame(frame, settings.ENABLE_CONTRAST_ENHANCEMENT)
        base_conf = self._effective_base_confidence(conf_threshold)
        tracker = tracker_config or build_bytetrack_yaml()

        track_kwargs: Dict[str, Any] = {
            "source": prep,
            "imgsz": imgsz or self.imgsz,
            "conf": base_conf,
            "iou": self.iou_threshold,
            "max_det": self.max_det,
            "classes": list(self._target_class_map.keys()),
            "persist": True,
            "tracker": tracker,
            "verbose": False,
        }
        dev = _resolve_inference_device()
        if dev is not None:
            track_kwargs["device"] = dev

        t0 = time.perf_counter()
        results = model.track(**track_kwargs)
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return self._parse_results(results, conf_override=conf_threshold), elapsed_ms
