# CROSSGUARD AI – Custom Indian Road Traffic YOLO11 Training & Evaluation Guide

Standard COCO `yolo11n.pt` weights do **not** include dedicated classes for **auto-rickshaws** or **e-rickshaws**, and can under-detect small/distant motorcycles and scooters in dense Indian traffic. This guide explains how to train, evaluate, export, and deploy a custom YOLO11 model without changing backend code.

---

## 1. Recommended Appropriately Licensed Datasets

- **IDD (India Driving Dataset)** — IIIT Hyderabad road scenes with Indian vehicles, auto-rickshaws, motorcycles, and pedestrians (review academic/research license terms before commercial use).
- **BDD100K / Mapillary Vistas / Open Images** — supplement pedestrian, bicycle, and motorcycle annotations under their respective dataset licenses.
- **Self-collected Intersection Footage** — annotate locally recorded intersection frames (ensure privacy/blurring compliance).

---

## 2. Dataset Organization & Annotation Format

Use standard Ultralytics YOLO `.txt` annotation format (`<class_id> <x_center> <y_center> <width> <height>`, normalized `0..1`):

```text
datasets/indian_road_traffic/
├── images/
│   ├── train/
│   ├── val/
│   └── test/
└── labels/
    ├── train/
    ├── val/
    └── test/
```

Class mapping defined in [indian_traffic_dataset.yaml](indian_traffic_dataset.yaml):
- `0`: `person`
- `1`: `bicycle`
- `2`: `car`
- `3`: `motorcycle` (label both motorcycles and scooters here, or add a `scooter` alias — `detector.py` maps `scooter` -> `motorcycle` automatically)
- `4`: `bus`
- `5`: `truck`
- `6`: `auto_rickshaw`
- `7`: `e_rickshaw`

---

## 3. Train / Val / Test Splitting (70% / 15% / 15%)

```powershell
cd backend
.\.venv\Scripts\python.exe training\train_and_eval.py split `
  --images path\to\raw_images `
  --labels path\to\raw_labels `
  --out datasets\indian_road_traffic
```

---

## 4. Training Command

Fine-tune `yolo11n.pt` at `imgsz=960` (use a CUDA GPU machine or cloud notebook such as Google Colab / Kaggle for fast training):

```powershell
.\.venv\Scripts\python.exe training\train_and_eval.py train `
  --data training\indian_traffic_dataset.yaml `
  --weights yolo11n.pt `
  --epochs 60 `
  --imgsz 960 `
  --batch 16
```

---

## 5. Validation & Baseline vs Custom Comparison

Evaluate Precision, Recall, `mAP50`, `mAP50-95`, and per-class AP (`motorcycle`, `person`, `auto_rickshaw`, `e_rickshaw`) against baseline `yolo11n.pt` on the **exact same held-out `test` split**:

```powershell
.\.venv\Scripts\python.exe training\train_and_eval.py compare `
  --baseline yolo11n.pt `
  --custom runs\crossguard_indian_traffic\yolo11n_indian_v1\weights\best.pt `
  --data training\indian_traffic_dataset.yaml `
  --imgsz 960
```

For small-object performance analysis, inspect `per_class` `map50` for `motorcycle` and `person`, or slice test images by bounding-box area (`< 32x32 px` small objects) before claiming accuracy gains.

---

## 6. Model Export & Replacement Procedure

1. Optional ONNX export for faster CPU inference:
   ```powershell
   .\.venv\Scripts\python.exe training\train_and_eval.py export `
     --weights runs\crossguard_indian_traffic\yolo11n_indian_v1\weights\best.pt `
     --format onnx `
     --imgsz 960
   ```
2. Copy `best.pt` (or `best.onnx`) into `backend/models/yolo11n_indian_traffic.pt`.
3. Update `backend/.env`:
   ```env
   YOLO_MODEL_PATH=./models/yolo11n_indian_traffic.pt
   ```
4. Restart FastAPI (`uvicorn`). `YOLO11Detector._inspect_model_classes()` reads `model.names` automatically and unlocks `auto_rickshaw` and `e_rickshaw` UI/DB reporting only when those classes exist in the loaded weights.
