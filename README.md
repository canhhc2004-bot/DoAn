# RicePest AI — Hệ thống nhận diện sâu hại lúa (YOLO11n-EIoU)

Ứng dụng web nhận diện 6 loài sâu hại lúa phổ biến sử dụng mô hình **YOLO11n** cải tiến với hàm mất mát **EIoU Loss**, huấn luyện 100 epochs.

## 6 lớp sâu hại được nhận diện

| ID | Nhãn mô hình | Tên tiếng Việt | Tên khoa học |
| :-: | :--- | :--- | :--- |
| 0 | `brown-planthopper` | Rầy nâu | *Nilaparvata lugens* |
| 1 | `green-leafhopper` | Rầy xanh đuôi đen | *Nephotettix virescens* |
| 2 | `leaf-folder` | Sâu cuốn lá nhỏ | *Cnaphalocrocis medinalis* |
| 3 | `rice-bug` | Bọ xít hôi | *Leptocorisa oratorius* |
| 4 | `stem-borer` | Sâu đục thân lúa | *Scirpophaga incertulas* |
| 5 | `whorl-maggot` | Dòi đục lá (Ruồi đục nõn) | *Hydrellia philippina* |

## Kết quả huấn luyện (100 Epochs)
- **mAP@50:** 95.77% (đỉnh 96.17% tại Epoch 75)
- **Precision:** 95.24%
- **Recall:** 93.85%
- **mAP@50-95:** 67.06%

## Tính năng chính
- **Nhận diện hình ảnh:** Kéo thả nhiều ảnh, dán từ clipboard (`Ctrl+V`), so sánh ảnh gốc / kết quả kéo trượt, lọc theo loài, khuyến nghị phòng trừ, xuất PNG / CSV / JSON.
- **Nhận diện video:** Xử lý từng khung hình (MP4/AVI/MOV/WEBM) kèm thanh tiến trình và tải video kết quả.
- **Camera trực tiếp:** Nhận diện theo thời gian thực qua Webcam và chụp ảnh kết quả.
- **Đánh giá mô hình & Cẩm nang:** Xem trực tiếp biểu đồ huấn luyện (`results.png`, ma trận nhầm lẫn, đường cong PR/F1) và cẩm nang 6 loài sâu hại.

## Hướng dẫn cài đặt và chạy

```bash
pip install -r requirements.txt
python app.py
```

Hoặc trên Windows, nhấp đúp tệp `run_app.bat`, sau đó mở trình duyệt tại:
`http://127.0.0.1:5000`
