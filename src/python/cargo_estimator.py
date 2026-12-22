"""
LODIT catalog-first cargo estimation
====================================
Stage 1 — Customer selects goods from catalog (required for weight)
Stage 2 — Weight from catalog reference, dimensions, or declared kg

Photos are evidence only. YOLO may emit soft suggestions; it never
auto-identifies or unlocks pricing by itself.
"""
from __future__ import annotations

import json
import math
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
# Goods catalog is DB-only (passed from Node in the payload).

# COCO labels we trust enough to map directly into our catalog.
# Intentionally NO automatic "mini fridge" remapping.
COCO_TO_HINT = {
    "refrigerator": "refrigerator",
    "tv": "television",
    "laptop": "television",
    "microwave": "microwave",
    "oven": "cooker",
    "couch": "sofa",
    "bed": "mattress",
    "chair": "office chair",
    "dining table": "dining table",
    "motorcycle": "motorcycle",
    "bicycle": "motorcycle",
    "bottle": "gas cylinder",
    "suitcase": "cardboard carton",
    "backpack": "cardboard carton",
    "handbag": "cardboard carton",
    "book": "cardboard carton",
}

GENERIC_NAMES = {"", "cargo", "goods", "item", "general cargo", "unknown"}


def _num(v, default=None):
    try:
        if v is None or v == "":
            return default
        return float(v)
    except (TypeError, ValueError):
        return default


def load_goods(payload):
    goods = payload.get("goods")
    if isinstance(goods, list):
        return goods
    return []


def unknown_goods():
    return {
        "name": "unknown",
        "category": "unknown",
        "subcategory": "unclassified",
        "aliases": [],
        "typical_length_cm": 80,
        "typical_width_cm": 60,
        "typical_height_cm": 70,
        "typical_weight_kg": None,
        "weight_min_kg": None,
        "weight_max_kg": None,
        "estimated_density": None,
        "weight_method": "reference",
        "yolo_labels": [],
    }


def match_score(text: str, goods_row: dict) -> int:
    hay = (text or "").lower().strip()
    if not hay or hay in GENERIC_NAMES:
        return 0
    score = 0
    name = str(goods_row.get("name") or "").lower()
    sub = str(goods_row.get("subcategory") or "").lower()
    aliases = [str(a).lower() for a in (goods_row.get("aliases") or [])]
    tokens = [t for t in hay.replace("-", " ").split() if len(t) > 2]

    if name and name in hay:
        score += 120 + len(name)
    for a in sorted(aliases, key=len, reverse=True):
        if a and a in hay:
            score += 90 + len(a)
            break
    if sub and sub in hay:
        score += 35
    # token hits
    for t in tokens:
        if t in name:
            score += 15
        for a in aliases:
            if t in a.split():
                score += 12
    # specificity boosts
    if "washing" in hay or "washer" in hay:
        if "washing" in name or "washer" in " ".join(aliases):
            score += 80
    if ("mini" in hay or "portable" in hay or "bar fridge" in hay) and (
        "mini" in name or "portable" in name
    ):
        score += 40
    if "fridge" in hay or "refrigerator" in hay:
        if "refrigerator" in name or "fridge" in " ".join(aliases):
            score += 30
            if "washing" in hay:
                score -= 100  # never prefer fridge when washer mentioned
    return score


def match_goods(text: str, goods: list):
    best = None
    best_score = 0
    for g in goods:
        if str(g.get("name") or "").lower() in ("general cargo", "unknown"):
            continue
        s = match_score(text, g)
        if s > best_score:
            best = g
            best_score = s
    if best and best_score >= 40:
        return best, best_score
    return None, best_score


def find_goods_by_name(name: str, goods: list):
    needle = (name or "").lower()
    for g in goods:
        if str(g.get("name") or "").lower() == needle:
            return g
    matched, score = match_goods(name, goods)
    return matched if score >= 40 else None


def read_image_size(image_path: str):
    if not image_path or not os.path.isfile(image_path):
        return None, None
    try:
        from PIL import Image

        with Image.open(image_path) as im:
            return im.size
    except Exception:
        try:
            import cv2  # type: ignore

            im = cv2.imread(image_path)
            if im is not None:
                h, w = im.shape[:2]
                return w, h
        except Exception:
            return None, None
    return None, None


# Accept vision hits only when confident enough and clearly ahead of runner-up
YOLO_MIN_CONF = float(os.environ.get("YOLO_MIN_CONF", "0.45"))
YOLO_MIN_MARGIN = float(os.environ.get("YOLO_MIN_MARGIN", "0.15"))

# Roboflow Logistics pretrained (warehouse/freight) — set ROBOFLOW_API_KEY to enable
ROBOFLOW_API_KEY = (os.environ.get("ROBOFLOW_API_KEY") or "").strip()
ROBOFLOW_LOGISTICS_MODEL = os.environ.get("ROBOFLOW_LOGISTICS_MODEL", "logistics-sz9jr/1")
ROBOFLOW_MIN_CONF = float(os.environ.get("ROBOFLOW_MIN_CONF", "0.40"))

# Map logistics / COCO labels → LODIT catalog names
LOGISTICS_TO_HINT = {
    "cardboard box": "cardboard carton",
    "cardboard_box": "cardboard carton",
    "box": "cardboard carton",
    "wood pallet": "cardboard carton",
    "wood_pallet": "cardboard carton",
    "pallet": "cardboard carton",
    "freight container": "cardboard carton",
    "freight_container": "cardboard carton",
    "goods": "cardboard carton",
    "cargo_only": "cardboard carton",
}


def detect_with_roboflow_logistics(image_path: str):
    """
    Existing trained logistics detector (Roboflow Logistics YOLOv8, ~99k images).
    Requires ROBOFLOW_API_KEY. Returns same shape as detect_with_yolo_raw.
    """
    if not ROBOFLOW_API_KEY or not image_path or not os.path.isfile(image_path):
        return []
    try:
        import json as _json
        import urllib.error
        import urllib.parse
        import urllib.request
    except Exception:
        return []

    try:
        conf_pct = int(max(1, min(99, ROBOFLOW_MIN_CONF * 100)))
        model = ROBOFLOW_LOGISTICS_MODEL.strip().strip("/")
        qs = urllib.parse.urlencode(
            {"api_key": ROBOFLOW_API_KEY, "confidence": conf_pct, "overlap": 30}
        )
        url = f"https://detect.roboflow.com/{model}?{qs}"
        with open(image_path, "rb") as fh:
            body = fh.read()
        req = urllib.request.Request(
            url,
            data=body,
            method="POST",
            headers={"Content-Type": "application/octet-stream"},
        )
        with urllib.request.urlopen(req, timeout=25) as resp:
            payload = _json.loads(resp.read().decode("utf-8"))
        detections = []
        for p in payload.get("predictions") or []:
            label = str(p.get("class") or "").lower().replace("_", " ")
            conf = float(p.get("confidence") or 0) / (
                100.0 if float(p.get("confidence") or 0) > 1 else 1.0
            )
            # Roboflow sometimes returns 0–1, sometimes 0–100
            if conf > 1:
                conf = conf / 100.0
            x = float(p.get("x") or 0)
            y = float(p.get("y") or 0)
            w = float(p.get("width") or 0)
            h = float(p.get("height") or 0)
            detections.append(
                {
                    "class_id": None,
                    "label": label,
                    "confidence": conf,
                    "bbox": [x - w / 2, y - h / 2, x + w / 2, y + h / 2],
                    "source": "roboflow_logistics",
                }
            )
        detections.sort(key=lambda d: d["confidence"], reverse=True)
        return detections
    except Exception:
        return []


def detect_with_yolo_raw(image_path: str):
    """COCO YOLO fallback — not logistics-trained."""
    if not image_path or not os.path.isfile(image_path):
        return []
    try:
        from ultralytics import YOLO  # type: ignore
    except Exception:
        return []

    try:
        model = YOLO(os.environ.get("YOLO_MODEL", "yolov8n.pt"))
        results = model.predict(image_path, conf=0.05, verbose=False)
        detections = []
        for r0 in results or []:
            names = r0.names or {}
            boxes = getattr(r0, "boxes", None)
            if boxes is None:
                continue
            for box in boxes:
                cls_id = int(box.cls[0].item()) if hasattr(box.cls[0], "item") else int(box.cls[0])
                conf = float(box.conf[0].item()) if hasattr(box.conf[0], "item") else float(box.conf[0])
                label = str(names.get(cls_id, "")).lower()
                xyxy = box.xyxy[0].tolist() if hasattr(box.xyxy[0], "tolist") else list(box.xyxy[0])
                detections.append(
                    {
                        "class_id": cls_id,
                        "label": label,
                        "confidence": conf,
                        "bbox": xyxy,
                        "source": "coco_yolo",
                    }
                )
        detections.sort(key=lambda d: d["confidence"], reverse=True)
        return detections
    except Exception:
        return []


def vision_decision(detections):
    """Apply confidence + margin gates. Returns (top, status, evidence)."""
    if not detections:
        return None, "identification_failed", "No vision detections"
    top = detections[0]
    top_conf = float(top["confidence"])
    src = top.get("source") or "vision"
    if top_conf < YOLO_MIN_CONF:
        return (
            top,
            "identification_failed",
            f"Top {src} class “{top['label']}” conf {top_conf:.2f} < {YOLO_MIN_CONF}",
        )
    if len(detections) > 1:
        margin = top_conf - float(detections[1]["confidence"])
        if margin < YOLO_MIN_MARGIN:
            opts = [d["label"] for d in detections[:3]]
            return (
                top,
                "needs_user_confirmation",
                f"Ambiguous {src} top classes {opts} (margin {margin:.2f} < {YOLO_MIN_MARGIN})",
            )
    return top, "ok", f"{src} “{top['label']}” conf {top_conf:.2f}"


def _label_to_catalog_hints(label: str, goods):
    """Map a vision label to one or more catalog suggestion names."""
    low = str(label or "").lower().strip()
    out = []
    if low == "refrigerator":
        out.extend(
            [
                "washing machine",
                "refrigerator",
                "portable mini refrigerator",
                "dishwasher",
            ]
        )
        return out

    hint = LOGISTICS_TO_HINT.get(low) or COCO_TO_HINT.get(low) or low
    mapped = find_goods_by_name(hint, goods)
    if mapped and mapped.get("name"):
        out.append(mapped["name"])
    elif hint and hint not in GENERIC_NAMES:
        hit, score = match_goods(hint, goods)
        if hit and score >= 40:
            out.append(hit.get("name"))
    return out


def soft_vision_suggestions(image_path, goods):
    """
    Photos → soft catalog suggestions only (never auto-price).
    Prefers Roboflow Logistics pretrained when ROBOFLOW_API_KEY is set;
    falls back to COCO YOLO.
    """
    if not image_path:
        return {
            "yolo_label": None,
            "yolo_confidence": None,
            "bbox": None,
            "ai_suggestions": [],
            "visual_evidence": None,
            "vision_source": None,
        }

    dets = detect_with_roboflow_logistics(image_path)
    source = "roboflow_logistics"
    if not dets:
        dets = detect_with_yolo_raw(image_path)
        source = "coco_yolo"

    if not dets:
        return {
            "yolo_label": None,
            "yolo_confidence": None,
            "bbox": None,
            "ai_suggestions": [],
            "visual_evidence": (
                "No confident visual hints from photo"
                + (
                    " (set ROBOFLOW_API_KEY to use Logistics pretrained model)"
                    if not ROBOFLOW_API_KEY
                    else ""
                )
            ),
            "vision_source": None,
        }

    top, gate, evidence = vision_decision(dets)
    yolo_label = top["label"] if top else None
    yolo_conf = top["confidence"] if top else None
    bbox = top["bbox"] if top else None
    suggestions = []

    if top and gate in ("ok", "needs_user_confirmation"):
        for d in dets[:5]:
            if float(d["confidence"]) < YOLO_MIN_CONF * 0.85:
                continue
            suggestions.extend(_label_to_catalog_hints(d["label"], goods))

    clean = []
    for s in suggestions:
        low = str(s).lower().strip()
        if not low or low in GENERIC_NAMES or low == "general cargo":
            continue
        if low not in [c.lower() for c in clean]:
            clean.append(s)

    return {
        "yolo_label": yolo_label,
        "yolo_confidence": yolo_conf,
        "bbox": bbox,
        "ai_suggestions": clean[:6],
        "visual_evidence": (
            f"Logistics model · {evidence}"
            if source == "roboflow_logistics"
            else evidence
        ),
        "vision_source": source,
    }


# Back-compat alias
soft_yolo_suggestions = soft_vision_suggestions
yolo_decision = vision_decision


def identify_object(payload, goods):
    """
    Catalog-first identification.
    Only the customer's selected/typed catalog name identifies goods.
    YOLO never auto-identifies — it only contributes soft suggestions.
    """
    item_name = (payload.get("item_name") or "").strip()
    image_path = payload.get("image_path")
    soft = soft_vision_suggestions(image_path, goods)

    # Explicit catalog selection / typed name — only path to "identified"
    user_hit, user_score = match_goods(item_name, goods) if item_name else (None, 0)
    if (
        user_hit
        and user_score >= 55
        and item_name.lower() not in GENERIC_NAMES
        and str(user_hit.get("name") or "").lower() != "general cargo"
    ):
        return {
            "goods": user_hit,
            "object_name": user_hit.get("name"),
            "category": user_hit.get("category"),
            "subcategory": user_hit.get("subcategory"),
            "identification_confidence": min(0.98, 0.75 + user_score / 500),
            "detection_method": "catalog_selection",
            "yolo_label": soft.get("yolo_label"),
            "yolo_confidence": soft.get("yolo_confidence"),
            "visual_evidence": f"Customer selected “{user_hit.get('name')}”",
            "identification_status": "identified",
            "candidate_types": soft.get("ai_suggestions") or None,
            "ai_suggestions": soft.get("ai_suggestions") or [],
            "bbox": soft.get("bbox"),
        }

    # No catalog selection — weight stays locked; photo may offer soft chips
    suggestions = soft.get("ai_suggestions") or []
    return {
        "goods": unknown_goods(),
        "object_name": "unknown",
        "category": "unknown",
        "subcategory": "awaiting_catalog_selection",
        "identification_confidence": 0.15,
        "detection_method": "awaiting_catalog",
        "yolo_label": soft.get("yolo_label"),
        "yolo_confidence": soft.get("yolo_confidence"),
        "visual_evidence": (
            soft.get("visual_evidence")
            or "Select goods from the catalog. Photos are evidence only."
        ),
        "identification_status": "identification_failed",
        "candidate_types": suggestions or None,
        "ai_suggestions": suggestions,
        "bbox": soft.get("bbox"),
    }


def image_aspect_adjustment(image_path: str, length_cm, width_cm, height_cm, bbox=None):
    w_px = h_px = None
    try:
        if bbox and len(bbox) >= 4:
            w_px = abs(float(bbox[2]) - float(bbox[0]))
            h_px = abs(float(bbox[3]) - float(bbox[1]))
        else:
            w_px, h_px = read_image_size(image_path)
    except Exception:
        return length_cm, width_cm, height_cm, False

    if not w_px or not h_px or h_px <= 0:
        return length_cm, width_cm, height_cm, False

    aspect = w_px / h_px
    catalog_aspect = (length_cm / height_cm) if height_cm else aspect
    if catalog_aspect <= 0:
        return length_cm, width_cm, height_cm, False
    scale = max(0.8, min(1.25, aspect / catalog_aspect))
    return (
        round(length_cm * scale, 2),
        round(width_cm, 2),
        round(height_cm / scale, 2) if scale else height_cm,
        True,
    )


def estimate_weight(detected_goods, identity, payload):
    """Stage 2 — weight only. Does not change object identity."""
    quantity = max(int(_num(payload.get("quantity"), 1) or 1), 1)
    image_path = payload.get("image_path")
    declared_weight = payload.get("declared_weight_kg")
    override_l = _num(payload.get("length_cm"))
    override_w = _num(payload.get("width_cm"))
    override_h = _num(payload.get("height_cm"))
    bbox = identity.get("bbox")
    status = identity.get("identification_status")

    # Volume can still be estimated for layout; weight waits for a concrete identity
    length = override_l if override_l else _num(detected_goods.get("typical_length_cm"), 80)
    width = override_w if override_w else _num(detected_goods.get("typical_width_cm"), 60)
    height = override_h if override_h else _num(detected_goods.get("typical_height_cm"), 70)

    # Customer-typed weight is authoritative even when the goods are not in the catalog.
    declared_value = None
    if declared_weight not in (None, ""):
        try:
            declared_value = float(declared_weight)
        except (TypeError, ValueError):
            declared_value = None
    has_declared = declared_value is not None and declared_value > 0
    unidentified = status in ("identification_failed", "partially_identified")

    if not has_declared and unidentified and str(
        identity.get("object_name") or ""
    ).lower() in ("unknown", "household appliance"):
        return {
            "estimated_length_cm": None,
            "estimated_width_cm": None,
            "estimated_height_cm": None,
            "estimated_volume_m3": None,
            "volume_is_rough": False,
            "volume_confidence": 0.0,
            "estimated_density": None,
            "density_unit": None,
            "estimated_weight_kg": None,
            "weight_min_kg": None,
            "weight_max_kg": None,
            "weight_source": None,
            "weight_method": "deferred",
            "weight_verified": False,
            "pricing_status": "price_pending",
            "quantity": quantity,
            "formula": "weight unavailable until goods are identified",
            "formula_detail": {
                "volume_m3": None,
                "method": "deferred",
                "expression": "Weight unavailable until goods are identified",
            },
        }

    if image_path and not (override_l and override_w and override_h):
        length, width, height, _ = image_aspect_adjustment(
            image_path, length, width, height, bbox=bbox
        )

    length_m = length / 100.0
    width_m = width / 100.0
    height_m = height / 100.0
    volume_total = length_m * width_m * height_m * quantity

    method = str(detected_goods.get("weight_method") or "reference").lower()
    density = _num(detected_goods.get("estimated_density"))
    ref_weight = _num(detected_goods.get("typical_weight_kg"))
    weight_min = _num(detected_goods.get("weight_min_kg"))
    weight_max = _num(detected_goods.get("weight_max_kg"))

    # Metal rod / bar: weight from cross-section × length × density (not photo alone)
    diameter_mm = _num(payload.get("diameter_mm"))
    rod_length_m = _num(payload.get("length_m")) or (_num(payload.get("length_cm")) or 0) / 100.0
    if method == "dimensions" or "rod" in str(detected_goods.get("name") or "").lower():
        method = "dimensions"
        density = density or 7850.0  # steel default

    customer_override = False
    weight = None
    weight_source = None
    method_used = method
    volume_confidence = 0.55
    volume_is_rough = True

    if declared_weight not in (None, ""):
        try:
            weight = float(declared_weight)
            customer_override = True
            weight_source = "customer_declared"
            method_used = "customer_override"
            volume_confidence = 0.4
        except (TypeError, ValueError):
            pass

    if weight is None and method == "dimensions":
        if diameter_mm and rod_length_m and diameter_mm > 0 and rod_length_m > 0:
            diameter_m = diameter_mm / 1000.0
            area = math.pi * (diameter_m / 2.0) ** 2
            weight = quantity * area * rod_length_m * density
            weight_source = "dimensions_x_density"
            method_used = "dimensions"
            weight_min = round(weight * 0.95, 2)
            weight_max = round(weight * 1.05, 2)
            volume_total = quantity * area * rod_length_m
            volume_confidence = 0.8
            volume_is_rough = False
            length = rod_length_m * 100
            width = diameter_mm / 10.0
            height = diameter_mm / 10.0
        else:
            return {
                "estimated_length_cm": None,
                "estimated_width_cm": None,
                "estimated_height_cm": None,
                "estimated_volume_m3": None,
                "volume_is_rough": False,
                "volume_confidence": 0.0,
                "estimated_density": density,
                "density_unit": "kg_per_m3",
                "estimated_weight_kg": None,
                "weight_min_kg": None,
                "weight_max_kg": None,
                "weight_source": None,
                "weight_method": "dimensions_required",
                "weight_verified": False,
                "pricing_status": "price_pending",
                "quantity": quantity,
                "formula": "rod weight needs diameter_mm + length_m + quantity",
                "formula_detail": {
                    "method": "dimensions_required",
                    "expression": "Enter diameter (mm), length (m) and quantity for metal rods",
                    "density_kg_per_m3": density,
                },
                "requires_dimensions": True,
            }

    if weight is None:
        if method == "density" and density:
            weight = volume_total * density
            weight_source = "volume_x_density"
            method_used = "density"
            weight_min = round(weight * 0.75, 2)
            weight_max = round(weight * 1.35, 2)
            volume_confidence = 0.5
            volume_is_rough = True
        elif ref_weight is not None:
            weight = ref_weight * quantity
            weight_source = "product_reference"
            method_used = "reference"
            weight_min = (weight_min if weight_min is not None else ref_weight * 0.7) * quantity
            weight_max = (weight_max if weight_max is not None else ref_weight * 1.4) * quantity
            volume_confidence = 0.45
            volume_is_rough = True
        else:
            weight = None
            weight_source = "unverified"
            method_used = "none"
            weight_min = None
            weight_max = None

    # Unknown goods: keep the customer's weight but do not invent a volume from default dimensions.
    if customer_override and unidentified:
        length = width = height = None
        volume_total = None
        volume_is_rough = False

    return {
        "estimated_length_cm": round(length, 2) if length is not None else None,
        "estimated_width_cm": round(width, 2) if width is not None else None,
        "estimated_height_cm": round(height, 2) if height is not None else None,
        "estimated_volume_m3": round(volume_total, 4) if volume_total is not None else None,
        "volume_is_rough": volume_is_rough,
        "volume_confidence": round(volume_confidence, 3),
        "estimated_density": round(density, 3) if density and method_used in ("density", "dimensions") else None,
        "density_unit": "kg_per_m3" if method_used in ("density", "dimensions") else None,
        "estimated_weight_kg": round(weight, 2) if weight is not None else None,
        "weight_min_kg": round(weight_min, 2) if weight_min is not None else None,
        "weight_max_kg": round(weight_max, 2) if weight_max is not None else None,
        "weight_source": weight_source,
        "weight_method": method_used,
        "weight_verified": customer_override,
        "pricing_status": "ready" if weight is not None else "price_pending",
        "quantity": quantity,
        "requires_dimensions": False,
        "formula": (
            "weight = π(d/2)² × L × density"
            if method_used == "dimensions"
            else "weight = volume × density"
            if method_used == "density"
            else "weight = product/category reference"
            if method_used == "reference"
            else "weight not estimated"
        ),
        "formula_detail": {
            "length_m": round(length_m, 4) if length_m else None,
            "width_m": round(width_m, 4) if width_m else None,
            "height_m": round(height_m, 4) if height_m else None,
            "diameter_mm": diameter_mm,
            "volume_m3": round(volume_total, 4) if volume_total is not None else None,
            "density_kg_per_m3": round(density, 3) if density else None,
            "reference_weight_kg": ref_weight,
            "quantity": quantity,
            "weight_kg": round(weight, 2) if weight is not None else None,
            "weight_range_kg": (
                [round(weight_min, 2), round(weight_max, 2)]
                if weight_min is not None and weight_max is not None
                else None
            ),
            "method": method_used,
            "expression": (
                f"π×({diameter_mm}/2000)²×{rod_length_m}×{quantity}×{density} ≈ {weight:.2f} kg"
                if method_used == "dimensions" and weight is not None and diameter_mm
                else f"({length_m:.4f}×{width_m:.4f}×{height_m:.4f})×{quantity}×{density} = {weight:.2f} kg"
                if method_used == "density" and density and weight is not None
                else (
                    f"reference {ref_weight} kg × {quantity} ≈ {weight:.2f} kg "
                    f"(range {weight_min:.1f}–{weight_max:.1f})"
                    if method_used == "reference" and weight is not None
                    else "identification required before weight estimation"
                )
            ),
        },
    }


def estimate(payload):
    goods = load_goods(payload)
    identity = identify_object(payload, goods)
    detected = identity["goods"]
    weight = estimate_weight(detected, identity, payload)

    id_conf = float(identity.get("identification_confidence") or 0.2)
    weight_conf = 0.0
    if weight.get("weight_verified"):
        weight_conf = 0.9
    elif weight.get("estimated_weight_kg") is not None:
        weight_conf = 0.72 if weight.get("weight_method") == "reference" else 0.65
        if identity.get("identification_status") != "identified":
            weight_conf = min(weight_conf, 0.45)

    # Overall confidence must not exceed identification confidence
    confidence = round(min(id_conf, max(id_conf * 0.9, weight_conf * id_conf)), 3)

    object_name = identity.get("object_name") or "unknown"
    notes = (
        "Catalog-first: customer selects goods type; weight comes from catalog, "
        "dimensions, or declared kg. Photos are evidence only — vision never auto-prices."
    )
    if identity.get("identification_status") != "identified":
        notes = "Select goods from the catalog (or enter declared weight) before quoting."

    return {
        "detected_label": object_name if object_name != "unknown" else "unknown",
        "category": identity.get("category"),
        "subcategory": identity.get("subcategory"),
        "brand": None,
        "model": None,
        "contents_note": identity.get("visual_evidence"),
        "goods_id": detected.get("id"),
        **weight,
        "confidence_score": confidence,
        "detection_confidence": round(id_conf, 3),
        "classification_confidence": round(id_conf, 3),
        "weight_estimation_confidence": round(weight_conf, 3),
        "volume_confidence": weight.get("volume_confidence", 0.0),
        "volume_is_rough": bool(weight.get("volume_is_rough")),
        "pricing_status": weight.get("pricing_status")
        or ("ready" if weight.get("estimated_weight_kg") is not None else "price_pending"),
        "requires_dimensions": bool(weight.get("requires_dimensions")),
        "identification_status": identity.get("identification_status"),
        "visual_evidence": identity.get("visual_evidence"),
        "candidate_types": identity.get("candidate_types"),
        "ai_suggestions": identity.get("ai_suggestions") or [],
        "model_version": "catalog-first-v1",
        "detection_method": identity.get("detection_method"),
        "yolo_label": identity.get("yolo_label"),
        "yolo_confidence": identity.get("yolo_confidence"),
        "estimation_status": (
            "customer_confirmed"
            if weight.get("weight_verified")
            else "awaiting_identification"
            if identity.get("identification_status") != "identified"
            or weight.get("requires_dimensions")
            else "estimated"
        ),
        "is_ai_estimate": False,
        "verification": "Customer catalog" if identity.get("identification_status") == "identified" else "Pending",
        "notes": notes,
        "suggested_item_name": (
            object_name
            if identity.get("identification_status") == "identified"
            and object_name not in GENERIC_NAMES
            and object_name not in ("unknown", "household appliance")
            else None
        ),
        "weight_method_hint": detected.get("weight_method"),
    }


if __name__ == "__main__":
    body = sys.stdin.read() or "{}"
    payload = json.loads(body)
    print(json.dumps(estimate(payload)))
