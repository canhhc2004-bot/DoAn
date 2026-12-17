import base64
import csv
import io
import os
import threading
import time
import uuid
from pathlib import Path
from typing import Any

# Ensure Ultralytics stores its config inside workspace (avoids AppData permission issues)
BASE_DIR = Path(__file__).resolve().parent
os.environ.setdefault("YOLO_CONFIG_DIR", str(BASE_DIR / ".ultralytics"))

import cv2
import numpy as np
import torch
import yaml
from flask import Flask, jsonify, render_template, request, send_from_directory
from PIL import Image, ImageOps
from ultralytics import YOLO

# ---------------------------------------------------------------------------
# Paths & Configuration
# ---------------------------------------------------------------------------
MODEL_RUN_DIR = BASE_DIR / "YOLO11n_EIoU_6class"
WEIGHTS_DIR = MODEL_RUN_DIR / "weights"
OUTPUTS_DIR = BASE_DIR / "outputs"
OUTPUTS_DIR.mkdir(exist_ok=True)

ALLOWED_PLOTS = {
    "results.png": "Biểu đồ quá trình huấn luyện (Loss & mAP)",
    "confusion_matrix_normalized.png": "Ma trận nhầm lẫn chuẩn hóa",
    "confusion_matrix.png": "Ma trận nhầm lẫn (Số lượng)",
    "BoxPR_curve.png": "Đường cong Precision-Recall (PR)",
    "BoxF1_curve.png": "Đường cong F1-Confidence",
    "BoxP_curve.png": "Đường cong Precision-Confidence",
    "BoxR_curve.png": "Đường cong Recall-Confidence",
    "val_batch0_pred.jpg": "Mẫu dự đoán tập kiểm định (Val Batch 0)",
    "val_batch1_pred.jpg": "Mẫu dự đoán tập kiểm định (Val Batch 1)",
}

# Rich Vietnamese & Agronomic metadata for the 6 rice pest classes
PEST_CATALOG: dict[str, dict[str, Any]] = {
    "brown-planthopper": {
        "vn_name": "Rầy nâu",
        "scientific_name": "Nilaparvata lugens",
        "color": "#D97706",
        "bg_tint": "#FEF3C7",
        "severity": "Cao",
        "damage": "Chích hút nhựa ở gốc cây lúa gây hiện tượng 'cháy rầy', làm khô héo từng đám lớn và truyền bệnh vàng lùn – lùn xoắn lá.",
        "advice": [
            "Thăm đồng thường xuyên, vạch gốc lúa kiểm tra mật độ rầy cám.",
            "Bảo vệ thiên địch tự nhiên (nhện, bọ xít mù xanh, bọ rùa).",
            "Khi mật độ vượt ngưỡng (>1.500–2.000 con/m²), phun thuốc đặc trị hướng vòi vào sát gốc lúa theo nguyên tắc 4 đúng.",
        ],
    },
    "green-leafhopper": {
        "vn_name": "Rầy xanh đuôi đen",
        "scientific_name": "Nephotettix virescens",
        "color": "#059669",
        "bg_tint": "#D1FAE5",
        "severity": "Trung bình – Cao",
        "damage": "Chích hút nhựa lá làm cây sinh trưởng kém và là môi giới chính truyền bệnh virus Tungro (vàng lá di động).",
        "advice": [
            "Sử dụng giống lúa kháng rầy và gieo sạ đồng loạt, né rầy.",
            "Bón phân cân đối N-P-K, tránh bón thừa đạm làm bộ lá xanh đậm thu hút rầy.",
            "Dùng bẫy đèn theo dõi rầy vào đèn để phòng trừ sớm từ giai đoạn mạ – đẻ nhánh.",
        ],
    },
    "leaf-folder": {
        "vn_name": "Sâu cuốn lá nhỏ",
        "scientific_name": "Cnaphalocrocis medinalis",
        "color": "#0284C7",
        "bg_tint": "#E0F2FE",
        "severity": "Trung bình",
        "damage": "Sâu non nhả tơ cuốn dọc lá lúa thành ống và ăn phần biểu bì xanh, tạo vệt trắng làm giảm khả năng quang hợp và năng suất.",
        "advice": [
            "Không phun thuốc sớm ở giai đoạn đẻ nhánh nếu mật độ thấp (lúa có khả năng đền bù tốt).",
            "Tập trung bảo vệ bộ lá đòng từ giai đoạn làm đòng đến trỗ.",
            "Phun thuốc sinh học (Bt, Abamectin) khi sâu non tuổi 1–2 mới nở.",
        ],
    },
    "rice-bug": {
        "vn_name": "Bọ xít hôi",
        "scientific_name": "Leptocorisa oratorius",
        "color": "#E11D48",
        "bg_tint": "#FFE4E6",
        "severity": "Cao (giai đoạn trỗ)",
        "damage": "Chích hút sữa non ở hạt lúa giai đoạn ngậm sữa, gây hạt lép lửng, đen hạt và làm giảm mạnh chất lượng gạo thương phẩm.",
        "advice": [
            "Vệ sinh cỏ dại quanh bờ ruộng — nơi bọ xít trú ẩn trước khi lúa trỗ.",
            "Gieo cấy tập trung đồng loạt để tránh ruộng trỗ sớm/muộn bị bọ xít dồn vào.",
            "Kiểm tra đồng vào sáng sớm hoặc chiều mát khi bọ xít hoạt động mạnh.",
        ],
    },
    "stem-borer": {
        "vn_name": "Sâu đục thân lúa",
        "scientific_name": "Scirpophaga incertulas",
        "color": "#7C3AED",
        "bg_tint": "#EDE9FE",
        "severity": "Rất cao",
        "damage": "Sâu non đục vào thân cắt đứt mạch dẫn dinh dưỡng, gây dảnh héo (giai đoạn đẻ nhánh) và bông bạc (giai đoạn trỗ bông).",
        "advice": [
            "Cày vùi gốc rạ ngay sau thu hoạch để tiêu diệt nhộng và sâu non tồn dư.",
            "Ngắt ổ trứng trên lá hoặc dùng bẫy pheromone, bẫy đèn bắt trưởng thành.",
            "Phun phòng khi bướm rộ sau 5–7 ngày (lúc sâu non mới nở chưa kịp chui vào thân).",
        ],
    },
    "whorl-maggot": {
        "vn_name": "Dòi đục lá (Ruồi đục nõn)",
        "scientific_name": "Hydrellia philippina",
        "color": "#0D9488",
        "bg_tint": "#CCFBF1",
        "severity": "Thấp – Trung bình",
        "damage": "Ấu trùng đục phá phần nõn lá non còn cuộn tròn, khi lá mở ra xuất hiện các vệt sọc trắng vàng hoặc rách mép lá.",
        "advice": [
            "Giữ mực nước ruộng nông hoặc tháo cạn nước luân phiên 3–4 ngày để hạn chế ruồi đẻ trứng.",
            "Bón thúc kịp thời giúp cây lúa nhanh phục hồi và đẻ nhánh bù.",
            "Thường chỉ gây hại nặng trong 30 ngày đầu sau sạ/cấy.",
        ],
    },
}

DEFAULT_COLORS = ["#0F8A5F", "#0284C7", "#D97706", "#E11D48", "#7C3AED", "#0D9488"]

# ---------------------------------------------------------------------------
# Flask App & Model Manager
# ---------------------------------------------------------------------------
app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 250 * 1024 * 1024  # 250 MB max upload

_model_cache: dict[str, YOLO] = {}
_model_lock = threading.Lock()
_video_jobs: dict[str, dict[str, Any]] = {}


def list_available_weights() -> list[dict[str, Any]]:
    weights = []
    if WEIGHTS_DIR.exists():
        for pt_file in sorted(WEIGHTS_DIR.glob("*.pt")):
            size_mb = round(pt_file.stat().st_size / (1024 * 1024), 2)
            weights.append(
                {
                    "name": pt_file.name,
                    "label": f"{pt_file.name} ({'Tốt nhất' if pt_file.stem == 'best' else 'Cuối cùng'} • {size_mb} MB)",
                    "size_mb": size_mb,
                }
            )
    return weights


def get_model(weight_name: str = "best.pt") -> YOLO:
    safe_name = Path(weight_name).name
    weight_path = WEIGHTS_DIR / safe_name
    if not weight_path.exists():
        weight_path = WEIGHTS_DIR / "best.pt"
        safe_name = "best.pt"
    if not weight_path.exists():
        raise FileNotFoundError(f"Không tìm thấy tệp trọng số tại {weight_path}")

    with _model_lock:
        if safe_name not in _model_cache:
            _model_cache[safe_name] = YOLO(str(weight_path))
        return _model_cache[safe_name]


def parse_training_summary() -> dict[str, Any]:
    summary: dict[str, Any] = {
        "architecture": "YOLO11n + EIoU Loss",
        "epochs": 100,
        "imgsz": 640,
        "optimizer": "AdamW",
        "device": "CUDA GPU" if torch.cuda.is_available() else "CPU",
        "precision": None,
        "recall": None,
        "map50": None,
        "map50_95": None,
        "best_map50": None,
        "best_map50_epoch": None,
        "history": [],
    }

    args_path = MODEL_RUN_DIR / "args.yaml"
    if args_path.exists():
        try:
            with open(args_path, "r", encoding="utf-8") as f:
                args = yaml.safe_load(f) or {}
            summary["epochs"] = args.get("epochs", 100)
            summary["imgsz"] = args.get("imgsz", 640)
            summary["optimizer"] = args.get("optimizer", "AdamW")
            summary["batch"] = args.get("batch", 16)
        except Exception:
            pass

    csv_path = MODEL_RUN_DIR / "results.csv"
    if csv_path.exists():
        try:
            rows = []
            with open(csv_path, "r", encoding="utf-8") as f:
                reader = csv.DictReader(f)
                for row in reader:
                    clean = {k.strip(): v.strip() for k, v in row.items() if k}
                    rows.append(clean)

            if rows:
                last = rows[-1]
                summary["precision"] = round(float(last.get("metrics/precision(B)", 0)) * 100, 2)
                summary["recall"] = round(float(last.get("metrics/recall(B)", 0)) * 100, 2)
                summary["map50"] = round(float(last.get("metrics/mAP50(B)", 0)) * 100, 2)
                summary["map50_95"] = round(float(last.get("metrics/mAP50-95(B)", 0)) * 100, 2)

                best_row = max(rows, key=lambda r: float(r.get("metrics/mAP50(B)", 0)))
                summary["best_map50"] = round(float(best_row.get("metrics/mAP50(B)", 0)) * 100, 2)
                summary["best_map50_epoch"] = int(float(best_row.get("epoch", 0)))

                # Downsample history for clean chart display if needed (every 2 epochs + last)
                history = []
                for r in rows:
                    ep = int(float(r.get("epoch", 0)))
                    history.append(
                        {
                            "epoch": ep,
                            "map50": round(float(r.get("metrics/mAP50(B)", 0)) * 100, 2),
                            "map50_95": round(float(r.get("metrics/mAP50-95(B)", 0)) * 100, 2),
                            "precision": round(float(r.get("metrics/precision(B)", 0)) * 100, 2),
                            "recall": round(float(r.get("metrics/recall(B)", 0)) * 100, 2),
                        }
                    )
                summary["history"] = history
        except Exception:
            pass

    return summary


def get_class_meta(class_id: int, class_name: str) -> dict[str, Any]:
    meta = PEST_CATALOG.get(class_name)
    if meta:
        return {
            "class_id": class_id,
            "class_name": class_name,
            **meta,
        }
    return {
        "class_id": class_id,
        "class_name": class_name,
        "vn_name": class_name.replace("-", " ").title(),
        "scientific_name": "",
        "color": DEFAULT_COLORS[class_id % len(DEFAULT_COLORS)],
        "bg_tint": "#F1F5F9",
        "severity": "Chưa phân loại",
        "damage": "Đối tượng sâu hại được mô hình phát hiện.",
        "advice": ["Theo dõi thêm tại thực địa để có biện pháp xử lý phù hợp."],
    }


def run_inference_on_rgb(
    rgb_array: np.ndarray,
    weight_name: str = "best.pt",
    conf: float = 0.25,
    iou: float = 0.45,
    imgsz: int = 640,
) -> dict[str, Any]:
    model = get_model(weight_name)
    bgr_array = cv2.cvtColor(rgb_array, cv2.COLOR_RGB2BGR)

    t0 = time.perf_counter()
    results = model.predict(
        source=bgr_array,
        conf=conf,
        iou=iou,
        imgsz=imgsz,
        verbose=False,
    )
    elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)

    result = results[0]
    h, w = rgb_array.shape[:2]
    detections: list[dict[str, Any]] = []
    counts: dict[str, int] = {}

    if result.boxes is not None and len(result.boxes) > 0:
        boxes_xyxy = result.boxes.xyxy.cpu().numpy()
        confs = result.boxes.conf.cpu().numpy()
        clss = result.boxes.cls.cpu().numpy().astype(int)

        order = np.argsort(-confs)
        for idx, i in enumerate(order):
            cls_id = int(clss[i])
            cls_name = str(model.names.get(cls_id, f"class-{cls_id}"))
            meta = get_class_meta(cls_id, cls_name)
            x1, y1, x2, y2 = [round(float(v), 1) for v in boxes_xyxy[i]]
            score = round(float(confs[i]), 4)

            counts[cls_name] = counts.get(cls_name, 0) + 1
            detections.append(
                {
                    "id": idx + 1,
                    "class_id": cls_id,
                    "class_name": cls_name,
                    "vn_name": meta["vn_name"],
                    "scientific_name": meta["scientific_name"],
                    "color": meta["color"],
                    "bg_tint": meta["bg_tint"],
                    "confidence": score,
                    "confidence_pct": round(score * 100, 1),
                    "bbox": [x1, y1, x2, y2],
                    "area_pct": round(((x2 - x1) * (y2 - y1)) / max(1.0, w * h) * 100, 2),
                }
            )

    avg_conf = (
        round(sum(d["confidence_pct"] for d in detections) / len(detections), 1)
        if detections
        else 0.0
    )

    class_summary = []
    for cls_name, cnt in sorted(counts.items(), key=lambda kv: -kv[1]):
        cls_id = next((k for k, v in model.names.items() if v == cls_name), 0)
        meta = get_class_meta(int(cls_id), cls_name)
        class_summary.append(
            {
                "class_name": cls_name,
                "vn_name": meta["vn_name"],
                "scientific_name": meta["scientific_name"],
                "color": meta["color"],
                "bg_tint": meta["bg_tint"],
                "severity": meta["severity"],
                "damage": meta["damage"],
                "advice": meta["advice"],
                "count": cnt,
            }
        )

    return {
        "width": w,
        "height": h,
        "inference_ms": elapsed_ms,
        "total_detections": len(detections),
        "unique_classes": len(counts),
        "avg_confidence": avg_conf,
        "detections": detections,
        "class_summary": class_summary,
    }


def draw_boxes_bgr(frame_bgr: np.ndarray, detections: list[dict[str, Any]]) -> np.ndarray:
    annotated = frame_bgr.copy()
    h, w = annotated.shape[:2]
    thickness = max(2, int(round(min(h, w) / 360)))
    font_scale = max(0.5, min(h, w) / 950.0)

    for det in detections:
        x1, y1, x2, y2 = [int(round(v)) for v in det["bbox"]]
        hex_color = det["color"].lstrip("#")
        r, g, b = int(hex_color[0:2], 16), int(hex_color[2:4], 16), int(hex_color[4:6], 16)
        bgr = (b, g, r)

        cv2.rectangle(annotated, (x1, y1), (x2, y2), bgr, thickness, cv2.LINE_AA)

        label = f"{det['class_name']} {det['confidence_pct']:.1f}%"
        (tw, th), baseline = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, font_scale, max(1, thickness - 1))
        ty1 = max(0, y1 - th - baseline - 8)
        ty2 = max(th + baseline + 8, y1)
        tx2 = min(w, x1 + tw + 12)

        cv2.rectangle(annotated, (x1, ty1), (tx2, ty2), bgr, -1)
        cv2.putText(
            annotated,
            label,
            (x1 + 6, ty2 - baseline - 4),
            cv2.FONT_HERSHEY_SIMPLEX,
            font_scale,
            (255, 255, 255),
            max(1, thickness - 1),
            cv2.LINE_AA,
        )
    return annotated


def open_video_writer(base_path_no_ext: Path, fps: float, width: int, height: int):
    """Try browser-friendly codecs first (H.264/VP8), fallback to mp4v."""
    candidates = [
        (".mp4", "avc1"),
        (".webm", "VP80"),
        (".mp4", "mp4v"),
    ]
    for ext, fourcc_str in candidates:
        out_path = base_path_no_ext.with_suffix(ext)
        fourcc = cv2.VideoWriter_fourcc(*fourcc_str)
        writer = cv2.VideoWriter(str(out_path), fourcc, fps, (width, height))
        if writer.isOpened():
            return writer, out_path
        writer.release()
    raise RuntimeError("Không thể khởi tạo bộ mã hóa video trên hệ thống.")


def _process_video_worker(
    job_id: str,
    input_path: Path,
    weight_name: str,
    conf: float,
    iou: float,
    imgsz: int,
    frame_stride: int,
):
    job = _video_jobs[job_id]
    try:
        cap = cv2.VideoCapture(str(input_path))
        if not cap.isOpened():
            raise RuntimeError("Không thể mở tệp video tải lên.")

        fps = cap.get(cv2.CAP_PROP_FPS) or 24.0
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 1
        job["total_frames"] = total_frames

        out_base = OUTPUTS_DIR / f"detected_{job_id}"
        writer, out_path = open_video_writer(out_base, fps, width, height)

        model = get_model(weight_name)
        frame_idx = 0
        last_detections: list[dict[str, Any]] = []
        class_frame_hits: dict[str, int] = {}
        class_max_simultaneous: dict[str, int] = {}
        total_boxes = 0
        t_start = time.perf_counter()

        while True:
            ret, frame_bgr = cap.read()
            if not ret:
                break

            if frame_idx % frame_stride == 0:
                rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
                res = run_inference_on_rgb(rgb, weight_name, conf, iou, imgsz)
                last_detections = res["detections"]
                total_boxes += len(last_detections)
                frame_counts: dict[str, int] = {}
                for d in last_detections:
                    c = d["class_name"]
                    frame_counts[c] = frame_counts.get(c, 0) + 1
                for c, cnt in frame_counts.items():
                    class_frame_hits[c] = class_frame_hits.get(c, 0) + 1
                    class_max_simultaneous[c] = max(class_max_simultaneous.get(c, 0), cnt)

            annotated = draw_boxes_bgr(frame_bgr, last_detections)
            writer.write(annotated)

            frame_idx += 1
            job["processed_frames"] = frame_idx
            job["progress"] = min(99, int(round(frame_idx / max(1, total_frames) * 100)))

        cap.release()
        writer.release()

        summary_classes = []
        for cls_name, max_cnt in sorted(class_max_simultaneous.items(), key=lambda kv: -kv[1]):
            cls_id = next((k for k, v in model.names.items() if v == cls_name), 0)
            meta = get_class_meta(int(cls_id), cls_name)
            summary_classes.append(
                {
                    "class_name": cls_name,
                    "vn_name": meta["vn_name"],
                    "scientific_name": meta["scientific_name"],
                    "color": meta["color"],
                    "bg_tint": meta["bg_tint"],
                    "frames_detected": class_frame_hits.get(cls_name, 0),
                    "max_in_frame": max_cnt,
                }
            )

        job["status"] = "completed"
        job["progress"] = 100
        job["output_filename"] = out_path.name
        job["output_url"] = f"/outputs/{out_path.name}"
        job["elapsed_sec"] = round(time.perf_counter() - t_start, 2)
        job["total_boxes"] = total_boxes
        job["class_summary"] = summary_classes
    except Exception as exc:
        job["status"] = "error"
        job["error"] = str(exc)
    finally:
        try:
            if input_path.exists():
                input_path.unlink()
        except Exception:
            pass


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------
@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/info")
def api_info():
    model = get_model("best.pt")
    classes = [get_class_meta(int(cid), str(cname)) for cid, cname in sorted(model.names.items())]
    plots = [
        {"filename": fn, "title": title, "url": f"/api/training-plot/{fn}"}
        for fn, title in ALLOWED_PLOTS.items()
        if (MODEL_RUN_DIR / fn).exists()
    ]
    return jsonify(
        {
            "project_name": "RicePest AI • YOLO11n-EIoU",
            "weights": list_available_weights(),
            "classes": classes,
            "training": parse_training_summary(),
            "plots": plots,
        }
    )


@app.route("/api/detect", methods=["POST"])
def api_detect():
    if "file" not in request.files:
        return jsonify({"error": "Vui lòng chọn một tệp hình ảnh."}), 400

    file = request.files["file"]
    if not file.filename:
        return jsonify({"error": "Tên tệp không hợp lệ."}), 400

    try:
        conf = float(request.form.get("conf", 0.25))
        iou = float(request.form.get("iou", 0.45))
        imgsz = int(request.form.get("imgsz", 640))
        weight = request.form.get("weight", "best.pt")

        raw_bytes = file.read()
        pil_img = Image.open(io.BytesIO(raw_bytes))
        pil_img = ImageOps.exif_transpose(pil_img).convert("RGB")
        rgb_np = np.array(pil_img)

        result = run_inference_on_rgb(rgb_np, weight_name=weight, conf=conf, iou=iou, imgsz=imgsz)
        result["filename"] = file.filename
        result["weight"] = weight
        result["params"] = {"conf": conf, "iou": iou, "imgsz": imgsz}
        return jsonify(result)
    except Exception as exc:
        return jsonify({"error": f"Lỗi khi nhận diện ảnh: {exc}"}), 500


@app.route("/api/detect-frame", methods=["POST"])
def api_detect_frame():
    try:
        data = request.get_json(silent=True) or {}
        image_b64 = data.get("image", "")
        if not image_b64:
            return jsonify({"error": "Thiếu dữ liệu khung hình."}), 400

        if "," in image_b64:
            image_b64 = image_b64.split(",", 1)[1]

        img_bytes = base64.b64decode(image_b64)
        pil_img = Image.open(io.BytesIO(img_bytes)).convert("RGB")
        rgb_np = np.array(pil_img)

        conf = float(data.get("conf", 0.30))
        iou = float(data.get("iou", 0.45))
        imgsz = int(data.get("imgsz", 640))
        weight = str(data.get("weight", "best.pt"))

        result = run_inference_on_rgb(rgb_np, weight_name=weight, conf=conf, iou=iou, imgsz=imgsz)
        return jsonify(result)
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500


@app.route("/api/detect-video", methods=["POST"])
def api_detect_video():
    if "file" not in request.files:
        return jsonify({"error": "Vui lòng chọn tệp video."}), 400

    file = request.files["file"]
    if not file.filename:
        return jsonify({"error": "Tên tệp video không hợp lệ."}), 400

    conf = float(request.form.get("conf", 0.25))
    iou = float(request.form.get("iou", 0.45))
    imgsz = int(request.form.get("imgsz", 640))
    weight = request.form.get("weight", "best.pt")
    stride = max(1, min(15, int(request.form.get("stride", 2))))

    job_id = uuid.uuid4().hex[:10]
    ext = Path(file.filename).suffix.lower() or ".mp4"
    temp_input = OUTPUTS_DIR / f"upload_{job_id}{ext}"
    file.save(str(temp_input))

    _video_jobs[job_id] = {
        "job_id": job_id,
        "status": "processing",
        "progress": 0,
        "processed_frames": 0,
        "total_frames": 0,
        "filename": file.filename,
    }

    worker = threading.Thread(
        target=_process_video_worker,
        args=(job_id, temp_input, weight, conf, iou, imgsz, stride),
        daemon=True,
    )
    worker.start()

    return jsonify({"job_id": job_id, "status": "processing"})


@app.route("/api/video-status/<job_id>")
def api_video_status(job_id: str):
    job = _video_jobs.get(job_id)
    if not job:
        return jsonify({"error": "Không tìm thấy tiến trình video."}), 404
    return jsonify(job)


@app.route("/api/training-plot/<path:filename>")
def api_training_plot(filename: str):
    safe_name = Path(filename).name
    if safe_name not in ALLOWED_PLOTS:
        return jsonify({"error": "Tệp không được phép truy cập."}), 403
    return send_from_directory(str(MODEL_RUN_DIR), safe_name)


@app.route("/outputs/<path:filename>")
def serve_output(filename: str):
    safe_name = Path(filename).name
    return send_from_directory(str(OUTPUTS_DIR), safe_name)


if __name__ == "__main__":
    print("Đang nạp mô hình YOLO11n-EIoU (best.pt)...")
    get_model("best.pt")
    port = int(os.environ.get("PORT", 5000))
    print(f"Khởi chạy giao diện nhận diện tại: http://127.0.0.1:{port}")
    app.run(host="127.0.0.1", port=port, debug=False, threaded=True)
