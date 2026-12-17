from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database import init_db
from app.firebase_auth import firebase_manager
from app.routes import analytics, auth, cameras, evaluation, health, incidents, videos


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.ensure_directories()
    init_db()
    firebase_manager.initialize()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description=(
        "CROSSGUARD AI FastAPI Backend — Firebase Auth verification, SQLite persistence, "
        "secure video uploads, YOLO11n + ByteTrack inference, and uncalibrated proximity risk estimation."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router)
app.include_router(auth.router)
app.include_router(cameras.router)
app.include_router(videos.router)
app.include_router(incidents.router)
app.include_router(analytics.router)
app.include_router(evaluation.router)
