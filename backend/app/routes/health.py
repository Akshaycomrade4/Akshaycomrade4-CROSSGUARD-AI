from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.firebase_auth import firebase_manager
from app.services.detection_service import detection_service

router = APIRouter(tags=["Health"])


@router.get("/health")
def health_check(db: Session = Depends(get_db)):
    db_ok = False
    try:
        db.execute(text("SELECT 1"))
        db_ok = True
    except Exception:
        db_ok = False

    return {
        "status": "ok" if db_ok else "degraded",
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "environment": settings.APP_ENV,
        "database_connected": db_ok,
        "firebase_admin_configured": firebase_manager.is_configured,
        "firebase_status": firebase_manager.status_message,
        "yolo_model_loaded": detection_service.detector.is_loaded,
        "yolo_model_path": detection_service.detector.model_path,
    }
