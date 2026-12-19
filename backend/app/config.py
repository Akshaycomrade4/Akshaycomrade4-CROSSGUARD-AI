from pathlib import Path
from typing import Dict, List
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "CROSSGUARD AI Backend"
    APP_VERSION: str = "1.2.0-audit"
    APP_ENV: str = "development"
    DEBUG: bool = True
    HOST: str = "0.0.0.0"
    PORT: int = 8000

    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"
    DATABASE_URL: str = f"sqlite:///{(BASE_DIR / 'crossguard.db').as_posix()}"

    FIREBASE_SERVICE_ACCOUNT_PATH: str = str(BASE_DIR / "serviceAccountKey.json")
    FIREBASE_SERVICE_ACCOUNT_JSON: str = ""
    FIREBASE_PROJECT_ID: str = ""

    UPLOAD_DIR: str = str(BASE_DIR / "uploads")
    PROCESSED_DIR: str = str(BASE_DIR / "processed")
    MAX_UPLOAD_SIZE_MB: int = 250
    ALLOWED_VIDEO_EXTENSIONS: str = ".mp4,.avi,.mov"

    # YOLO11 detection & CPU/GPU performance tuning
    YOLO_MODEL_PATH: str = str(BASE_DIR / "yolo11n.pt")
    YOLO_DEVICE: str = "auto"  # "auto" | "cpu" | "cuda"
    YOLO_IMGSZ: int = 960
    YOLO_CONFIDENCE_THRESHOLD: float = 0.25
    YOLO_IOU_THRESHOLD: float = 0.45
    YOLO_MAX_DET: int = 100
    PROCESS_EVERY_N_FRAMES: int = 2
    ENABLE_CONTRAST_ENHANCEMENT: bool = False
    GENERATE_ANNOTATED_VIDEO: bool = True
    CPU_NUM_THREADS: int = 0  # 0 = leave runtime default

    # Class-specific minimum confidence thresholds
    CONF_PERSON: float = 0.24
    CONF_BICYCLE: float = 0.22
    CONF_MOTORCYCLE: float = 0.22
    CONF_CAR: float = 0.30
    CONF_BUS: float = 0.35
    CONF_TRUCK: float = 0.35
    CONF_VERIFIED_HEAVY_VEHICLE: float = 0.58
    CONF_AUTO_RICKSHAW: float = 0.25
    CONF_E_RICKSHAW: float = 0.25

    # ByteTrack configurable tracking parameters
    BYTETRACK_TRACKER_CONFIG: str = "bytetrack.yaml"
    BYTETRACK_TRACK_HIGH_THRESH: float = 0.35
    BYTETRACK_TRACK_LOW_THRESH: float = 0.10
    BYTETRACK_NEW_TRACK_THRESH: float = 0.40
    BYTETRACK_TRACK_BUFFER: int = 45
    BYTETRACK_MATCH_THRESH: float = 0.80
    TRACK_MAX_STALE_FRAMES: int = 18

    # Collision prediction & temporal persistence thresholds
    RISK_PREDICTION_HORIZON_SEC: float = 4.0
    RISK_PROXIMITY_HIGH_PX: float = 95.0
    RISK_PROXIMITY_MEDIUM_PX: float = 185.0
    RISK_TTC_HIGH_SEC: float = 1.8
    RISK_TTC_MEDIUM_SEC: float = 3.5
    RISK_STATIONARY_SPEED_PX: float = 8.0
    RISK_RIDER_OVERLAP_IOU: float = 0.28
    RISK_SUDDEN_ACCEL_PX: float = 45.0
    RISK_PERSISTENCE_EVALS: int = 2
    TRAJECTORY_HISTORY_LEN: int = 30

    @property
    def cors_origins_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def allowed_extensions_set(self) -> set[str]:
        return {ext.strip().lower() for ext in self.ALLOWED_VIDEO_EXTENSIONS.split(",") if ext.strip()}

    @property
    def max_upload_bytes(self) -> int:
        return self.MAX_UPLOAD_SIZE_MB * 1024 * 1024

    @property
    def class_confidence_map(self) -> Dict[str, float]:
        return {
            "person": self.CONF_PERSON,
            "bicycle": self.CONF_BICYCLE,
            "motorcycle": self.CONF_MOTORCYCLE,
            "car": self.CONF_CAR,
            "bus": self.CONF_BUS,
            "truck": self.CONF_TRUCK,
            "auto_rickshaw": self.CONF_AUTO_RICKSHAW,
            "e_rickshaw": self.CONF_E_RICKSHAW,
        }

    def ensure_directories(self) -> None:
        Path(self.UPLOAD_DIR).mkdir(parents=True, exist_ok=True)
        Path(self.PROCESSED_DIR).mkdir(parents=True, exist_ok=True)


settings = Settings()
settings.ensure_directories()
