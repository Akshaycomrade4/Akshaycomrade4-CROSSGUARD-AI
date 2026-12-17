from typing import List, Optional
import numpy as np

from app.ai.detector import FrameDetection, ModelUnavailableError, YOLO11Detector


class DetectionService:
    """Service coordinating YOLO11 object detection and Ultralytics ByteTrack calls."""

    def __init__(self, detector: Optional[YOLO11Detector] = None) -> None:
        self.detector = detector or YOLO11Detector()

    def create_session_detector(self, confidence_threshold: Optional[float] = None) -> YOLO11Detector:
        """
        Create a session detector that reuses cached YOLO weights while resetting
        ByteTrack persistent tracker state for the new video job.
        """
        det = YOLO11Detector(confidence_threshold=confidence_threshold)
        if self.detector.is_loaded and det.model_path == self.detector.model_path:
            det._model = self.detector._model
            det._inspect_model_classes(det._model)
        return det

    def detect_image(
        self,
        frame: np.ndarray,
        confidence_threshold: Optional[float] = None,
    ) -> List[FrameDetection]:
        return self.detector.detect_frame(frame, conf_threshold=confidence_threshold)

    def check_model_status(self) -> dict:
        try:
            self.detector.load_model()
            return {
                "ready": True,
                "model_path": self.detector.model_path,
                "supported_classes": self.detector.supported_classes,
                "custom_rickshaw_supported": self.detector.custom_rickshaw_supported,
                "error": None,
            }
        except ModelUnavailableError as exc:
            return {
                "ready": False,
                "model_path": self.detector.model_path,
                "supported_classes": self.detector.supported_classes,
                "custom_rickshaw_supported": False,
                "error": str(exc),
            }


detection_service = DetectionService()
