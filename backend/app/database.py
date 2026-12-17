import os
from typing import Generator

# Allow pure-Python SQLAlchemy execution on Windows systems with strict DLL/WDAC policies
os.environ.setdefault("DISABLE_SQLALCHEMY_CEXT", "1")

from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from app.config import settings


connect_args = {"check_same_thread": False} if settings.DATABASE_URL.startswith("sqlite") else {}

engine = create_engine(
    settings.DATABASE_URL,
    connect_args=connect_args,
    future=True,
)

if settings.DATABASE_URL.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)


class Base(DeclarativeBase):
    pass


def _ensure_sqlite_migrations() -> None:
    """Safely add new nullable/defaulted columns on existing SQLite databases."""
    if not settings.DATABASE_URL.startswith("sqlite"):
        return
    with engine.begin() as conn:
        cam_cols = [row[1] for row in conn.execute(text("PRAGMA table_info(cameras)")).fetchall()]
        if cam_cols and "calibration_json" not in cam_cols:
            conn.execute(
                text("ALTER TABLE cameras ADD COLUMN calibration_json TEXT NOT NULL DEFAULT '{}'")
            )
        if cam_cols and "gps_available" not in cam_cols:
            conn.execute(
                text("ALTER TABLE cameras ADD COLUMN gps_available INTEGER NOT NULL DEFAULT 1")
            )

        job_cols = [row[1] for row in conn.execute(text("PRAGMA table_info(video_jobs)")).fetchall()]
        if job_cols and "file_hash" not in job_cols:
            conn.execute(
                text("ALTER TABLE video_jobs ADD COLUMN file_hash TEXT")
            )

        inc_cols = [row[1] for row in conn.execute(text("PRAGMA table_info(incidents)")).fetchall()]
        if inc_cols:
            if "validation_status" not in inc_cols:
                conn.execute(
                    text("ALTER TABLE incidents ADD COLUMN validation_status TEXT NOT NULL DEFAULT 'pending_review'")
                )
            if "validation_notes" not in inc_cols:
                conn.execute(
                    text("ALTER TABLE incidents ADD COLUMN validation_notes TEXT NOT NULL DEFAULT ''")
                )
            if "validated_at" not in inc_cols:
                conn.execute(
                    text("ALTER TABLE incidents ADD COLUMN validated_at DATETIME")
                )
            if "validated_by" not in inc_cols:
                conn.execute(
                    text("ALTER TABLE incidents ADD COLUMN validated_by TEXT")
                )
            if "alert_latency_ms" not in inc_cols:
                conn.execute(
                    text("ALTER TABLE incidents ADD COLUMN alert_latency_ms REAL")
                )


def init_db() -> None:
    """Create database tables if they do not exist and apply safe column migrations."""
    from app.models import camera, detection, incident  # noqa: F401

    Base.metadata.create_all(bind=engine)
    _ensure_sqlite_migrations()


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a scoped SQLAlchemy session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
