"""Inspect COCO YOLO classes and a single image's raw detections."""
from pathlib import Path
import sys

try:
    from ultralytics import YOLO
except ImportError:
    print("ultralytics not installed. pip install ultralytics")
    sys.exit(1)

MODEL_PATH = Path(__file__).resolve().parent.parent.parent / "yolov8n.pt"
if not MODEL_PATH.exists():
    MODEL_PATH = "yolov8n.pt"

model = YOLO(str(MODEL_PATH))
print("\nYOLO MODEL CLASSES")
print("------------------")
for class_id, class_name in model.names.items():
    print(f"{class_id}: {class_name}")
print("\nTOTAL CLASSES:", len(model.names))
print("Has washing_machine:", any(v == "washing_machine" for v in model.names.values()))
print("Has refrigerator:", any(v == "refrigerator" for v in model.names.values()))

if len(sys.argv) > 1:
    image_path = sys.argv[1]
    print("\nTesting image:", Path(image_path).resolve())
    print("Image exists:", Path(image_path).exists())
    results = model.predict(source=image_path, conf=0.05, verbose=True)
    for result in results:
        print("\nDETECTIONS")
        print("----------")
        if result.boxes is None or len(result.boxes) == 0:
            print("No objects detected")
            continue
        for box in result.boxes:
            class_id = int(box.cls[0])
            confidence = float(box.conf[0])
            class_name = model.names[class_id]
            print(
                {
                    "class_id": class_id,
                    "class_name": class_name,
                    "confidence": round(confidence, 4),
                }
            )
