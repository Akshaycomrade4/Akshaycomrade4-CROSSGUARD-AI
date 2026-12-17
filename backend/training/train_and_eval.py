"""
CROSSGUARD AI – Custom Indian Traffic YOLO11 Training, Evaluation & Baseline Comparison Pipeline.

Supports:
1. Deterministic train/val/test dataset splitting
2. Fine-tuning YOLO11n on annotated Indian road datasets (including motorcycles, scooters,
   auto-rickshaws, e-rickshaws, cars, buses, trucks, pedestrians)
3. Held-out test evaluation comparing baseline COCO YOLO11n vs custom-trained weights
4. Exporting trained weights (PyTorch / ONNX) for CPU deployment
"""

import argparse
import json
import random
import shutil
from pathlib import Path
from typing import Dict, List


IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}


def split_dataset(
    raw_images_dir: Path,
    raw_labels_dir: Path,
    output_dir: Path,
    train_ratio: float = 0.7,
    val_ratio: float = 0.15,
    seed: int = 42,
) -> Dict[str, int]:
    """Split YOLO images + annotation .txt files into train / val / test directories."""
    images = sorted(
        [p for p in raw_images_dir.iterdir() if p.suffix.lower() in IMAGE_EXTENSIONS]
    )
    if not images:
        raise FileNotFoundError(f"No images found in {raw_images_dir}")

    rng = random.Random(seed)
    rng.shuffle(images)

    n_total = len(images)
    n_train = int(n_total * train_ratio)
    n_val = int(n_total * val_ratio)

    splits = {
        "train": images[:n_train],
        "val": images[n_train : n_train + n_val],
        "test": images[n_train + n_val :],
    }

    counts: Dict[str, int] = {}
    for split_name, files in splits.items():
        img_out = output_dir / "images" / split_name
        lbl_out = output_dir / "labels" / split_name
        img_out.mkdir(parents=True, exist_ok=True)
        lbl_out.mkdir(parents=True, exist_ok=True)

        for img_path in files:
            shutil.copy2(img_path, img_out / img_path.name)
            label_src = raw_labels_dir / f"{img_path.stem}.txt"
            if label_src.is_file():
                shutil.copy2(label_src, lbl_out / label_src.name)
            else:
                # Create empty annotation file for background frames
                (lbl_out / f"{img_path.stem}.txt").write_text("", encoding="utf-8")

        counts[split_name] = len(files)

    return counts


def train_custom_model(
    data_yaml: Path,
    base_weights: str = "yolo11n.pt",
    epochs: int = 60,
    imgsz: int = 960,
    batch: int = 16,
    project: str = "runs/crossguard_indian_traffic",
    name: str = "yolo11n_indian_v1",
) -> Path:
    """Fine-tune YOLO11 on custom Indian road traffic annotations."""
    from ultralytics import YOLO

    model = YOLO(base_weights)
    results = model.train(
        data=str(data_yaml),
        epochs=epochs,
        imgsz=imgsz,
        batch=batch,
        project=project,
        name=name,
        patience=15,
        mosaic=1.0,
        scale=0.5,
        fliplr=0.5,
        hsv_s=0.6,
        hsv_v=0.4,
    )
    save_dir = Path(getattr(results, "save_dir", Path(project) / name))
    return save_dir / "weights" / "best.pt"


def evaluate_model(
    weights_path: str,
    data_yaml: Path,
    split: str = "test",
    imgsz: int = 960,
) -> Dict[str, object]:
    """Run Ultralytics validation on held-out split and extract Precision/Recall/mAP metrics."""
    from ultralytics import YOLO

    model = YOLO(weights_path)
    metrics = model.val(data=str(data_yaml), split=split, imgsz=imgsz, verbose=True)

    box_metrics = getattr(metrics, "box", None)
    names = getattr(model, "names", {})
    per_class: List[Dict[str, object]] = []

    if box_metrics is not None and hasattr(box_metrics, "ap50"):
        ap50_list = box_metrics.ap50.tolist() if hasattr(box_metrics.ap50, "tolist") else []
        maps_list = box_metrics.maps.tolist() if hasattr(box_metrics, "maps") else []
        for idx, ap50 in enumerate(ap50_list):
            per_class.append(
                {
                    "class_id": idx,
                    "class_name": names.get(idx, str(idx)),
                    "map50": round(float(ap50), 4),
                    "map50_95": round(float(maps_list[idx]), 4) if idx < len(maps_list) else None,
                }
            )

    return {
        "weights": weights_path,
        "split": split,
        "imgsz": imgsz,
        "precision": round(float(getattr(box_metrics, "mp", 0.0)), 4),
        "recall": round(float(getattr(box_metrics, "mr", 0.0)), 4),
        "map50": round(float(getattr(box_metrics, "map50", 0.0)), 4),
        "map50_95": round(float(getattr(box_metrics, "map", 0.0)), 4),
        "per_class": per_class,
    }


def compare_baseline_vs_custom(
    baseline_weights: str,
    custom_weights: str,
    data_yaml: Path,
    imgsz: int = 960,
) -> Dict[str, object]:
    """Compare baseline YOLO11n and custom-trained weights on the exact same held-out test set."""
    baseline_report = evaluate_model(baseline_weights, data_yaml, split="test", imgsz=imgsz)
    custom_report = evaluate_model(custom_weights, data_yaml, split="test", imgsz=imgsz)
    return {
        "dataset_yaml": str(data_yaml),
        "baseline": baseline_report,
        "custom": custom_report,
    }


def export_model(weights_path: str, export_format: str = "onnx", imgsz: int = 960) -> str:
    """Export trained weights (e.g. ONNX for CPU inference acceleration)."""
    from ultralytics import YOLO

    model = YOLO(weights_path)
    exported_path = model.export(format=export_format, imgsz=imgsz)
    return str(exported_path)


def main() -> None:
    parser = argparse.ArgumentParser(description="CROSSGUARD AI YOLO11 Training & Evaluation")
    sub = parser.add_subparsers(dest="command", required=True)

    p_split = sub.add_parser("split", help="Split raw YOLO dataset into train/val/test")
    p_split.add_argument("--images", type=Path, required=True)
    p_split.add_argument("--labels", type=Path, required=True)
    p_split.add_argument("--out", type=Path, required=True)
    p_split.add_argument("--seed", type=int, default=42)

    p_train = sub.add_parser("train", help="Fine-tune YOLO11 on Indian traffic dataset")
    p_train.add_argument("--data", type=Path, default=Path("training/indian_traffic_dataset.yaml"))
    p_train.add_argument("--weights", type=str, default="yolo11n.pt")
    p_train.add_argument("--epochs", type=int, default=60)
    p_train.add_argument("--imgsz", type=int, default=960)
    p_train.add_argument("--batch", type=int, default=16)

    p_val = sub.add_parser("eval", help="Evaluate model on held-out test split")
    p_val.add_argument("--weights", type=str, required=True)
    p_val.add_argument("--data", type=Path, default=Path("training/indian_traffic_dataset.yaml"))
    p_val.add_argument("--split", type=str, default="test")
    p_val.add_argument("--imgsz", type=int, default=960)

    p_cmp = sub.add_parser("compare", help="Compare baseline YOLO11n vs custom weights on test split")
    p_cmp.add_argument("--baseline", type=str, default="yolo11n.pt")
    p_cmp.add_argument("--custom", type=str, required=True)
    p_cmp.add_argument("--data", type=Path, default=Path("training/indian_traffic_dataset.yaml"))
    p_cmp.add_argument("--imgsz", type=int, default=960)

    p_exp = sub.add_parser("export", help="Export trained model to ONNX or TorchScript")
    p_exp.add_argument("--weights", type=str, required=True)
    p_exp.add_argument("--format", type=str, default="onnx")
    p_exp.add_argument("--imgsz", type=int, default=960)

    args = parser.parse_args()
    if args.command == "split":
        res = split_dataset(args.images, args.labels, args.out, seed=args.seed)
        print(json.dumps(res, indent=2))
    elif args.command == "train":
        best_pt = train_custom_model(
            data_yaml=args.data,
            base_weights=args.weights,
            epochs=args.epochs,
            imgsz=args.imgsz,
            batch=args.batch,
        )
        print(f"Training completed. Best weights: {best_pt}")
    elif args.command == "eval":
        res = evaluate_model(args.weights, args.data, split=args.split, imgsz=args.imgsz)
        print(json.dumps(res, indent=2))
    elif args.command == "compare":
        res = compare_baseline_vs_custom(args.baseline, args.custom, args.data, imgsz=args.imgsz)
        print(json.dumps(res, indent=2))
    elif args.command == "export":
        out = export_model(args.weights, export_format=args.format, imgsz=args.imgsz)
        print(f"Exported model: {out}")


if __name__ == "__main__":
    main()
