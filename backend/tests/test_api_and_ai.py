from collections import deque
from types import SimpleNamespace
import cv2
import numpy as np
import pytest
from sqlalchemy import inspect

from app.ai.collision_predictor import CollisionPredictor
from app.ai.detector import FrameDetection, ModelUnavailableError, YOLO11Detector
from app.ai.tracker import TrackPoint, TrackState
from app.firebase_auth import AuthenticatedUser, get_current_user
from app.main import app
from app.services import video_service
from tests.conftest import create_sample_mp4


def test_health_endpoint(client):
    resp = client.get("/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["database_connected"] is True
    assert "yolo_model_loaded" in data


def test_database_tables_initialized(test_db_session_factory):
    session = test_db_session_factory()
    try:
        inspector = inspect(session.get_bind())
        tables = set(inspector.get_table_names())
        assert {"cameras", "incidents", "detections", "video_jobs"}.issubset(tables)
    finally:
        session.close()


def test_protected_endpoints_require_authentication(unauthenticated_client):
    endpoints = [
        ("GET", "/api/auth/me"),
        ("GET", "/api/cameras"),
        ("GET", "/api/incidents"),
        ("GET", "/api/analytics/overview"),
        ("GET", "/api/analytics/risk-distribution"),
        ("GET", "/api/analytics/hourly-trends"),
    ]
    for method, url in endpoints:
        resp = unauthenticated_client.request(method, url)
        assert resp.status_code == 401, f"{method} {url} should return 401 without token"


def test_invalid_bearer_token_returns_401(unauthenticated_client):
    resp = unauthenticated_client.get(
        "/api/auth/me",
        headers={"Authorization": "Bearer invalid.jwt.token"},
    )
    assert resp.status_code == 401


def test_auth_me_returns_verified_user(client, auth_user):
    resp = client.get("/api/auth/me")
    assert resp.status_code == 200
    body = resp.json()
    assert body["uid"] == auth_user.uid
    assert body["email"] == auth_user.email
    assert body["name"] == auth_user.name


def test_camera_crud_and_user_scoping(client):
    # Create camera
    create_payload = {
        "id": "CAM-TEST-01",
        "name": "Test Junction North",
        "intersection": "100ft Rd & 12th Main",
        "location": "Bengaluru Test",
        "latitude": 12.9784,
        "longitude": 77.6408,
        "description": "Unit test camera",
        "status": "ONLINE",
    }
    res_create = client.post("/api/cameras", json=create_payload)
    assert res_create.status_code == 201
    created = res_create.json()
    assert created["id"] == "CAM-TEST-01"
    assert created["owner_uid"] == "test-uid-001"

    # List cameras
    res_list = client.get("/api/cameras")
    assert res_list.status_code == 200
    assert len(res_list.json()) == 1

    # Update camera
    res_put = client.put("/api/cameras/CAM-TEST-01", json={"status": "OFFLINE"})
    assert res_put.status_code == 200
    assert res_put.json()["status"] == "OFFLINE"

    # Update zones
    res_zones = client.put(
        "/api/cameras/CAM-TEST-01/zones",
        json={
            "zones": [
                {
                    "id": "z1",
                    "type": "conflict_zone",
                    "name": "Center Box",
                    "points": [
                        {"x": 0.2, "y": 0.2},
                        {"x": 0.5, "y": 0.2},
                        {"x": 0.5, "y": 0.5},
                    ],
                }
            ]
        },
    )
    assert res_zones.status_code == 200
    assert len(res_zones.json()["zones"]) == 1

    # Cross-user isolation: another UID must not see CAM-TEST-01
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        uid="other-uid-999",
        email="other@crossguard.ai",
    )
    res_other = client.get("/api/cameras/CAM-TEST-01")
    assert res_other.status_code == 404

    # Restore original user and delete
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        uid="test-uid-001",
        email="operator@crossguard.ai",
        name="Test Operator",
    )
    res_del = client.delete("/api/cameras/CAM-TEST-01")
    assert res_del.status_code == 204
    assert client.get("/api/cameras/CAM-TEST-01").status_code == 404


def test_invalid_video_uploads_rejected(client):
    # Unsupported extension
    res_ext = client.post(
        "/api/videos/upload",
        files={"file": ("malware.txt", b"not a video", "text/plain")},
    )
    assert res_ext.status_code == 400

    # Valid extension but corrupted / non-MP4 bytes
    res_corrupt = client.post(
        "/api/videos/upload",
        files={"file": ("fake.mp4", b"corrupted-binary-payload-1234", "video/mp4")},
    )
    assert res_corrupt.status_code == 400


def test_valid_video_upload_and_metadata_extraction(client, tmp_path):
    sample_mp4 = create_sample_mp4(tmp_path / "sample.mp4", frames=6, width=320, height=240)
    with sample_mp4.open("rb") as fh:
        res = client.post(
            "/api/videos/upload",
            files={"file": ("sample.mp4", fh, "video/mp4")},
        )

    assert res.status_code == 201
    data = res.json()
    assert data["video_id"].startswith("VID-")
    assert data["status"] == "UPLOADED"
    assert data["width"] == 320
    assert data["height"] == 240
    assert data["frame_count"] >= 6
    assert data["fps"] > 0

    status_res = client.get(f"/api/videos/{data['video_id']}/status")
    assert status_res.status_code == 200
    assert status_res.json()["original_filename"] == "sample.mp4"


def test_yolo_detector_response_structure_and_missing_model_handling():
    # Missing model raises clean ModelUnavailableError
    bad_detector = YOLO11Detector(model_path="non_existent_yolo11n_weights_xyz.pt")
    with pytest.raises(ModelUnavailableError):
        bad_detector.load_model()

    # Verify _parse_results extracts structured detections for supported road classes
    class _FakeTensor:
        def __init__(self, data):
            self._data = data

        def cpu(self):
            return self

        def tolist(self):
            return self._data

    fake_boxes = SimpleNamespace(
        xyxy=_FakeTensor([[10.0, 20.0, 50.0, 120.0], [200.0, 100.0, 290.0, 180.0], [5.0, 5.0, 15.0, 15.0]]),
        conf=_FakeTensor([0.91, 0.84, 0.99]),
        cls=_FakeTensor([0, 3, 99]),  # 0=person, 3=motorcycle, 99=ignored
        id=_FakeTensor([7, 12, 99]),
    )
    fake_result = [SimpleNamespace(boxes=fake_boxes)]

    detector = YOLO11Detector()
    parsed = detector._parse_results(fake_result)
    assert len(parsed) == 2
    assert isinstance(parsed[0], FrameDetection)
    assert parsed[0].object_class == "person"
    assert parsed[0].track_id == 7
    assert parsed[0].bounding_box == [10.0, 20.0, 50.0, 120.0]
    assert parsed[1].object_class == "motorcycle"
    assert parsed[1].track_id == 12


def test_collision_predictor_risk_classification():
    predictor = CollisionPredictor(
        proximity_high_px=95.0,
        proximity_medium_px=185.0,
        ttc_high_sec=1.8,
        ttc_medium_sec=3.5,
    )

    # 1. HIGH risk: pedestrian and motorcycle moving toward close proximity (< 95px)
    ped_high = TrackState(
        track_id=1,
        object_class="person",
        points=deque(
            [
                TrackPoint(0, 0.0, 100.0, 200.0, [90, 170, 110, 230], 0.9),
                TrackPoint(5, 0.5, 130.0, 200.0, [120, 170, 140, 230], 0.9),
            ]
        ),
    )
    moto_high = TrackState(
        track_id=2,
        object_class="motorcycle",
        points=deque(
            [
                TrackPoint(0, 0.0, 260.0, 200.0, [240, 180, 280, 220], 0.88),
                TrackPoint(5, 0.5, 195.0, 200.0, [175, 180, 215, 220], 0.88),
            ]
        ),
    )
    res_high = predictor.evaluate_pair(ped_high, moto_high)
    assert res_high is not None
    assert res_high.risk_level == "HIGH"
    assert res_high.is_approaching is True
    assert res_high.evidence["calibrated"] is False
    assert "Uncalibrated image-space" in res_high.explanation

    # 2. MEDIUM risk: oblique pass where predicted min gap is ~130px (between 95px and 185px)
    moto_med = TrackState(
        track_id=3,
        object_class="motorcycle",
        points=deque(
            [
                TrackPoint(0, 0.0, 290.0, 330.0, [270, 310, 310, 350], 0.85),
                TrackPoint(5, 0.5, 250.0, 330.0, [230, 310, 270, 350], 0.85),
            ]
        ),
    )
    res_med = predictor.evaluate_pair(ped_high, moto_med)
    assert res_med is not None
    assert res_med.risk_level == "MEDIUM"

    # 3. LOW risk: ~230px apart
    moto_low = TrackState(
        track_id=4,
        object_class="car",
        points=deque(
            [
                TrackPoint(0, 0.0, 360.0, 200.0, [340, 180, 380, 220], 0.85),
                TrackPoint(5, 0.5, 360.0, 200.0, [340, 180, 380, 220], 0.85),
            ]
        ),
    )
    res_low = predictor.evaluate_pair(ped_high, moto_low)
    assert res_low is not None
    assert res_low.risk_level == "LOW"


def test_video_processing_pipeline_with_mocked_detector(
    client, test_db_session_factory, tmp_path, monkeypatch
):
    # Ensure background job runs against test SQLite DB
    monkeypatch.setattr(video_service, "SessionLocal", test_db_session_factory)

    # Create camera first
    client.post(
        "/api/cameras",
        json={
            "id": "CAM-PROC-01",
            "name": "Pipeline Test Junction",
            "intersection": "Test Cross",
            "location": "Bengaluru",
            "latitude": 12.9716,
            "longitude": 77.5946,
            "status": "ONLINE",
        },
    )

    sample_mp4 = create_sample_mp4(tmp_path / "pipeline.mp4", frames=6, width=320, height=240)
    with sample_mp4.open("rb") as fh:
        upload_res = client.post(
            "/api/videos/upload",
            data={"camera_id": "CAM-PROC-01"},
            files={"file": ("pipeline.mp4", fh, "video/mp4")},
        )
    assert upload_res.status_code == 201
    video_id = upload_res.json()["video_id"]

    # Mock detector to simulate converging pedestrian and motorcycle tracks
    class _MockDetector:
        def __init__(self):
            self.call_idx = 0

        def load_model(self):
            return True

        def track_frame(self, frame, conf_threshold=None):
            step = self.call_idx
            self.call_idx += 1
            ped_x = 80.0 + step * 15.0
            moto_x = 180.0 - step * 18.0
            return [
                FrameDetection(
                    object_class="person",
                    coco_class_id=0,
                    confidence=0.92,
                    bounding_box=[ped_x - 15, 120.0, ped_x + 15, 200.0],
                    center=(ped_x, 160.0),
                    track_id=101,
                ),
                FrameDetection(
                    object_class="motorcycle",
                    coco_class_id=3,
                    confidence=0.89,
                    bounding_box=[moto_x - 25, 130.0, moto_x + 25, 190.0],
                    center=(moto_x, 160.0),
                    track_id=202,
                ),
            ]

    monkeypatch.setattr(
        video_service.detection_service,
        "create_session_detector",
        lambda confidence_threshold=None: _MockDetector(),
    )

    proc_res = client.post(f"/api/videos/{video_id}/process", json={})
    assert proc_res.status_code == 202

    status_res = client.get(f"/api/videos/{video_id}/status")
    assert status_res.status_code == 200
    status_data = status_res.json()
    assert status_data["status"] == "COMPLETED"
    assert status_data["summary"]["incidents_created"] >= 1

    incidents_res = client.get("/api/incidents")
    assert incidents_res.status_code == 200
    incidents = incidents_res.json()
    assert len(incidents) >= 1
    assert incidents[0]["camera_id"] == "CAM-PROC-01"

    # Update incident status
    inc_id = incidents[0]["id"]
    patch_res = client.patch(
        f"/api/incidents/{inc_id}/status",
        json={"processing_status": "Resolved"},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["processing_status"] == "Resolved"

    # Verify analytics reflect real DB state
    overview_res = client.get("/api/analytics/overview")
    assert overview_res.status_code == 200
    overview = overview_res.json()
    assert overview["total_cameras"] == 1
    assert overview["total_videos_processed"] == 1
    assert overview["total_incidents"] >= 1

    dist_res = client.get("/api/analytics/risk-distribution")
    assert dist_res.status_code == 200
    assert dist_res.json()["total"] >= 1

    trends_res = client.get("/api/analytics/hourly-trends")
    assert trends_res.status_code == 200
    assert len(trends_res.json()["trends"]) >= 1


def test_standalone_video_upload_and_zero_incident_analytics(
    client, test_db_session_factory, tmp_path, monkeypatch
):
    monkeypatch.setattr(video_service, "SessionLocal", test_db_session_factory)

    # Upload without camera_id when 0 cameras exist
    sample_mp4 = create_sample_mp4(tmp_path / "standalone.mp4", frames=4, width=320, height=240)
    with sample_mp4.open("rb") as fh:
        upload_res = client.post(
            "/api/videos/upload",
            files={"file": ("standalone.mp4", fh, "video/mp4")},
        )
    assert upload_res.status_code == 201
    video_id = upload_res.json()["video_id"]

    # Mock detector returning distant objects (0 risk incidents)
    class _DistantDetector:
        def load_model(self):
            return True

        def track_frame(self, frame, conf_threshold=None):
            return [
                FrameDetection(
                    object_class="person",
                    coco_class_id=0,
                    confidence=0.88,
                    bounding_box=[10.0, 10.0, 30.0, 60.0],
                    center=(20.0, 35.0),
                    track_id=1,
                ),
                FrameDetection(
                    object_class="motorcycle",
                    coco_class_id=3,
                    confidence=0.84,
                    bounding_box=[600.0, 400.0, 650.0, 440.0],
                    center=(625.0, 420.0),
                    track_id=2,
                ),
            ]

    monkeypatch.setattr(
        video_service.detection_service,
        "create_session_detector",
        lambda confidence_threshold=None: _DistantDetector(),
    )

    proc_res = client.post(f"/api/videos/{video_id}/process", json={})
    assert proc_res.status_code == 202

    status_res = client.get(f"/api/videos/{video_id}/status").json()
    assert status_res["status"] == "COMPLETED"
    assert status_res["summary"]["incidents_created"] == 0
    assert status_res["summary"]["class_counts"]["person"] >= 1
    assert status_res["summary"]["class_counts"]["motorcycle"] >= 1

    # Analytics must still report real detections from VideoJob summary
    overview = client.get("/api/analytics/overview").json()
    assert overview["total_videos_processed"] == 1
    assert overview["total_incidents"] == 0
    assert overview["pedestrian_detections_logged"] >= 1
    assert overview["two_wheeler_detections_logged"] >= 1


def test_real_yolo11n_bytetrack_end_to_end_on_sample_mp4(
    client, test_db_session_factory, tmp_path, monkeypatch
):
    """End-to-end test using actual YOLO11n weights + ByteTrack on a real street MP4 clip."""
    from pathlib import Path
    import cv2
    import ultralytics

    bus_img = Path(ultralytics.__file__).parent / "assets" / "bus.jpg"
    if not bus_img.is_file():
        pytest.skip("Ultralytics sample bus.jpg asset not present")

    img = cv2.imread(str(bus_img))
    assert img is not None
    h, w = img.shape[:2]
    clip_w, clip_h = w - 24, h - 24
    mp4_path = tmp_path / "real_street_sample.mp4"
    writer = cv2.VideoWriter(str(mp4_path), cv2.VideoWriter_fourcc(*"mp4v"), 10.0, (clip_w, clip_h))
    for i in range(6):
        crop = img[0:clip_h, i * 4 : clip_w + i * 4]
        writer.write(crop)
    writer.release()

    monkeypatch.setattr(video_service, "SessionLocal", test_db_session_factory)

    with mp4_path.open("rb") as fh:
        upload_res = client.post(
            "/api/videos/upload",
            files={"file": ("real_street_sample.mp4", fh, "video/mp4")},
        )
    assert upload_res.status_code == 201
    video_id = upload_res.json()["video_id"]

    proc_res = client.post(f"/api/videos/{video_id}/process", json={})
    assert proc_res.status_code == 202

    status_data = client.get(f"/api/videos/{video_id}/status").json()
    assert status_data["status"] == "COMPLETED"
    assert status_data["summary"]["total_detections"] > 0
    assert status_data["summary"]["unique_track_ids"] > 0
    assert status_data["summary"]["class_counts"]["person"] > 0
    assert status_data["summary"]["class_counts"]["bus"] > 0

    overview = client.get("/api/analytics/overview").json()
    assert overview["total_videos_processed"] == 1
    assert overview["total_detections_logged"] == status_data["summary"]["total_detections"]


def test_unique_vehicle_counting_and_duplicate_prevention():
    from app.ai.tracker import ByteTrackTrajectoryStore

    store = ByteTrackTrajectoryStore(frame_width=800, frame_height=600)
    for frame_idx in range(5):
        dets = [
            FrameDetection("car", 2, 0.85, [100 + frame_idx * 5, 100, 200, 180], (150 + frame_idx * 5, 140), track_id=10),
            FrameDetection("motorcycle", 3, 0.72, [300, 200 + frame_idx * 4, 340, 260], (320, 230 + frame_idx * 4), track_id=11),
            FrameDetection("person", 0, 0.78, [400 + frame_idx * 2, 300, 430, 380], (415 + frame_idx * 2, 340), track_id=12),
        ]
        store.update(dets, frame_index=frame_idx, timestamp_sec=frame_idx * 0.1)

    # Frame detections: 5 frames * 3 objects = 15
    assert store.frame_detections_total == 15
    assert store.frame_detections_by_class["car"] == 5
    assert store.frame_detections_by_class["motorcycle"] == 5
    assert store.frame_detections_by_class["person"] == 5

    # Unique tracked objects: strictly 1 per persistent ByteTrack ID
    unique = store.get_unique_counts_by_class()
    assert len(store.tracks) == 3
    assert unique["car"] == 1
    assert unique["motorcycle"] == 1
    assert unique["person"] == 1


def test_counting_line_crossing_and_direction():
    from app.ai.tracker import ByteTrackTrajectoryStore, VirtualCountingLine

    line = VirtualCountingLine(
        id="line-1",
        name="Main Gate Line",
        p1=(0.0, 0.5),
        p2=(1.0, 0.5),
        intended_direction="both",
    )
    store = ByteTrackTrajectoryStore(counting_lines=[line], frame_width=1000, frame_height=1000)

    # Track 1 crosses downward (y: 400 -> 600 => inbound) and stays below (650) -> counted ONCE
    for idx, y_val in enumerate([400.0, 600.0, 650.0]):
        store.update(
            [FrameDetection("motorcycle", 3, 0.8, [480, y_val - 20, 520, y_val + 20], (500.0, y_val), track_id=1)],
            frame_index=idx,
            timestamp_sec=idx * 0.2,
        )

    # Track 2 crosses upward (y: 600 -> 400 => outbound)
    for idx, y_val in enumerate([600.0, 400.0]):
        store.update(
            [FrameDetection("car", 2, 0.9, [280, y_val - 20, 340, y_val + 20], (310.0, y_val), track_id=2)],
            frame_index=idx + 3,
            timestamp_sec=(idx + 3) * 0.2,
        )

    summary = store.get_line_crossing_summary()
    assert summary["total"] == 2
    assert summary["by_class"]["motorcycle"] == 1
    assert summary["by_class"]["car"] == 1
    assert summary["by_direction"]["inbound"] == 1
    assert summary["by_direction"]["outbound"] == 1


def test_rider_on_motorcycle_and_stationary_pedestrian_guards():
    predictor = CollisionPredictor()

    # 1. Rider box heavily overlaps motorcycle box with aligned velocity -> suppressed
    rider = TrackState(
        track_id=1,
        object_class="person",
        points=deque([
            TrackPoint(0, 0.0, 200.0, 200.0, [185, 160, 215, 230], 0.85),
            TrackPoint(5, 0.5, 240.0, 200.0, [225, 160, 255, 230], 0.85),
        ]),
    )
    bike = TrackState(
        track_id=2,
        object_class="motorcycle",
        points=deque([
            TrackPoint(0, 0.0, 202.0, 215.0, [175, 180, 225, 245], 0.82),
            TrackPoint(5, 0.5, 242.0, 215.0, [215, 180, 265, 245], 0.82),
        ]),
    )
    assert predictor.evaluate_pair(rider, bike) is None

    # 2. Stationary pedestrian beside a parallel-moving car -> NOT HIGH risk
    stationary_ped = TrackState(
        track_id=3,
        object_class="person",
        points=deque([
            TrackPoint(0, 0.0, 200.0, 150.0, [190, 120, 210, 180], 0.9),
            TrackPoint(5, 0.5, 201.0, 150.0, [191, 120, 211, 180], 0.9),
        ]),
    )
    parallel_car = TrackState(
        track_id=4,
        object_class="car",
        points=deque([
            TrackPoint(0, 0.0, 160.0, 210.0, [130, 190, 190, 230], 0.92),
            TrackPoint(5, 0.5, 220.0, 210.0, [190, 190, 250, 230], 0.92),
        ]),
    )
    res_stationary = predictor.evaluate_pair(stationary_ped, parallel_car)
    assert res_stationary is None or res_stationary.risk_level != "HIGH"


def test_camera_zone_filtering_and_restricted_zone_alert():
    zones = [
        {
            "id": "z-restricted",
            "type": "restricted_zone",
            "name": "Pedestrian Plaza",
            "points": [
                {"x": 0.4, "y": 0.4},
                {"x": 0.6, "y": 0.4},
                {"x": 0.6, "y": 0.6},
                {"x": 0.4, "y": 0.6},
            ],
        }
    ]
    predictor = CollisionPredictor(zones=zones, frame_width=1000, frame_height=1000)

    # Objects outside configured safety zones are ignored
    ped_out = TrackState(
        track_id=10,
        object_class="person",
        points=deque([
            TrackPoint(0, 0.0, 100.0, 100.0, [90, 80, 110, 120], 0.9),
            TrackPoint(5, 0.5, 115.0, 100.0, [105, 80, 125, 120], 0.9),
        ]),
    )
    moto_out = TrackState(
        track_id=11,
        object_class="motorcycle",
        points=deque([
            TrackPoint(0, 0.0, 170.0, 100.0, [150, 85, 190, 115], 0.9),
            TrackPoint(5, 0.5, 140.0, 100.0, [120, 85, 160, 115], 0.9),
        ]),
    )
    assert predictor.evaluate_pair(ped_out, moto_out) is None

    # Motorcycle inside restricted zone triggers HIGH alert
    ped_in = TrackState(
        track_id=12,
        object_class="person",
        points=deque([
            TrackPoint(0, 0.0, 480.0, 480.0, [470, 460, 490, 500], 0.9),
            TrackPoint(5, 0.5, 490.0, 480.0, [480, 460, 500, 500], 0.9),
        ]),
    )
    moto_in = TrackState(
        track_id=13,
        object_class="motorcycle",
        points=deque([
            TrackPoint(0, 0.0, 530.0, 480.0, [510, 465, 550, 495], 0.9),
            TrackPoint(5, 0.5, 515.0, 480.0, [495, 465, 535, 495], 0.9),
        ]),
    )
    res_in = predictor.evaluate_pair(ped_in, moto_in)
    assert res_in is not None
    assert res_in.risk_level == "HIGH"
    assert res_in.incident_type == "Restricted Zone Vehicle Intrusion"


def test_repeated_incident_suppression():
    from app.services.risk_service import RiskService

    risk_svc = RiskService(cooldown_sec=3.0)
    ped = TrackState(
        track_id=1,
        object_class="person",
        points=deque([
            TrackPoint(0, 0.0, 100.0, 200.0, [90, 170, 110, 230], 0.9),
            TrackPoint(5, 0.5, 120.0, 200.0, [110, 170, 130, 230], 0.9),
        ]),
    )
    moto = TrackState(
        track_id=2,
        object_class="motorcycle",
        points=deque([
            TrackPoint(0, 0.0, 240.0, 200.0, [220, 180, 260, 220], 0.88),
            TrackPoint(5, 0.5, 180.0, 200.0, [160, 180, 200, 220], 0.88),
        ]),
    )

    first = risk_svc.evaluate_frame_risks([ped, moto], video_time_sec=1.0)
    second = risk_svc.evaluate_frame_risks([ped, moto], video_time_sec=2.0)
    after_cooldown = risk_svc.evaluate_frame_risks([ped, moto], video_time_sec=8.0)

    assert len(first) == 1
    assert len(second) == 0  # Continuing identical event suppressed
    assert len(after_cooldown) == 1


def test_motorcycle_class_specific_confidence_and_custom_class_architecture():
    detector = YOLO11Detector()
    assert detector._passes_class_confidence("motorcycle", 0.24, None) is True
    assert detector._passes_class_confidence("car", 0.24, None) is False
    assert detector._passes_class_confidence("car", 0.35, None) is True

    # Custom classes stay disabled for standard COCO names
    detector._inspect_model_classes(SimpleNamespace(names={0: "person", 2: "car", 3: "motorcycle"}))
    assert detector.custom_rickshaw_supported is False

    # Custom classes unlock automatically when trained weights provide them
    detector._inspect_model_classes(
        SimpleNamespace(names={0: "person", 3: "motorcycle", 6: "auto_rickshaw", 7: "e_rickshaw"})
    )
    assert detector.custom_rickshaw_supported is True
    assert "auto_rickshaw" in detector.supported_classes
    assert "e_rickshaw" in detector.supported_classes


def test_video_job_failure_handling_sets_failed_status(
    client, test_db_session_factory, tmp_path, monkeypatch
):
    monkeypatch.setattr(video_service, "SessionLocal", test_db_session_factory)

    sample_mp4 = create_sample_mp4(tmp_path / "fail_test.mp4", frames=4, width=320, height=240)
    with sample_mp4.open("rb") as fh:
        up = client.post("/api/videos/upload", files={"file": ("fail_test.mp4", fh, "video/mp4")})
    video_id = up.json()["video_id"]

    monkeypatch.setattr(
        video_service.detection_service,
        "create_session_detector",
        lambda confidence_threshold=None: YOLO11Detector(model_path="missing_weights_xyz.pt"),
    )

    proc = client.post(f"/api/videos/{video_id}/process", json={})
    assert proc.status_code == 202

    st = client.get(f"/api/videos/{video_id}/status").json()
    assert st["status"] == "FAILED"
    assert "Failed to load YOLO model" in (st["error_message"] or "")


def test_zero_detection_real_mp4_job_and_hotspots_endpoint(
    client, test_db_session_factory, tmp_path, monkeypatch
):
    monkeypatch.setattr(video_service, "SessionLocal", test_db_session_factory)

    # Create a blank black MP4 (guaranteed 0 objects with real YOLO11n)
    blank_mp4 = tmp_path / "blank_zero.mp4"
    writer = cv2.VideoWriter(str(blank_mp4), cv2.VideoWriter_fourcc(*"mp4v"), 10.0, (320, 240))
    for _ in range(4):
        writer.write(np.zeros((240, 320, 3), dtype=np.uint8))
    writer.release()

    with blank_mp4.open("rb") as fh:
        up = client.post("/api/videos/upload", files={"file": ("blank_zero.mp4", fh, "video/mp4")})
    assert up.status_code == 201
    video_id = up.json()["video_id"]

    proc = client.post(f"/api/videos/{video_id}/process", json={})
    assert proc.status_code == 202

    st = client.get(f"/api/videos/{video_id}/status").json()
    assert st["status"] == "COMPLETED"
    assert st["summary"]["total_detections"] == 0
    assert st["summary"]["unique_track_ids"] == 0
    assert st["summary"]["class_counts"]["motorcycle"] == 0
    assert st["summary"]["class_counts"]["person"] == 0

    hotspots = client.get("/api/analytics/hotspots")
    assert hotspots.status_code == 200
    assert hotspots.json()["total_incidents"] == 0


def test_camera_calibration_homography_and_pixels_per_meter(client):
    from app.ai.calibration import CameraCalibrator

    cam_res = client.post(
        "/api/cameras",
        json={
            "id": "CAM-CAL-01",
            "name": "Calibrated Silk Board",
            "intersection": "Silk Board Junction",
            "location": "Bengaluru",
            "latitude": 12.9177,
            "longitude": 77.6238,
            "status": "ONLINE",
        },
    )
    assert cam_res.status_code == 201

    # Uncalibrated must return None (never fabricate km/h)
    uncal = CameraCalibrator(None, frame_width=1000, frame_height=1000)
    assert uncal.is_calibrated is False
    assert uncal.speed_kmh((0.0, 0.0), (100.0, 0.0), 1.0) is None

    # Save uniform pixels_per_meter calibration via API
    cal_payload = {
        "method": "pixels_per_meter",
        "enabled": True,
        "pixels_per_meter": 20.0,
        "notes": "20 px = 1 meter ground calibration",
    }
    put_res = client.put("/api/cameras/CAM-CAL-01/calibration", json={"calibration": cal_payload})
    assert put_res.status_code == 200
    assert put_res.json()["calibration"]["pixels_per_meter"] == 20.0

    # Verify persisted via GET /api/cameras
    cams = client.get("/api/cameras").json()
    matched = next(c for c in cams if c["id"] == "CAM-CAL-01")
    assert matched["calibration"]["enabled"] is True
    assert matched["calibration"]["pixels_per_meter"] == 20.0

    # 100 px / 20 px/m = 5.0 m in 1.0s => 18.0 km/h
    cal_ppm = CameraCalibrator(matched["calibration"], frame_width=1000, frame_height=1000)
    assert cal_ppm.is_calibrated is True
    assert cal_ppm.distance_meters((0.0, 0.0), (100.0, 0.0)) == 5.0
    assert cal_ppm.speed_kmh((0.0, 0.0), (100.0, 0.0), 1.0) == 18.0

    # 4-point planar homography: unit normalized quad mapped to 10m x 10m ground plane
    cal_hom = CameraCalibrator(
        {
            "method": "homography_4pt",
            "enabled": True,
            "image_points": [
                {"x": 0.0, "y": 0.0},
                {"x": 1.0, "y": 0.0},
                {"x": 1.0, "y": 1.0},
                {"x": 0.0, "y": 1.0},
            ],
            "world_points_m": [
                {"x": 0.0, "y": 0.0},
                {"x": 10.0, "y": 0.0},
                {"x": 10.0, "y": 10.0},
                {"x": 0.0, "y": 10.0},
            ],
        },
        frame_width=1000,
        frame_height=1000,
    )
    assert cal_hom.is_calibrated is True
    assert abs(cal_hom.distance_meters((0.0, 500.0), (500.0, 500.0)) - 5.0) < 0.05


def test_collision_predictor_tcpa_dcpa_receding_and_moto_car_pair():
    predictor = CollisionPredictor(lookahead_sec=4.0)

    # 1. Receding motorcycle and car moving away from each other -> suppressed
    moto_away = TrackState(
        track_id=10,
        object_class="motorcycle",
        points=deque([
            TrackPoint(0, 0.0, 200.0, 200.0, [180, 180, 220, 220], 0.9),
            TrackPoint(5, 0.5, 170.0, 200.0, [150, 180, 190, 220], 0.9),
        ]),
    )
    car_away = TrackState(
        track_id=11,
        object_class="car",
        points=deque([
            TrackPoint(0, 0.0, 260.0, 200.0, [220, 170, 300, 230], 0.92),
            TrackPoint(5, 0.5, 300.0, 200.0, [260, 170, 340, 230], 0.92),
        ]),
    )
    assert predictor.evaluate_tracks([moto_away, car_away]) == []

    # 2. Approaching motorcycle & car with crossing paths -> HIGH/MEDIUM with TCPA & risk_score
    moto_hit = TrackState(
        track_id=18,
        object_class="motorcycle",
        points=deque([
            TrackPoint(0, 0.0, 100.0, 200.0, [85, 180, 115, 220], 0.9),
            TrackPoint(5, 0.5, 140.0, 200.0, [125, 180, 155, 220], 0.9),
        ]),
    )
    car_hit = TrackState(
        track_id=12,
        object_class="car",
        points=deque([
            TrackPoint(0, 0.0, 210.0, 120.0, [180, 90, 240, 150], 0.92),
            TrackPoint(5, 0.5, 210.0, 165.0, [180, 135, 240, 195], 0.92),
        ]),
    )
    results = predictor.evaluate_tracks([moto_hit, car_hit])
    assert len(results) == 1
    res = results[0]
    assert res.risk_level in {"MEDIUM", "HIGH"}
    assert res.is_approaching is True
    assert res.time_to_conflict_sec is not None
    assert res.risk_score > 0
    assert "#18" in res.explanation or "#12" in res.explanation


def test_risk_service_temporal_persistence_and_hysteresis():
    from app.services.risk_service import RiskService

    # Moderate approaching pair (TCPA > 1.0s so acute HIGH bypass does not trigger)
    risk_svc = RiskService(cooldown_sec=3.0, persistence_required=2)
    ped = TrackState(
        track_id=31,
        object_class="person",
        points=deque([
            TrackPoint(0, 0.0, 100.0, 200.0, [90, 175, 110, 225], 0.9),
            TrackPoint(5, 0.5, 108.0, 200.0, [98, 175, 118, 225], 0.9),
        ]),
    )
    car = TrackState(
        track_id=32,
        object_class="car",
        points=deque([
            TrackPoint(0, 0.0, 320.0, 200.0, [290, 170, 350, 230], 0.92),
            TrackPoint(5, 0.5, 290.0, 200.0, [260, 170, 320, 230], 0.92),
        ]),
    )

    first = risk_svc.evaluate_frame_risks([ped, car], video_time_sec=1.0)
    second = risk_svc.evaluate_frame_risks([ped, car], video_time_sec=1.5)
    assert len(first) == 0  # Held until persistence_required=2 consecutive evaluations
    assert len(second) == 1

    # Clearing active tracks resets streak hysteresis
    cleared = risk_svc.evaluate_frame_risks([], video_time_sec=2.0)
    assert cleared == []
    assert risk_svc._pair_streaks == {}


def test_video_list_timeline_endpoint_and_bytetrack_yaml(
    client, test_db_session_factory, tmp_path, monkeypatch
):
    from pathlib import Path
    from app.ai.detector import build_bytetrack_yaml

    yaml_path = Path(build_bytetrack_yaml())
    assert yaml_path.exists()
    content = yaml_path.read_text(encoding="utf-8")
    assert "tracker_type: bytetrack" in content

    monkeypatch.setattr(video_service, "SessionLocal", test_db_session_factory)
    sample_mp4 = create_sample_mp4(tmp_path / "tl_test.mp4", frames=4, width=320, height=240)
    with sample_mp4.open("rb") as fh:
        up = client.post("/api/videos/upload", files={"file": ("tl_test.mp4", fh, "video/mp4")})
    assert up.status_code == 201
    video_id = up.json()["video_id"]

    class _SimpleDet:
        def load_model(self):
            return True

        def track_frame(self, frame, conf_threshold=None):
            return [
                FrameDetection(
                    object_class="car",
                    coco_class_id=2,
                    confidence=0.9,
                    bounding_box=[50.0, 50.0, 130.0, 110.0],
                    center=(90.0, 80.0),
                    track_id=7,
                )
            ]

    monkeypatch.setattr(
        video_service.detection_service,
        "create_session_detector",
        lambda confidence_threshold=None: _SimpleDet(),
    )

    proc = client.post(f"/api/videos/{video_id}/process", json={})
    assert proc.status_code == 202

    jobs_res = client.get("/api/videos")
    assert jobs_res.status_code == 200
    assert any(j["video_id"] == video_id for j in jobs_res.json())

    tl_res = client.get(f"/api/videos/{video_id}/timeline")
    assert tl_res.status_code == 200
    tl = tl_res.json()
    assert tl["video_id"] == video_id
    assert len(tl["frames"]) >= 1
    assert tl["frames"][0]["detections"][0]["tid"] == 7


def test_daily_trends_date_filtering_and_reprocess_deduplication(
    client, test_db_session_factory, tmp_path, monkeypatch
):
    monkeypatch.setattr(video_service, "SessionLocal", test_db_session_factory)

    client.post(
        "/api/cameras",
        json={
            "id": "CAM-DEDUP-01",
            "name": "Dedup Junction",
            "intersection": "MG Road",
            "location": "Bengaluru",
            "latitude": 12.9756,
            "longitude": 77.6066,
            "status": "ONLINE",
        },
    )

    sample_mp4 = create_sample_mp4(tmp_path / "dup.mp4", frames=6, width=640, height=480)

    class _CrossingPairDet:
        def __init__(self):
            self.step = 0

        def load_model(self):
            return True

        def track_frame(self, frame, conf_threshold=None):
            self.step += 1
            x_moto = 320.0 - self.step * 30.0
            x_ped = 120.0 + self.step * 15.0
            return [
                FrameDetection(
                    object_class="person",
                    coco_class_id=0,
                    confidence=0.9,
                    bounding_box=[x_ped - 15, 200.0, x_ped + 15, 270.0],
                    center=(x_ped, 235.0),
                    track_id=101,
                ),
                FrameDetection(
                    object_class="motorcycle",
                    coco_class_id=3,
                    confidence=0.89,
                    bounding_box=[x_moto - 20, 210.0, x_moto + 20, 260.0],
                    center=(x_moto, 235.0),
                    track_id=202,
                ),
            ]

    monkeypatch.setattr(
        video_service.detection_service,
        "create_session_detector",
        lambda confidence_threshold=None: _CrossingPairDet(),
    )

    # First upload + process
    with sample_mp4.open("rb") as fh:
        up1 = client.post(
            "/api/videos/upload",
            data={"camera_id": "CAM-DEDUP-01"},
            files={"file": ("dup.mp4", fh, "video/mp4")},
        )
    vid1 = up1.json()["video_id"]
    client.post(f"/api/videos/{vid1}/process", json={})

    inc_after_1 = len(client.get("/api/incidents").json())
    assert inc_after_1 >= 1

    # Duplicate /process call WITHOUT force_reprocess must NOT duplicate incidents
    client.post(f"/api/videos/{vid1}/process", json={})
    assert len(client.get("/api/incidents").json()) == inc_after_1

    # Force reprocess MUST replace rather than double prior incidents on vid1
    client.post(f"/api/videos/{vid1}/process", json={"force_reprocess": True})
    assert len(client.get("/api/incidents").json()) == inc_after_1

    # Uploading the exact same MP4 bytes a second time deduplicates completed jobs in analytics
    with sample_mp4.open("rb") as fh:
        up2 = client.post(
            "/api/videos/upload",
            data={"camera_id": "CAM-DEDUP-01"},
            files={"file": ("dup_copy.mp4", fh, "video/mp4")},
        )
    vid2 = up2.json()["video_id"]
    client.post(f"/api/videos/{vid2}/process", json={})

    ov = client.get("/api/analytics/overview?range=today").json()
    assert ov["unique_videos_processed"] == 1
    assert ov["unique_pedestrians_tracked"] == 1
    assert ov["unique_by_class"]["motorcycle"] == 1

    daily = client.get("/api/analytics/daily-trends?range=today").json()
    assert daily["total_days"] == 1
    row = daily["trends"][0]
    assert row["pedestrians"] >= 3
    assert row["motorcycles"] >= 3
    assert row["unique_pedestrians"] == 1
    assert row["unique_motorcycles"] == 1

    empty_custom = client.get(
        "/api/analytics/daily-trends?range=custom&start_date=2099-01-01&end_date=2099-01-02"
    ).json()
    assert empty_custom["total_days"] == 0
    assert empty_custom["trends"] == []


def test_camera_gps_pending_and_proximity_hotspot_clustering(client, test_db_session_factory):
    from app.models.incident import Incident

    # Two nearby cameras (~180m apart)
    client.post(
        "/api/cameras",
        json={
            "id": "CAM-GEO-1",
            "name": "Junction A",
            "intersection": "Gate A",
            "location": "City",
            "latitude": 12.9716,
            "longitude": 77.5946,
            "status": "ONLINE",
        },
    )
    client.post(
        "/api/cameras",
        json={
            "id": "CAM-GEO-2",
            "name": "Junction B",
            "intersection": "Gate B",
            "location": "City",
            "latitude": 12.9728,
            "longitude": 77.5952,
            "status": "ONLINE",
        },
    )
    # Camera with GPS pending (must NOT invent coordinates)
    pending_res = client.post(
        "/api/cameras",
        json={
            "id": "CAM-GEO-PENDING",
            "name": "Unsurveyed Node",
            "intersection": "Gate C",
            "location": "City",
            "gps_available": False,
            "status": "OFFLINE",
        },
    )
    assert pending_res.status_code == 201
    p_body = pending_res.json()
    assert p_body["gps_available"] is False
    assert p_body["latitude"] is None
    assert p_body["longitude"] is None

    db = test_db_session_factory()
    try:
        db.add(
            Incident(
                id="INC-GEO-1",
                owner_uid="test-uid-001",
                camera_id="CAM-GEO-1",
                risk_level="HIGH",
                confidence=0.9,
                description="Test geo cluster 1",
            )
        )
        db.add(
            Incident(
                id="INC-GEO-2",
                owner_uid="test-uid-001",
                camera_id="CAM-GEO-2",
                risk_level="MEDIUM",
                confidence=0.8,
                description="Test geo cluster 2",
            )
        )
        db.add(
            Incident(
                id="INC-UNASSIGNED-1",
                owner_uid="test-uid-001",
                camera_id=None,
                risk_level="LOW",
                confidence=0.7,
                description="Standalone upload incident",
            )
        )
        db.commit()
    finally:
        db.close()

    hs = client.get("/api/analytics/hotspots").json()
    assert hs["gps_pending_cameras"] == 1
    assert hs["unassigned_incidents"] == 1
    assert len(hs["hotspot_zones"]) == 1
    zone = hs["hotspot_zones"][0]
    assert zone["risk_level"] == "HIGH"
    assert zone["total_incidents"] == 2
    assert set(zone["camera_ids"]) == {"CAM-GEO-1", "CAM-GEO-2"}


def test_cross_user_isolation_for_cameras_videos_incidents_and_analytics(
    client, test_db_session_factory, tmp_path, monkeypatch
):
    from app.models.incident import Incident

    monkeypatch.setattr(video_service, "SessionLocal", test_db_session_factory)

    # User A registers a camera, uploads a video, and gets an incident
    cam_res = client.post(
        "/api/cameras",
        json={
            "id": "CAM-USER-A",
            "name": "User A Camera",
            "intersection": "Silk Board",
            "location": "Bengaluru",
            "latitude": 12.9177,
            "longitude": 77.6238,
            "status": "ONLINE",
        },
    )
    assert cam_res.status_code == 201

    sample_mp4 = create_sample_mp4(tmp_path / "user_a.mp4", frames=4, width=320, height=240)
    with sample_mp4.open("rb") as fh:
        up = client.post(
            "/api/videos/upload",
            data={"camera_id": "CAM-USER-A"},
            files={"file": ("user_a.mp4", fh, "video/mp4")},
        )
    assert up.status_code == 201
    vid_a = up.json()["video_id"]

    db = test_db_session_factory()
    try:
        db.add(
            Incident(
                id="INC-USER-A-1",
                owner_uid="test-uid-001",
                camera_id="CAM-USER-A",
                video_id=vid_a,
                risk_level="HIGH",
                confidence=0.9,
                description="Private incident belonging to User A",
            )
        )
        db.commit()
    finally:
        db.close()

    # Switch authenticated dependency override to User B
    user_b = AuthenticatedUser(
        uid="test-uid-002",
        email="other@crossguard.ai",
        name="Other Operator",
        email_verified=True,
    )
    app.dependency_overrides[get_current_user] = lambda: user_b

    assert client.get("/api/cameras").json() == []
    assert client.get("/api/cameras/CAM-USER-A").status_code == 404
    assert client.put("/api/cameras/CAM-USER-A", json={"status": "OFFLINE"}).status_code == 404
    assert client.delete("/api/cameras/CAM-USER-A").status_code == 404
    assert client.get(f"/api/videos/{vid_a}/status").status_code == 404
    assert client.get(f"/api/videos/{vid_a}/timeline").status_code == 404
    assert client.post(f"/api/videos/{vid_a}/process", json={}).status_code == 404
    assert client.get("/api/videos").json() == []
    assert client.get("/api/incidents").json() == []
    assert client.get("/api/incidents/INC-USER-A-1").status_code == 404
    assert (
        client.patch(
            "/api/incidents/INC-USER-A-1/status", json={"processing_status": "Resolved"}
        ).status_code
        == 404
    )
    ov_b = client.get("/api/analytics/overview").json()
    assert ov_b["total_cameras"] == 0
    assert ov_b["total_incidents"] == 0


def test_interrupted_video_job_retry_and_oversized_upload_rejection(
    client, test_db_session_factory, tmp_path, monkeypatch
):
    from app.config import settings
    from app.models.incident import VideoJob

    monkeypatch.setattr(video_service, "SessionLocal", test_db_session_factory)

    # Oversized upload rejected with 413 Request Entity Too Large
    monkeypatch.setattr(settings, "MAX_UPLOAD_SIZE_MB", 0)
    sample_mp4 = create_sample_mp4(tmp_path / "retry.mp4", frames=4, width=320, height=240)
    with sample_mp4.open("rb") as fh:
        too_big = client.post(
            "/api/videos/upload",
            files={"file": ("retry.mp4", fh, "video/mp4")},
        )
    assert too_big.status_code == 413

    # Restore size limit and upload normally
    monkeypatch.setattr(settings, "MAX_UPLOAD_SIZE_MB", 250)
    with sample_mp4.open("rb") as fh:
        up = client.post(
            "/api/videos/upload",
            files={"file": ("retry.mp4", fh, "video/mp4")},
        )
    assert up.status_code == 201
    vid = up.json()["video_id"]

    # Simulate interrupted PROCESSING state (e.g. server crash mid-job)
    db = test_db_session_factory()
    try:
        job = db.query(VideoJob).filter(VideoJob.id == vid).first()
        job.status = "PROCESSING"
        db.commit()
    finally:
        db.close()

    # Normal process call refuses 409 Conflict; explicit force_reprocess=True recovers cleanly
    conflict = client.post(f"/api/videos/{vid}/process", json={})
    assert conflict.status_code == 409

    monkeypatch.setattr(
        video_service.detection_service,
        "create_session_detector",
        lambda confidence_threshold=None: YOLO11Detector(),
    )
    monkeypatch.setattr(YOLO11Detector, "load_model", lambda self: True)
    monkeypatch.setattr(YOLO11Detector, "track_frame", lambda self, frame, conf_threshold=None: ([], 1.0))

    retry_res = client.post(f"/api/videos/{vid}/process", json={"force_reprocess": True})
    assert retry_res.status_code == 202
    final_st = client.get(f"/api/videos/{vid}/status").json()
    assert final_st["status"] == "COMPLETED"


def test_parallel_lanes_seated_rider_and_vehicle_class_nms_dedup():
    import torch

    predictor = CollisionPredictor(lookahead_sec=4.0)

    # 1. Parallel same-direction lanes: motorcycle and car travelling side-by-side downward
    moto_lane = TrackState(
        track_id=501,
        object_class="motorcycle",
        points=deque([
            TrackPoint(0, 0.0, 200.0, 100.0, [185, 80, 215, 120], 0.88),
            TrackPoint(5, 0.5, 200.0, 160.0, [185, 140, 215, 180], 0.88),
        ]),
    )
    car_lane = TrackState(
        track_id=502,
        object_class="car",
        points=deque([
            TrackPoint(0, 0.0, 285.0, 100.0, [255, 75, 315, 125], 0.91),
            TrackPoint(5, 0.5, 282.0, 165.0, [252, 140, 312, 190], 0.91),
        ]),
    )
    assert predictor.evaluate_tracks([moto_lane, car_lane]) == []

    # 2. Seated rider torso sitting above motorcycle bbox moving at aligned velocity -> suppressed
    rider_torso = TrackState(
        track_id=503,
        object_class="person",
        points=deque([
            TrackPoint(0, 0.0, 400.0, 220.0, [375, 160, 425, 280], 0.85),
            TrackPoint(5, 0.5, 400.0, 240.0, [375, 180, 425, 300], 0.85),
        ]),
    )
    scooter_lower = TrackState(
        track_id=504,
        object_class="motorcycle",
        points=deque([
            TrackPoint(0, 0.0, 402.0, 290.0, [372, 245, 432, 335], 0.80),
            TrackPoint(5, 0.5, 402.0, 310.0, [372, 265, 432, 355], 0.80),
        ]),
    )
    assert predictor.evaluate_tracks([rider_torso, scooter_lower]) == []

    # 3. Cross-class NMS deduplicates overlapping car+bus on the same body while preserving person+motorcycle
    detector = YOLO11Detector()
    fake_boxes = SimpleNamespace(
        xyxy=torch.tensor([
            [100.0, 100.0, 220.0, 240.0],  # bus
            [105.0, 105.0, 218.0, 238.0],  # overlapping duplicate car on same bus
            [300.0, 150.0, 340.0, 230.0],  # person
            [295.0, 190.0, 345.0, 260.0],  # overlapping motorcycle
        ]),
        conf=torch.tensor([0.82, 0.72, 0.86, 0.79]),
        cls=torch.tensor([5.0, 2.0, 0.0, 3.0]),
        id=torch.tensor([1.0, 2.0, 3.0, 4.0]),
    )
    parsed = detector._parse_results([SimpleNamespace(boxes=fake_boxes)])
    classes = [d.object_class for d in parsed]
    assert "bus" in classes
    assert "car" not in classes
    assert "person" in classes and "motorcycle" in classes


def test_tracker_occlusion_reassociation_direction_and_acceleration():
    from app.ai.tracker import ByteTrackTrajectoryStore

    store = ByteTrackTrajectoryStore(history_len=30, frame_width=800, frame_height=600)

    # Track #10 moves East with positive acceleration across frames 0..6
    samples = [
        (0, 0.0, 100.0, 200.0),
        (2, 0.2, 110.0, 200.0),
        (4, 0.4, 126.0, 200.0),
        (6, 0.6, 150.0, 200.0),
    ]
    for fidx, ts, x, y in samples:
        det = FrameDetection(
            object_class="car",
            coco_class_id=2,
            confidence=0.90,
            bounding_box=[x - 30, y - 20, x + 30, y + 20],
            center=(x, y),
            track_id=10,
        )
        store.update([det], frame_index=fidx, timestamp_sec=ts)

    tr = store.tracks[10]
    assert tr.movement_direction() == "E"
    assert tr.estimate_acceleration_px_per_sec2() > 0.0

    # Brief 4-frame occlusion (frames 8, 10 skipped), ByteTrack emits new ID 99 at projected East position
    reappear = FrameDetection(
        object_class="car",
        coco_class_id=2,
        confidence=0.88,
        bounding_box=[190.0 - 30, 200.0 - 20, 190.0 + 30, 200.0 + 20],
        center=(190.0, 200.0),
        track_id=99,
    )
    store.update([reappear], frame_index=10, timestamp_sec=1.0)

    # Reassociation keeps canonical track ID 10 and avoids phantom unique track
    assert reappear.track_id == 10
    assert store.id_reassociations == 1
    assert len(store.tracks) == 1


def test_phase5_multi_scenario_collision_matrix():
    predictor = CollisionPredictor(lookahead_sec=4.0, proximity_high_px=95.0, proximity_medium_px=185.0)

    # 1. Car vs Car approaching intersection orthogonally -> HIGH/MEDIUM
    car_east = TrackState(
        track_id=1,
        object_class="car",
        points=deque([
            TrackPoint(0, 0.0, 120.0, 250.0, [90, 230, 150, 270], 0.9),
            TrackPoint(5, 0.5, 175.0, 250.0, [145, 230, 205, 270], 0.9),
        ]),
    )
    car_south = TrackState(
        track_id=2,
        object_class="car",
        points=deque([
            TrackPoint(0, 0.0, 260.0, 140.0, [235, 110, 285, 170], 0.9),
            TrackPoint(5, 0.5, 260.0, 195.0, [235, 165, 285, 225], 0.9),
        ]),
    )
    car_car = predictor.evaluate_tracks([car_east, car_south])
    assert len(car_car) == 1
    assert car_car[0].risk_level in {"HIGH", "MEDIUM"}

    # 2. Bus vs Pedestrian crossing in front -> HIGH
    bus_east = TrackState(
        track_id=3,
        object_class="bus",
        points=deque([
            TrackPoint(0, 0.0, 100.0, 300.0, [60, 265, 140, 335], 0.92),
            TrackPoint(5, 0.5, 160.0, 300.0, [120, 265, 200, 335], 0.92),
        ]),
    )
    ped_cross = TrackState(
        track_id=4,
        object_class="person",
        points=deque([
            TrackPoint(0, 0.0, 250.0, 240.0, [240, 215, 260, 265], 0.88),
            TrackPoint(5, 0.5, 250.0, 265.0, [240, 240, 260, 290], 0.88),
        ]),
    )
    bus_ped = predictor.evaluate_tracks([bus_east, ped_cross])
    assert len(bus_ped) == 1
    assert bus_ped[0].risk_level == "HIGH"

    # 3. Truck vs Motorcycle crossing conflict -> HIGH/MEDIUM
    truck = TrackState(
        track_id=5,
        object_class="truck",
        points=deque([
            TrackPoint(0, 0.0, 400.0, 300.0, [360, 265, 440, 335], 0.91),
            TrackPoint(5, 0.5, 345.0, 300.0, [305, 265, 385, 335], 0.91),
        ]),
    )
    moto = TrackState(
        track_id=6,
        object_class="motorcycle",
        points=deque([
            TrackPoint(0, 0.0, 265.0, 240.0, [250, 220, 280, 260], 0.87),
            TrackPoint(5, 0.5, 265.0, 275.0, [250, 255, 280, 295], 0.87),
        ]),
    )
    truck_moto = predictor.evaluate_tracks([truck, moto])
    assert len(truck_moto) == 1
    assert truck_moto[0].risk_level in {"HIGH", "MEDIUM"}

    # 4. Receding Truck vs Motorcycle -> suppressed
    truck_away = TrackState(
        track_id=7,
        object_class="truck",
        points=deque([
            TrackPoint(0, 0.0, 350.0, 300.0, [310, 265, 390, 335], 0.91),
            TrackPoint(5, 0.5, 410.0, 300.0, [370, 265, 450, 335], 0.91),
        ]),
    )
    moto_away = TrackState(
        track_id=8,
        object_class="motorcycle",
        points=deque([
            TrackPoint(0, 0.0, 220.0, 300.0, [205, 280, 235, 320], 0.87),
            TrackPoint(5, 0.5, 160.0, 300.0, [145, 280, 175, 320], 0.87),
        ]),
    )
    assert predictor.evaluate_tracks([truck_away, moto_away]) == []


def test_phase5_analytics_endpoints_incident_validation_and_processed_video(
    client, test_db_session_factory, tmp_path, monkeypatch
):
    from app.ai.detector import FrameDetection

    monkeypatch.setattr(video_service, "SessionLocal", test_db_session_factory)
    monkeypatch.setattr(
        video_service.detection_service,
        "create_session_detector",
        lambda confidence_threshold=None: YOLO11Detector(),
    )
    monkeypatch.setattr(YOLO11Detector, "load_model", lambda self: True)

    frame_counter = {"n": 0}

    def fake_track(self, frame, conf_threshold=None):
        n = frame_counter["n"]
        frame_counter["n"] += 1
        # Converging car & pedestrian to trigger an incident + latency measurement
        ped_x = 200.0 - n * 6.0
        car_x = 120.0 + n * 10.0
        return [
            FrameDetection(
                object_class="person",
                coco_class_id=0,
                confidence=0.88,
                bounding_box=[ped_x - 10, 140.0, ped_x + 10, 190.0],
                center=(ped_x, 165.0),
                track_id=101,
            ),
            FrameDetection(
                object_class="car",
                coco_class_id=2,
                confidence=0.92,
                bounding_box=[car_x - 25, 145.0, car_x + 25, 185.0],
                center=(car_x, 165.0),
                track_id=102,
            ),
        ], 4.5

    monkeypatch.setattr(YOLO11Detector, "track_frame", fake_track)

    sample_mp4 = create_sample_mp4(tmp_path / "phase5_eval.mp4", frames=8, width=320, height=240)
    with sample_mp4.open("rb") as fh:
        up = client.post("/api/videos/upload", files={"file": ("phase5_eval.mp4", fh, "video/mp4")})
    assert up.status_code == 201
    vid = up.json()["video_id"]

    proc = client.post(f"/api/videos/{vid}/process", json={})
    assert proc.status_code == 202
    assert client.get(f"/api/videos/{vid}/status").json()["status"] == "COMPLETED"

    # Annotated video endpoint & per-video detection stats
    processed_res = client.get(f"/api/videos/{vid}/processed")
    assert processed_res.status_code == 200
    assert "video/mp4" in processed_res.headers.get("content-type", "")
    assert len(processed_res.content) > 100

    vstats = client.get(f"/api/videos/{vid}/detection-stats")
    assert vstats.status_code == 200
    vs_json = vstats.json()
    assert vs_json["unique_tracked_objects"]["total"] == 2
    assert vs_json["avg_confidence_by_class"]["car"] > 0.8

    # Phase 5 analytics endpoints
    det_stats = client.get("/api/analytics/detection-stats").json()
    assert det_stats["videos_measured"] == 1
    assert det_stats["total_unique_tracked"] == 2

    trk_perf = client.get("/api/analytics/tracking-performance").json()
    assert trk_perf["total_unique_tracks"] == 2

    lat = client.get("/api/analytics/alert-latency").json()
    assert lat["alerts_measured"] >= 1
    assert lat["avg_alert_latency_ms"] >= 0.0

    # Before operator review, unreviewed alerts are NOT assumed TP
    far_before = client.get("/api/analytics/false-alarm-rate").json()
    assert far_before["total_alerts"] >= 1
    assert far_before["true_positives"] == 0
    assert far_before["validated_samples"] == 0

    # Operator validates incident as true_positive
    incidents = client.get("/api/incidents").json()
    assert len(incidents) >= 1
    inc_id = incidents[0]["id"]
    val_res = client.post(
        f"/api/incidents/{inc_id}/validate",
        json={"validation_status": "true_positive", "validation_notes": "Confirmed near-miss"},
    )
    assert val_res.status_code == 200
    assert val_res.json()["validation_status"] == "true_positive"

    far_after = client.get("/api/analytics/false-alarm-rate").json()
    assert far_after["true_positives"] == 1
    assert far_after["validated_samples"] == 1


def test_phase5_ground_truth_annotations_and_evaluation_pipeline(
    client, test_db_session_factory, tmp_path, monkeypatch
):
    from app.ai.detector import FrameDetection

    monkeypatch.setattr(video_service, "SessionLocal", test_db_session_factory)
    monkeypatch.setattr(YOLO11Detector, "load_model", lambda self: True)
    monkeypatch.setattr(
        YOLO11Detector,
        "track_frame",
        lambda self, frame, conf_threshold=None, tracker_config=None, imgsz=None: (
            [
                FrameDetection(
                    object_class="car",
                    coco_class_id=2,
                    confidence=0.91,
                    bounding_box=[40.0, 40.0, 120.0, 100.0],
                    center=(80.0, 70.0),
                    track_id=1,
                )
            ],
            5.0,
        ),
    )

    sample_mp4 = create_sample_mp4(tmp_path / "gt_eval.mp4", frames=4, width=320, height=240)
    with sample_mp4.open("rb") as fh:
        up = client.post("/api/videos/upload", files={"file": ("gt_eval.mp4", fh, "video/mp4")})
    assert up.status_code == 201
    vid = up.json()["video_id"]

    # Initially no accuracy data
    acc_empty = client.get("/api/analytics/detection-accuracy").json()
    assert acc_empty["status"] == "INSUFFICIENT DATA"

    # Create ground-truth annotation for frame 0
    ann_res = client.post(
        "/api/evaluation/annotations",
        json={
            "video_id": vid,
            "frame_index": 0,
            "timestamp_sec": 0.0,
            "frame_width": 320,
            "frame_height": 240,
            "annotations": [
                {"object_class": "car", "bbox": [42.0, 42.0, 118.0, 98.0], "track_id": 1}
            ],
            "notes": "Sample GT box",
        },
    )
    assert ann_res.status_code == 201
    ann_id = ann_res.json()["id"]

    anns = client.get("/api/evaluation/annotations").json()
    assert len(anns) == 1

    # Run evaluation for two configs
    run1 = client.post(
        "/api/evaluation/run",
        json={"video_id": vid, "config_label": "phase4_baseline", "imgsz": 640, "conf_threshold": 0.35},
    )
    assert run1.status_code == 201
    assert run1.json()["precision"] == 1.0
    assert run1.json()["recall"] == 1.0

    run2 = client.post(
        "/api/evaluation/run",
        json={"video_id": vid, "config_label": "phase5_tuned", "imgsz": 960, "conf_threshold": 0.25},
    )
    assert run2.status_code == 201

    results = client.get("/api/evaluation/results").json()
    assert len(results) == 2

    acc_done = client.get("/api/analytics/detection-accuracy").json()
    assert acc_done["status"] == "VALIDATED"
    assert acc_done["precision"] == 1.0
    assert acc_done["map50"] > 0.9

    cmp_res = client.get("/api/analytics/model-comparison").json()
    assert len(cmp_res["models"]) == 2

    del_res = client.delete(f"/api/evaluation/annotations/{ann_id}")
    assert del_res.status_code == 204


def test_indian_vehicle_uncertain_truck_classification_guard():
    import torch

    class _Boxes:
        def __init__(self, xyxy, conf, cls):
            self.xyxy = torch.tensor(xyxy, dtype=torch.float32)
            self.conf = torch.tensor(conf, dtype=torch.float32)
            self.cls = torch.tensor(cls, dtype=torch.float32)
            self.id = None

    class _Result:
        def __init__(self, boxes):
            self.boxes = boxes
            self.orig_shape = (720, 1280)

    detector = YOLO11Detector()
    # Standard COCO detector (custom_rickshaw_supported=False)
    # 1. Moderate-confidence compact 'truck' (typical auto-rickshaw false truck) -> unknown_vehicle
    # 2. High-confidence large 'truck' -> verified truck
    res = _Result(
        _Boxes(
            xyxy=[
                [100.0, 200.0, 190.0, 310.0],  # compact upright 90x110 (aspect ~0.82)
                [400.0, 150.0, 760.0, 420.0],  # large truck 360x270
            ],
            conf=[0.46, 0.84],
            cls=[7, 7],  # COCO class 7 = truck
        )
    )
    parsed = detector._parse_results([res])
    assert len(parsed) == 2

    by_raw = sorted(parsed, key=lambda d: d.confidence)
    uncertain_det, verified_truck = by_raw[0], by_raw[1]

    assert uncertain_det.object_class == "unknown_vehicle"
    assert uncertain_det.raw_class == "truck"
    assert uncertain_det.classification_verified is False

    assert verified_truck.object_class == "truck"
    assert verified_truck.raw_class == "truck"
    assert verified_truck.classification_verified is True


def test_demo_data_reset_backup_and_post_reset_upload(
    client, test_db_session_factory, tmp_path, monkeypatch
):
    from pathlib import Path
    from app.config import settings
    from scripts.reset_demo_data import run_demo_reset

    monkeypatch.setattr(video_service, "SessionLocal", test_db_session_factory)
    monkeypatch.setattr(
        video_service.detection_service,
        "create_session_detector",
        lambda confidence_threshold=None: YOLO11Detector(),
    )
    monkeypatch.setattr(YOLO11Detector, "load_model", lambda self: True)
    monkeypatch.setattr(YOLO11Detector, "track_frame", lambda self, frame, conf_threshold=None: ([], 2.0))

    # Create a camera and upload+process a video in the isolated test environment
    cam_res = client.post(
        "/api/cameras",
        json={"id": "CAM-RESET-01", "name": "Reset Test Cam", "location": "Test", "status": "ONLINE"},
    )
    assert cam_res.status_code == 201

    sample_mp4 = create_sample_mp4(tmp_path / "before_reset.mp4", frames=4, width=320, height=240)
    with sample_mp4.open("rb") as fh:
        up = client.post(
            "/api/videos/upload",
            data={"camera_id": "CAM-RESET-01"},
            files={"file": ("before_reset.mp4", fh, "video/mp4")},
        )
    assert up.status_code == 201
    vid = up.json()["video_id"]
    assert client.post(f"/api/videos/{vid}/process", json={}).status_code == 202
    assert client.get(f"/api/videos/{vid}/status").json()["status"] == "COMPLETED"

    # Locate the isolated test DB, upload_dir, and processed_dir
    db_path = Path(test_db_session_factory.kw["bind"].url.database).resolve()
    upload_dir = Path(settings.UPLOAD_DIR).resolve()
    processed_dir = Path(settings.PROCESSED_DIR).resolve()
    backup_dir = tmp_path / "backups"
    (upload_dir / ".gitkeep").write_text("", encoding="utf-8")
    (processed_dir / ".gitkeep").write_text("", encoding="utf-8")

    # 1. Dry-run leaves records intact
    dry = run_demo_reset(db_path, upload_dir, processed_dir, backup_dir, dry_run=True)
    assert dry["dry_run"] is True
    assert dry["backup_path"] is None
    assert dry["table_row_counts_before"]["cameras"] == 1
    assert dry["table_row_counts_before"]["video_jobs"] == 1

    # 2. Execute reset creates backup, clears tables & files, preserves .gitkeep
    executed = run_demo_reset(db_path, upload_dir, processed_dir, backup_dir, dry_run=False)
    assert executed["dry_run"] is False
    assert executed["backup_path"] is not None
    assert Path(executed["backup_path"]).is_file()
    assert executed["table_row_counts_after"]["cameras"] == 0
    assert executed["table_row_counts_after"]["video_jobs"] == 0
    assert (upload_dir / ".gitkeep").is_file()
    assert (processed_dir / ".gitkeep").is_file()

    # 3. Clean empty states via API
    assert client.get("/api/cameras").json() == []
    assert client.get("/api/videos").json() == []
    assert client.get("/api/incidents").json() == []
    ov = client.get("/api/analytics/overview").json()
    assert ov["total_videos_processed"] == 0
    assert ov["total_incidents"] == 0

    # 4. New video upload & processing still works cleanly after reset
    with sample_mp4.open("rb") as fh:
        up2 = client.post(
            "/api/videos/upload",
            files={"file": ("after_reset.mp4", fh, "video/mp4")},
        )
    assert up2.status_code == 201
    vid2 = up2.json()["video_id"]
    assert client.post(f"/api/videos/{vid2}/process", json={}).status_code == 202
    assert client.get(f"/api/videos/{vid2}/status").json()["status"] == "COMPLETED"





