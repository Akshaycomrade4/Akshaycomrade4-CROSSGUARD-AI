from collections import defaultdict
import json
import math
import time
from typing import Any, Dict, List, Optional, Tuple
import cv2

from app.ai.detector import ALL_SUPPORTED_CANONICAL_CLASSES, CANONICAL_CLASS_ALIASES, YOLO11Detector, _box_iou
from app.ai.tracker import ByteTrackTrajectoryStore
from app.config import settings


def canonicalize_class(raw_name: str) -> str:
    norm = str(raw_name or "").strip().lower().replace(" ", "_")
    return CANONICAL_CLASS_ALIASES.get(norm, norm)


def _compute_ap_for_class(
    gt_by_frame: Dict[int, List[List[float]]],
    preds_for_class: List[Tuple[int, float, List[float]]],
    iou_thresh: float,
) -> float:
    """Compute VOC/COCO all-point interpolated Average Precision at a single IoU threshold."""
    total_gt = sum(len(boxes) for boxes in gt_by_frame.values())
    if total_gt == 0:
        return 0.0
    if not preds_for_class:
        return 0.0

    sorted_preds = sorted(preds_for_class, key=lambda x: x[1], reverse=True)
    matched: Dict[int, set] = {f: set() for f in gt_by_frame}
    tp_list: List[int] = []
    fp_list: List[int] = []

    for frame_idx, _conf, p_box in sorted_preds:
        gt_boxes = gt_by_frame.get(frame_idx, [])
        best_iou = 0.0
        best_gt_idx = -1
        for g_idx, g_box in enumerate(gt_boxes):
            if g_idx in matched.get(frame_idx, set()):
                continue
            iou = _box_iou(p_box, g_box)
            if iou > best_iou:
                best_iou = iou
                best_gt_idx = g_idx
        if best_iou >= iou_thresh and best_gt_idx >= 0:
            matched.setdefault(frame_idx, set()).add(best_gt_idx)
            tp_list.append(1)
            fp_list.append(0)
        else:
            tp_list.append(0)
            fp_list.append(1)

    cum_tp = 0
    cum_fp = 0
    recalls: List[float] = [0.0]
    precisions: List[float] = [1.0]
    for tp, fp in zip(tp_list, fp_list):
        cum_tp += tp
        cum_fp += fp
        recalls.append(cum_tp / total_gt)
        precisions.append(cum_tp / max(1, cum_tp + cum_fp))
    recalls.append(1.0)
    precisions.append(0.0)

    # Monotonic precision envelope from right to left
    for i in range(len(precisions) - 2, -1, -1):
        precisions[i] = max(precisions[i], precisions[i + 1])

    ap = 0.0
    for i in range(1, len(recalls)):
        if recalls[i] != recalls[i - 1]:
            ap += (recalls[i] - recalls[i - 1]) * precisions[i]
    return ap


def evaluate_detection_predictions(
    ground_truth_frames: List[Dict[str, Any]],
    predictions_by_frame: Dict[int, List[Dict[str, Any]]],
    iou_threshold: float = 0.50,
) -> Dict[str, Any]:
    """
    Evaluate predicted detections against ground-truth frame annotations.
    ground_truth_frames: [{"frame_index": int, "annotations": [{"object_class": str, "bbox": [x1,y1,x2,y2], "track_id"?: int}]}]
    predictions_by_frame: {frame_index: [{"object_class": str, "confidence": float, "bbox": [x1,y1,x2,y2], "track_id"?: int}]}
    """
    per_class_counts: Dict[str, Dict[str, int]] = defaultdict(lambda: {"tp": 0, "fp": 0, "fn": 0, "support": 0})
    confusion: Dict[str, Dict[str, int]] = defaultdict(lambda: defaultdict(int))

    gt_class_frames: Dict[str, Dict[int, List[List[float]]]] = defaultdict(lambda: defaultdict(list))
    pred_class_list: Dict[str, List[Tuple[int, float, List[float]]]] = defaultdict(list)

    classes_seen = set()

    for frame_item in ground_truth_frames:
        f_idx = int(frame_item["frame_index"])
        gt_items = [
            {
                "object_class": canonicalize_class(a["object_class"]),
                "bbox": [float(v) for v in a["bbox"]],
                "track_id": a.get("track_id"),
            }
            for a in (frame_item.get("annotations") or [])
        ]
        pred_items = sorted(
            [
                {
                    "object_class": canonicalize_class(p["object_class"]),
                    "confidence": float(p.get("confidence", 1.0)),
                    "bbox": [float(v) for v in p["bbox"]],
                    "track_id": p.get("track_id"),
                }
                for p in (predictions_by_frame.get(f_idx) or [])
            ],
            key=lambda x: x["confidence"],
            reverse=True,
        )

        for g in gt_items:
            classes_seen.add(g["object_class"])
            per_class_counts[g["object_class"]]["support"] += 1
            gt_class_frames[g["object_class"]][f_idx].append(g["bbox"])

        for p in pred_items:
            classes_seen.add(p["object_class"])
            pred_class_list[p["object_class"]].append((f_idx, p["confidence"], p["bbox"]))

        # Per-class matching for TP / FP / FN at iou_threshold
        used_gt = set()
        for p_idx, p in enumerate(pred_items):
            best_iou = 0.0
            best_g_idx = -1
            for g_idx, g in enumerate(gt_items):
                if g_idx in used_gt or g["object_class"] != p["object_class"]:
                    continue
                iou = _box_iou(p["bbox"], g["bbox"])
                if iou > best_iou:
                    best_iou = iou
                    best_g_idx = g_idx
            if best_iou >= iou_threshold and best_g_idx >= 0:
                used_gt.add(best_g_idx)
                per_class_counts[p["object_class"]]["tp"] += 1
            else:
                per_class_counts[p["object_class"]]["fp"] += 1

        for g_idx, g in enumerate(gt_items):
            if g_idx not in used_gt:
                per_class_counts[g["object_class"]]["fn"] += 1

        # Class-agnostic matching for confusion matrix (captures cross-class misclassifications!)
        cm_used_gt = set()
        for p in pred_items:
            best_iou = 0.0
            best_g_idx = -1
            for g_idx, g in enumerate(gt_items):
                if g_idx in cm_used_gt:
                    continue
                iou = _box_iou(p["bbox"], g["bbox"])
                if iou > best_iou:
                    best_iou = iou
                    best_g_idx = g_idx
            if best_iou >= iou_threshold and best_g_idx >= 0:
                cm_used_gt.add(best_g_idx)
                gt_cls = gt_items[best_g_idx]["object_class"]
                confusion[gt_cls][p["object_class"]] += 1
            else:
                confusion["background"][p["object_class"]] += 1
        for g_idx, g in enumerate(gt_items):
            if g_idx not in cm_used_gt:
                confusion[g["object_class"]]["background"] += 1

    total_tp = sum(v["tp"] for v in per_class_counts.values())
    total_fp = sum(v["fp"] for v in per_class_counts.values())
    total_fn = sum(v["fn"] for v in per_class_counts.values())

    precision = total_tp / max(1, total_tp + total_fp) if (total_tp + total_fp) > 0 else 0.0
    recall = total_tp / max(1, total_tp + total_fn) if (total_tp + total_fn) > 0 else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0

    # mAP50 and mAP50-95 across classes that have ground truth support
    gt_classes = [cls for cls, counts in per_class_counts.items() if counts["support"] > 0]
    iou_thresholds = [0.50 + 0.05 * i for i in range(10)]
    ap50_per_class: Dict[str, float] = {}
    ap50_95_per_class: Dict[str, float] = {}

    for cls in gt_classes:
        ap50 = _compute_ap_for_class(gt_class_frames[cls], pred_class_list.get(cls, []), 0.50)
        ap_all = [
            _compute_ap_for_class(gt_class_frames[cls], pred_class_list.get(cls, []), thr)
            for thr in iou_thresholds
        ]
        ap50_per_class[cls] = round(ap50, 4)
        ap50_95_per_class[cls] = round(sum(ap_all) / len(ap_all), 4)

    map50 = round(sum(ap50_per_class.values()) / len(gt_classes), 4) if gt_classes else 0.0
    map50_95 = round(sum(ap50_95_per_class.values()) / len(gt_classes), 4) if gt_classes else 0.0

    per_class_summary: Dict[str, Dict[str, float]] = {}
    for cls in sorted(classes_seen):
        c = per_class_counts[cls]
        tp, fp, fn, sup = c["tp"], c["fp"], c["fn"], c["support"]
        cp = tp / max(1, tp + fp) if (tp + fp) > 0 else 0.0
        cr = tp / max(1, tp + fn) if (tp + fn) > 0 else 0.0
        cf1 = (2 * cp * cr / (cp + cr)) if (cp + cr) > 0 else 0.0
        per_class_summary[cls] = {
            "precision": round(cp, 4),
            "recall": round(cr, 4),
            "f1_score": round(cf1, 4),
            "map50": ap50_per_class.get(cls, 0.0),
            "map50_95": ap50_95_per_class.get(cls, 0.0),
            "tp": tp,
            "fp": fp,
            "fn": fn,
            "support": sup,
        }

    return {
        "frames_evaluated": len(ground_truth_frames),
        "tp": total_tp,
        "fp": total_fp,
        "fn": total_fn,
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1_score": round(f1, 4),
        "map50": map50,
        "map50_95": map50_95,
        "per_class": per_class_summary,
        "confusion_matrix": {k: dict(v) for k, v in confusion.items()},
    }


def evaluate_tracking_predictions(
    ground_truth_frames: List[Dict[str, Any]],
    predictions_by_frame: Dict[int, List[Dict[str, Any]]],
    iou_threshold: float = 0.50,
) -> Dict[str, Any]:
    """
    Evaluate multi-object tracking consistency (ID switches, track fragmentations, IDF1, HOTA)
    when ground-truth frame annotations carry `track_id`.
    """
    ordered = sorted(ground_truth_frames, key=lambda x: int(x["frame_index"]))
    has_gt_tids = any(
        a.get("track_id") is not None
        for fr in ordered
        for a in (fr.get("annotations") or [])
    )
    if not has_gt_tids:
        return {
            "available": False,
            "message": "Ground-truth track_id labels are required for ID-switch, IDF1, and HOTA metrics.",
            "id_switches": None,
            "track_fragmentations": None,
            "idf1": None,
            "hota": None,
        }

    last_pred_for_gt: Dict[int, int] = {}
    gt_was_tracked: Dict[int, bool] = {}
    id_switches = 0
    track_fragmentations = 0
    total_tp = 0
    total_fp = 0
    total_fn = 0

    gt_track_len: Dict[int, int] = defaultdict(int)
    pred_track_len: Dict[int, int] = defaultdict(int)
    pair_cooccur: Dict[Tuple[int, int], int] = defaultdict(int)
    matched_pairs_per_frame: List[Tuple[int, int]] = []

    for frame_item in ordered:
        f_idx = int(frame_item["frame_index"])
        gt_items = [
            a for a in (frame_item.get("annotations") or []) if a.get("track_id") is not None
        ]
        pred_items = [
            p for p in (predictions_by_frame.get(f_idx) or []) if p.get("track_id") is not None
        ]

        for g in gt_items:
            gt_track_len[int(g["track_id"])] += 1
        for p in pred_items:
            pred_track_len[int(p["track_id"])] += 1

        # Greedy best-IoU 1-to-1 matching
        candidates: List[Tuple[float, int, int]] = []
        for gi, g in enumerate(gt_items):
            g_box = [float(v) for v in g["bbox"]]
            for pi, p in enumerate(pred_items):
                p_box = [float(v) for v in p["bbox"]]
                iou = _box_iou(g_box, p_box)
                if iou >= iou_threshold:
                    candidates.append((iou, gi, pi))
        candidates.sort(reverse=True, key=lambda x: x[0])

        matched_g = set()
        matched_p = set()
        for _iou, gi, pi in candidates:
            if gi in matched_g or pi in matched_p:
                continue
            matched_g.add(gi)
            matched_p.add(pi)

            g_tid = int(gt_items[gi]["track_id"])
            p_tid = int(pred_items[pi]["track_id"])
            total_tp += 1
            pair_cooccur[(g_tid, p_tid)] += 1
            matched_pairs_per_frame.append((g_tid, p_tid))

            prev_p = last_pred_for_gt.get(g_tid)
            if prev_p is not None and prev_p != p_tid:
                id_switches += 1
            if g_tid in gt_was_tracked and not gt_was_tracked[g_tid]:
                track_fragmentations += 1
            last_pred_for_gt[g_tid] = p_tid
            gt_was_tracked[g_tid] = True

        for gi, g in enumerate(gt_items):
            if gi not in matched_g:
                total_fn += 1
                g_tid = int(g["track_id"])
                if g_tid in gt_was_tracked:
                    gt_was_tracked[g_tid] = False

        total_fp += len(pred_items) - len(matched_p)

    # Global 1-to-1 assignment for IDF1 (maximize co-occurrence count)
    sorted_pairs = sorted(pair_cooccur.items(), key=lambda kv: kv[1], reverse=True)
    assigned_gt = set()
    assigned_pred = set()
    idtp = 0
    for (g_tid, p_tid), count in sorted_pairs:
        if g_tid in assigned_gt or p_tid in assigned_pred:
            continue
        assigned_gt.add(g_tid)
        assigned_pred.add(p_tid)
        idtp += count

    total_gt_obs = sum(gt_track_len.values())
    total_pred_obs = sum(pred_track_len.values())
    idf1 = (2.0 * idtp) / max(1, total_gt_obs + total_pred_obs)

    # HOTA = sqrt(DetA * AssA)
    det_a = total_tp / max(1, total_tp + total_fp + total_fn)
    ass_scores: List[float] = []
    for g_tid, p_tid in matched_pairs_per_frame:
        tpa = pair_cooccur[(g_tid, p_tid)]
        fna = gt_track_len[g_tid] - tpa
        fpa = pred_track_len[p_tid] - tpa
        ass_scores.append(tpa / max(1, tpa + fna + fpa))
    ass_a = (sum(ass_scores) / len(ass_scores)) if ass_scores else 0.0
    hota = math.sqrt(max(0.0, det_a * ass_a))

    return {
        "available": True,
        "frames_evaluated": len(ordered),
        "tp": total_tp,
        "fp": total_fp,
        "fn": total_fn,
        "id_switches": id_switches,
        "track_fragmentations": track_fragmentations,
        "idf1": round(idf1, 4),
        "hota": round(hota, 4),
        "det_a": round(det_a, 4),
        "ass_a": round(ass_a, 4),
    }


def evaluate_collision_predictions(
    ground_truth_frames: List[Dict[str, Any]],
    predicted_risk_frames: Dict[int, List[Dict[str, Any]]],
) -> Dict[str, Any]:
    """
    Evaluate frame-level collision-risk event precision, recall, F1, and FPR against
    explicit collision_gt labels on annotated frames.
    """
    has_collision_gt = any(
        len(fr.get("collision_gt") or []) > 0
        for fr in ground_truth_frames
    )
    if not has_collision_gt:
        return {
            "available": False,
            "message": "Collision ground-truth labels (collision_gt) not provided on annotated frames.",
            "tp": 0,
            "fp": 0,
            "fn": 0,
            "tn": 0,
            "precision": None,
            "recall": None,
            "f1_score": None,
        }

    tp = 0
    fp = 0
    fn = 0
    tn = 0

    for fr in ground_truth_frames:
        f_idx = int(fr["frame_index"])
        gt_events = fr.get("collision_gt") or []
        gt_positive = any(bool(ev.get("is_collision_risk", True)) for ev in gt_events)
        pred_events = predicted_risk_frames.get(f_idx) or []
        pred_positive = any(
            str(ev.get("risk_level", "LOW")).upper() in {"HIGH", "MEDIUM"}
            for ev in pred_events
        )
        if gt_positive and pred_positive:
            tp += 1
        elif not gt_positive and pred_positive:
            fp += 1
        elif gt_positive and not pred_positive:
            fn += 1
        else:
            tn += 1

    precision = tp / max(1, tp + fp) if (tp + fp) > 0 else 0.0
    recall = tp / max(1, tp + fn) if (tp + fn) > 0 else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
    fpr = (fp / max(1, fp + tn) * 100.0) if (fp + tn) > 0 else None

    return {
        "available": True,
        "frames_evaluated": len(ground_truth_frames),
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "tn": tn,
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1_score": round(f1, 4),
        "false_positive_rate_pct": round(fpr, 2) if fpr is not None else None,
    }


def run_video_ground_truth_evaluation(
    video_path: str,
    ground_truth_frames: List[Dict[str, Any]],
    model_path: Optional[str] = None,
    imgsz: int = 960,
    conf_threshold: float = 0.25,
    iou_threshold: float = 0.45,
) -> Dict[str, Any]:
    """
    Run actual YOLO11 + ByteTrack inference across a video's annotated frames and compute
    quantitative detection, tracking, and speed metrics.
    """
    detector = YOLO11Detector(
        model_path=model_path or settings.YOLO_MODEL_PATH,
        confidence_threshold=conf_threshold,
        iou_threshold=iou_threshold,
        imgsz=imgsz,
    )
    detector.load_model()
    detector.reset_tracker_state()

    target_indices = {int(fr["frame_index"]) for fr in ground_truth_frames}
    max_frame = max(target_indices) if target_indices else -1

    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise ValueError(f"Unable to open video for evaluation: {video_path}")

    fps = float(cap.get(cv2.CAP_PROP_FPS) or 25.0)
    if fps <= 0:
        fps = 25.0
    frame_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 640)
    frame_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 480)

    store = ByteTrackTrajectoryStore(frame_width=frame_w, frame_height=frame_h)
    predictions_by_frame: Dict[int, List[Dict[str, Any]]] = {}
    inference_times: List[float] = []

    t_wall_start = time.perf_counter()
    frame_idx = 0
    try:
        while frame_idx <= max_frame:
            ok, frame = cap.read()
            if not ok:
                break
            # Run tracker across frames so ByteTrack maintains motion state up to max_frame
            dets, inf_ms = detector.track_frame(frame, conf_threshold=conf_threshold, imgsz=imgsz)
            store.update(dets, frame_index=frame_idx, timestamp_sec=frame_idx / fps)
            inference_times.append(inf_ms)
            if frame_idx in target_indices:
                predictions_by_frame[frame_idx] = [
                    {
                        "object_class": d.object_class,
                        "confidence": d.confidence,
                        "bbox": d.bounding_box,
                        "track_id": d.track_id,
                    }
                    for d in dets
                ]
            frame_idx += 1
    finally:
        cap.release()

    wall_sec = max(1e-4, time.perf_counter() - t_wall_start)
    avg_inf_ms = round(sum(inference_times) / len(inference_times), 2) if inference_times else 0.0
    processing_fps = round(len(inference_times) / wall_sec, 2) if inference_times else 0.0

    det_metrics = evaluate_detection_predictions(ground_truth_frames, predictions_by_frame, iou_threshold=0.50)
    trk_metrics = evaluate_tracking_predictions(ground_truth_frames, predictions_by_frame, iou_threshold=0.50)

    return {
        "detection_metrics": det_metrics,
        "tracking_metrics": trk_metrics,
        "avg_inference_ms": avg_inf_ms,
        "processing_fps": processing_fps,
        "frames_processed_for_eval": len(inference_times),
    }
