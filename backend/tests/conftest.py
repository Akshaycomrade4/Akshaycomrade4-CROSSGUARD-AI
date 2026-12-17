import os
import sys
from pathlib import Path

os.environ.setdefault("DISABLE_SQLALCHEMY_CEXT", "1")

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

# Ensure backend/ is on sys.path
BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.config import settings
from app.database import Base, get_db
from app.firebase_auth import AuthenticatedUser, get_current_user
from app.main import app


@pytest.fixture()
def test_db_session_factory(tmp_path):
    db_file = tmp_path / "test_crossguard.db"
    engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
        future=True,
    )

    @event.listens_for(engine, "connect")
    def _enable_fk(dbapi_connection, _record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    from app.models import camera, detection, incident  # noqa: F401

    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)
    yield TestingSessionLocal
    engine.dispose()


@pytest.fixture()
def auth_user():
    return AuthenticatedUser(
        uid="test-uid-001",
        email="operator@crossguard.ai",
        name="Test Operator",
        email_verified=True,
    )


@pytest.fixture()
def client(test_db_session_factory, auth_user, tmp_path, monkeypatch):
    upload_dir = tmp_path / "uploads"
    processed_dir = tmp_path / "processed"
    upload_dir.mkdir(parents=True, exist_ok=True)
    processed_dir.mkdir(parents=True, exist_ok=True)

    monkeypatch.setattr(settings, "UPLOAD_DIR", str(upload_dir))
    monkeypatch.setattr(settings, "PROCESSED_DIR", str(processed_dir))

    def _override_get_db():
        db = test_db_session_factory()
        try:
            yield db
        finally:
            db.close()

    def _override_current_user():
        return auth_user

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[get_current_user] = _override_current_user

    with TestClient(app) as test_client:
        yield test_client

    app.dependency_overrides.clear()


@pytest.fixture()
def unauthenticated_client(test_db_session_factory):
    def _override_get_db():
        db = test_db_session_factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides.clear()
    app.dependency_overrides[get_db] = _override_get_db

    with TestClient(app) as test_client:
        yield test_client

    app.dependency_overrides.clear()


def create_sample_mp4(path: Path, frames: int = 8, width: int = 320, height: int = 240) -> Path:
    """Create a valid minimal MP4 video file using OpenCV for upload & metadata tests."""
    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    writer = cv2.VideoWriter(str(path), fourcc, 10.0, (width, height))
    assert writer.isOpened(), "Failed to initialize OpenCV VideoWriter for test fixture"
    for i in range(frames):
        frame = np.zeros((height, width, 3), dtype=np.uint8)
        cv2.rectangle(frame, (20 + i * 5, 100), (60 + i * 5, 180), (255, 255, 255), -1)
        writer.write(frame)
    writer.release()
    return path
