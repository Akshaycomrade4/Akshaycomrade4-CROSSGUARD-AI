# CROSSGUARD AI – Python FastAPI & Computer Vision Backend

**Intelligent Road Intersection Collision Prevention System**  
Developed for the **IIT Madras Road Safety Innovation Challenge & Hackathon 2027**.

---

## 1. Project Architecture

```text
Guna/
├── frontend/                     # React 19 + Vite + Tailwind + Firebase Auth UI
└── backend/
    ├── app/
    │   ├── main.py               # FastAPI application entrypoint & CORS setup
    │   ├── config.py             # Pydantic settings & environment configuration
    │   ├── database.py           # SQLAlchemy SQLite engine & session lifecycle
    │   ├── firebase_auth.py      # Firebase Admin SDK ID token verification
    │   ├── models/               # SQLAlchemy ORM models (Camera, Incident, VideoJob, Detection)
    │   ├── schemas/              # Pydantic request/response schemas
    │   ├── routes/               # Health, Auth, Cameras, Videos, Incidents, Analytics
    │   ├── services/             # Upload validation, detection, tracking, risk & alert services
    │   └── ai/                   # YOLO11n detector, ByteTrack store, CollisionPredictor
    ├── uploads/                  # Validated uploaded video storage (gitignored)
    ├── processed/                # Reserved for processed exports (gitignored)
    ├── tests/                    # Pytest automated test suite
    ├── requirements.txt
    ├── .env.example
    ├── .gitignore
    └── README.md
```

---

## 2. Python Installation & Environment Compatibility

- Target specification: Python 3.12+
- Verified on this workstation: **Python 3.13.14 (64-bit AMD64, CPU-only PyTorch)**.
- Note on Windows Application Control (WDAC / Smart App Control):
  - `.venv\Scripts\pip.exe` and compiled `.pyd` extensions such as SQLAlchemy 2.1 Cython modules and `lap` (`_lapjv`) can be blocked by Windows Application Control policies.
  - This backend pins `SQLAlchemy==2.0.40` with `DISABLE_SQLALCHEMY_CEXT=1` (automatically set in `app/database.py`), includes an automatic pure-NumPy `linear_sum_assignment` fallback in `app/ai/detector.py` if `lap` is blocked, and runs commands via `.\.venv\Scripts\python.exe -m ...`.

---

## 3. Virtual Environment & Dependency Installation (Windows PowerShell)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

---

## 4. Firebase Admin Configuration

1. Open your project in the **Firebase Console** (Spark plan works).
2. Navigate to **Project Settings -> Service accounts -> Generate new private key**.
3. Save the downloaded JSON file as `backend\serviceAccountKey.json` (this file is gitignored and must **never** be committed or placed inside `frontend/`).
4. Copy the environment template:
   ```powershell
   Copy-Item .env.example .env
   ```
5. Ensure `FIREBASE_SERVICE_ACCOUNT_PATH=./serviceAccountKey.json` and `CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173` are set in `backend\.env`.

---

## 5. Database Initialization

SQLite (`crossguard.db` by default via `DATABASE_URL`) initializes automatically during FastAPI startup (`lifespan` -> `init_db()`).  
All user-owned records (`Camera`, `Incident`, `VideoJob`) are scoped to the verified Firebase `uid` (`owner_uid`).

To initialize manually from PowerShell:
```powershell
.\.venv\Scripts\python.exe -c "from app.database import init_db; init_db(); print('SQLite initialized')"
```

---

## 6. Running the Backend

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Interactive OpenAPI documentation is available at:
- Swagger UI: `http://localhost:8000/docs`
- ReDoc: `http://localhost:8000/redoc`
- Health Check: `http://localhost:8000/health`

---

## 7. API Endpoints Summary

| Group | Method & Path | Auth Required | Description |
| :--- | :--- | :---: | :--- |
| Health | `GET /health` | No | Server, DB, Firebase Admin, and YOLO model status |
| Auth | `GET /api/auth/me` | Yes | Returns verified Firebase `uid`, `email`, `name` |
| Cameras | `GET /api/cameras` | Yes | List cameras owned by authenticated user |
| Cameras | `POST /api/cameras` | Yes | Create camera |
| Cameras | `GET /api/cameras/{camera_id}` | Yes | Get camera details & zones |
| Cameras | `PUT /api/cameras/{camera_id}` | Yes | Update camera metadata |
| Cameras | `PUT /api/cameras/{camera_id}/zones` | Yes | Save polygon zones |
| Cameras | `DELETE /api/cameras/{camera_id}` | Yes | Delete camera |
| Videos | `POST /api/videos/upload` | Yes | Validate & store MP4/AVI/MOV video |
| Videos | `GET /api/videos/{video_id}/status` | Yes | Poll background processing status & summary |
| Videos | `POST /api/videos/{video_id}/process` | Yes | Queue YOLO11n + ByteTrack background job |
| Incidents | `GET /api/incidents` | Yes | List risk events with optional filters |
| Incidents | `GET /api/incidents/{incident_id}` | Yes | Inspect incident, detections & evidence |
| Incidents | `PATCH /api/incidents/{incident_id}/status` | Yes | Update incident `processing_status` |
| Analytics | `GET /api/analytics/overview` | Yes | Aggregate DB counts |
| Analytics | `GET /api/analytics/risk-distribution` | Yes | HIGH / MEDIUM / LOW counts |
| Analytics | `GET /api/analytics/hourly-trends` | Yes | Hourly incident breakdown |

---

## 8. Running Tests

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```

Tests use isolated temporary SQLite databases, FastAPI dependency overrides for authentication, OpenCV-generated sample MP4 clips, and mocked YOLO inference so no GPU or live Firebase service account is required.

---

## 9. Uploading and Processing Sample Videos

1. Start both backend (`port 8000`) and frontend (`cd frontend; npm.cmd run dev`).
2. Sign in on the React UI using Firebase Authentication.
3. Open **Live Monitoring**, select a `.mp4`, `.avi`, or `.mov` traffic clip, choose a target camera (optional), and click **Upload & Run YOLO11n + ByteTrack**.
4. Note: On first real inference run, Ultralytics will download `yolo11n.pt` if it is not already present locally.

---

## 10. Known Limitations (Honest Proof-of-Concept Boundaries)

- **Uncalibrated Image-Space Estimates:** Velocities (`px/s`) and distances (`px`) are measured in raw 2D image coordinates without camera homography or perspective calibration. They must **not** be interpreted as real-world speed (`km/h`) or metric distance (`m`).
- **Proximity Risk vs Confirmed Collision:** Risk tiers (`LOW`, `MEDIUM`, `HIGH`) indicate trajectory proximity/convergence heuristics only, not validated collision predictions.
- **CPU Inference Speed:** Without an NVIDIA CUDA GPU, YOLO11n inference on high-resolution video frames runs on CPU and processes sampled frames (`PROCESS_EVERY_N_FRAMES=2` by default).
- **Model Benchmarking Pending:** Precision, recall, false-alarm rate, and real-time latency benchmarks remain unmeasured until evaluated on annotated Indian traffic datasets.
