const path = require("path");
const {
  sequelize,
  TransportRequest,
  CargoItem,
  CargoEstimate,
  CargoImage,
  ImageEstimate,
  WeightVerification,
  Route,
  Quote,
  PricingRule,
} = require("../models");
const crypto = require("crypto");
const { estimateCargo } = require("../services/cargoEstimatorService");
const { resolveTripDistance } = require("../services/geoService");
const { matchVehiclesForRequest } = require("../services/vehicleMatchingService");
const { publicUploadPath, uploadsRoot } = require("../middleware/upload");
const { cacheRead, cacheWrite } = require("../middleware/cache");

function createRequestNumber() {
  return `LR-${Date.now()}`;
}

function createQuoteNumber() {
  return `LQ-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}

function absoluteFromPublicUrl(imageUrl) {
  if (!imageUrl) return null;
  if (imageUrl.startsWith("/uploads/")) {
    return path.join(uploadsRoot, imageUrl.replace(/^\/uploads\//, ""));
  }
  return null;
}

function sanitizeEstimatePayload(result = {}) {
  return {
    estimated_weight_kg: result.estimated_weight_kg ?? null,
    estimated_length_cm: result.estimated_length_cm ?? null,
    estimated_width_cm: result.estimated_width_cm ?? null,
    estimated_height_cm: result.estimated_height_cm ?? null,
    estimated_volume_m3: result.estimated_volume_m3 ?? null,
    confidence_score: result.confidence_score ?? null,
    model_version: result.model_version ?? null,
  };
}

function publicEstimateView(result = {}, imageEstimate = null) {
  const idFailed = ["identification_failed", "partially_identified"].includes(
    String(result.identification_status || "")
  );
  const weightReady = result.estimated_weight_kg != null;
  return {
    ...sanitizeEstimatePayload(result),
    // Never present volume as confident when ID failed
    estimated_volume_m3:
      idFailed && !weightReady ? null : result.estimated_volume_m3 ?? null,
    image_estimate_id: imageEstimate?.id || null,
    detected_label: result.detected_label,
    category: result.category,
    subcategory: result.subcategory,
    contents_note: result.contents_note || null,
    estimated_density: result.estimated_density,
    density_unit: result.density_unit,
    weight_min_kg: result.weight_min_kg,
    weight_max_kg: result.weight_max_kg,
    weight_source: result.weight_source,
    weight_method: result.weight_method,
    weight_verified: Boolean(result.weight_verified),
    formula: result.formula,
    formula_detail: result.formula_detail || null,
    detection_method: result.detection_method,
    identification_status: result.identification_status || null,
    candidate_types: result.candidate_types || null,
    ai_suggestions: result.ai_suggestions || result.candidate_types || [],
    detection_confidence: result.detection_confidence,
    classification_confidence: result.classification_confidence,
    weight_estimation_confidence: result.weight_estimation_confidence,
    volume_confidence: result.volume_confidence ?? (idFailed ? 0 : null),
    volume_is_rough: Boolean(result.volume_is_rough) || (idFailed && !weightReady),
    pricing_status:
      result.pricing_status ||
      (weightReady ? "ready" : "price_pending"),
    requires_dimensions: Boolean(result.requires_dimensions),
    visual_evidence: result.visual_evidence || result.contents_note || null,
    yolo_label: result.yolo_label || null,
    yolo_confidence: result.yolo_confidence ?? null,
    successful_images: result.successful_images,
    partial_images: result.partial_images,
    failed_images: result.failed_images,
    estimation_status: result.estimation_status || imageEstimate?.estimation_status || "estimated",
    is_ai_estimate: result.is_ai_estimate !== false,
    notes: result.notes,
    suggested_item_name: result.suggested_item_name || null,
    verification: result.verification || "Pending",
  };
}

function mapEstimationStatus(status) {
  const allowed = new Set([
    "pending",
    "estimated",
    "customer_confirmed",
    "verified",
    "rejected",
  ]);
  const raw = String(status || "estimated");
  if (allowed.has(raw)) return raw;
  // API/AI may return awaiting_identification / partially_identified — store as pending
  if (
    raw === "awaiting_identification" ||
    raw === "partially_identified" ||
    raw === "identification_failed" ||
    raw === "needs_confirmation"
  ) {
    return "pending";
  }
  return "estimated";
}

async function persistImageEstimate({ result, userId, cargoItemId, imageUrl }) {
  return ImageEstimate.create({
    user_id: userId || null,
    cargo_item_id: cargoItemId || null,
    goods_id: result.goods_id || null,
    image_url: imageUrl || null,
    detected_item: result.detected_label || null,
    category: result.category || null,
    estimated_length_cm: result.estimated_length_cm ?? null,
    estimated_width_cm: result.estimated_width_cm ?? null,
    estimated_height_cm: result.estimated_height_cm ?? null,
    estimated_volume_m3: result.estimated_volume_m3 ?? null,
    estimated_density: result.estimated_density ?? null,
    density_unit: result.density_unit || "kg_per_m3",
    estimated_weight_kg: result.estimated_weight_kg ?? null,
    confidence_score: result.confidence_score ?? null,
    quantity: result.quantity || 1,
    model_version: result.model_version || null,
    detection_method: String(result.detection_method || "").slice(0, 40) || null,
    formula: String(result.formula || "weight = volume × density").slice(0, 80),
    estimation_status: mapEstimationStatus(result.estimation_status),
    breakdown_json: {
      ...(result.formula_detail || {}),
      identification_status: result.identification_status || null,
      api_estimation_status: result.estimation_status || null,
      candidate_types: result.candidate_types || null,
    },
  });
}

async function loadRequestBundle(id) {
  return TransportRequest.findByPk(id, {
    include: [
      {
        model: CargoItem,
        as: "cargo_items",
        include: [
          { model: CargoImage, as: "images" },
          { model: CargoEstimate, as: "estimates" },
        ],
      },
      { model: Route, as: "routes" },
      { model: Quote, as: "quotes" },
    ],
  });
}

exports.createTransportRequest = async (req, res, next) => {
  try {
    const row = await TransportRequest.create({
      pickup_address_text: req.body.pickup_address_text,
      pickup_latitude: req.body.pickup_latitude ?? null,
      pickup_longitude: req.body.pickup_longitude ?? null,
      delivery_address_text: req.body.delivery_address_text,
      delivery_latitude: req.body.delivery_latitude ?? null,
      delivery_longitude: req.body.delivery_longitude ?? null,
      pickup_landmark: req.body.pickup_landmark ? String(req.body.pickup_landmark).trim().slice(0, 160) : null,
      delivery_landmark: req.body.delivery_landmark ? String(req.body.delivery_landmark).trim().slice(0, 160) : null,
      preferred_pickup_at: req.body.preferred_pickup_at || null,
      notes: req.body.notes || null,
      requested_service: req.body.requested_service || "household",
      status: req.body.status || "open",
      customer_id: req.userId,
      request_number: req.body.request_number || createRequestNumber(),
    });
    res.status(201).json({ success: true, data: row });
  } catch (error) {
    next(error);
  }
};

exports.listTransportRequests = async (req, res, next) => {
  try {
    const where = req.query.mine === "true" || req.user?.role === "customer" ? { customer_id: req.userId } : {};
    const rows = await TransportRequest.findAll({
      where,
      include: [
        {
          model: CargoItem,
          as: "cargo_items",
          include: [
            { model: CargoImage, as: "images" },
            { model: CargoEstimate, as: "estimates" },
          ],
        },
        { model: Route, as: "routes" },
        { model: Quote, as: "quotes" },
      ],
      order: [["created_at", "DESC"]],
    });
    res.json({ success: true, data: rows });
  } catch (error) {
    next(error);
  }
};

exports.getTransportRequest = async (req, res, next) => {
  try {
    const row = await loadRequestBundle(req.params.id);
    if (!row) return res.status(404).json({ success: false, message: "Transport request not found" });
    if (req.user?.role === "customer" && row.customer_id !== req.userId) {
      return res.status(403).json({ success: false, message: "Access denied" });
    }
    res.json({ success: true, data: row });
  } catch (error) {
    next(error);
  }
};

exports.addCargoItem = async (req, res, next) => {
  try {
    const requestRow = await TransportRequest.findByPk(req.params.id);
    if (!requestRow) return res.status(404).json({ success: false, message: "Transport request not found" });
    if (req.user?.role === "customer" && requestRow.customer_id !== req.userId) {
      return res.status(403).json({ success: false, message: "Access denied" });
    }

    const item = await CargoItem.create({
      transport_request_id: requestRow.id,
      item_name: String(req.body.item_name || "Cargo").slice(0, 120),
      description: req.body.description ? String(req.body.description).slice(0, 2000) : null,
      quantity: req.body.quantity || 1,
      declared_weight_kg: req.body.declared_weight_kg ?? null,
      declared_length_cm: req.body.declared_length_cm ?? null,
      declared_width_cm: req.body.declared_width_cm ?? null,
      declared_height_cm: req.body.declared_height_cm ?? null,
      is_fragile: Boolean(req.body.is_fragile),
      special_handling_notes: req.body.special_handling_notes || null,
    });

    let estimate = null;
    if (req.body.auto_estimate !== false) {
      const result = await estimateCargo({
        item_name: item.item_name,
        quantity: item.quantity,
        declared_weight_kg: item.declared_weight_kg,
      });
      estimate = await CargoEstimate.create({
        cargo_item_id: item.id,
        ...sanitizeEstimatePayload(result),
        source: item.declared_weight_kg ? "manual" : "ai",
      });
      await persistImageEstimate({
        result,
        userId: req.userId,
        cargoItemId: item.id,
      });
    }

    res.status(201).json({ success: true, data: { ...item.toJSON(), estimates: estimate ? [estimate] : [] } });
  } catch (error) {
    next(error);
  }
};

function collectUploadedFiles(req) {
  const list = [];
  if (Array.isArray(req.files) && req.files.length) list.push(...req.files);
  else if (req.files?.images) list.push(...req.files.images);
  else if (req.files?.image) list.push(...[].concat(req.files.image));
  if (req.file) list.push(req.file);
  // de-dupe by path
  const seen = new Set();
  return list.filter((f) => {
    if (!f?.path || seen.has(f.path)) return false;
    seen.add(f.path);
    return true;
  });
}

function scoreEstimate(result = {}) {
  const label = String(result.detected_label || "").toLowerCase();
  const status = String(result.identification_status || "");
  let score = Number(result.detection_confidence ?? result.confidence_score) || 0;
  if (label && !["general cargo", "unknown", "household appliance", ""].includes(label)) {
    score += 0.2;
  }
  if (status === "identified") score += 0.35;
  if (status === "partially_identified" || status === "needs_confirmation") score += 0.1;
  if (status === "identification_failed") score -= 0.4;
  return score;
}

function mergeMultiImageEstimates(results = []) {
  if (!results.length) return null;

  const perImage = results.map((r) => ({
    detected_label: r.detected_label,
    identification_status: r.identification_status,
    confidence_score: r.confidence_score,
    yolo_label: r.yolo_label,
    estimated_weight_kg: r.estimated_weight_kg,
    detection_method: r.detection_method,
    candidate_types: r.candidate_types || null,
  }));

  if (results.length === 1) {
    return {
      ...results[0],
      images_used: 1,
      multi_image: false,
      formula_detail: {
        ...(results[0].formula_detail || {}),
        images_used: 1,
        per_image: perImage,
      },
    };
  }

  // Aggregate AFTER independent runs: never let one failure wipe successes
  const identified = results.filter((r) => r.identification_status === "identified");
  const partial = results.filter((r) =>
    ["partially_identified", "needs_confirmation"].includes(
      String(r.identification_status || "")
    )
  );
  const pool = identified.length ? identified : partial.length ? partial : results;
  const ranked = [...pool].sort((a, b) => scoreEstimate(b) - scoreEstimate(a));
  const best = { ...ranked[0] };

  const labels = pool.map((r) => String(r.detected_label || "").toLowerCase());
  const bestLabel = String(best.detected_label || "").toLowerCase();
  const agree = labels.filter((l) => l && l === bestLabel && l !== "unknown").length;
  const agreementRatio = pool.length ? agree / pool.length : 0;

  // Union candidate types from partial results
  const candidates = new Set();
  for (const r of results) {
    (r.candidate_types || []).forEach((c) => candidates.add(c));
  }
  if (
    !identified.length &&
    (partial.length ||
      results.some((r) => String(r.yolo_label || "").toLowerCase() === "refrigerator"))
  ) {
    [
      "washing machine",
      "refrigerator",
      "portable mini refrigerator",
      "dishwasher",
      "cooker",
      "microwave",
      "metal rod",
    ].forEach((c) => candidates.add(c));
    best.identification_status = "partially_identified";
    best.detected_label = best.detected_label || "household appliance";
    best.category = best.category || "home_appliances";
    if (best.weight_source !== "customer_declared") {
      best.estimated_weight_kg = null;
      best.weight_min_kg = null;
      best.weight_max_kg = null;
      best.pricing_status = "price_pending";
      best.weight_method = "deferred";
    }
    best.estimated_volume_m3 = null;
    best.volume_is_rough = false;
    best.volume_confidence = 0;
    best.candidate_types = [...candidates];
  }

  if (!identified.length && !partial.length) {
    // Customer-declared weight survives unidentified goods; volume is still cleared.
    if (best.weight_source !== "customer_declared") {
      best.estimated_weight_kg = null;
      best.weight_min_kg = null;
      best.weight_max_kg = null;
      best.pricing_status = "price_pending";
      best.weight_method = "deferred";
    }
    best.estimated_volume_m3 = null;
    best.volume_is_rough = false;
    best.volume_confidence = 0;
    best.identification_status = "identification_failed";
  }

  const base = Number(best.confidence_score || best.detection_confidence || 0.4);
  best.confidence_score = Math.min(
    0.82,
    Number(
      (
        base +
        (agreementRatio >= 0.67 &&
        bestLabel !== "unknown" &&
        best.identification_status === "identified"
          ? 0.05
          : 0)
      ).toFixed(3)
    )
  );
  best.images_used = results.length;
  best.successful_images = identified.length;
  best.partial_images = partial.length;
  best.failed_images = results.length - identified.length - partial.length;
  best.multi_image = true;
  best.detection_method = `${best.detection_method || "catalog"}+multi_image`;
  best.notes =
    `Analyzed ${results.length} photos independently` +
    (identified.length
      ? ` · ${identified.length} identified`
      : partial.length
        ? ` · ${partial.length} partially identified — select appliance type`
        : " · none identified — upload clearer photos or type the goods name") +
    (agreementRatio >= 0.67 && best.identification_status === "identified"
      ? ` (${agree}/${pool.length} agreed on “${best.detected_label}”).`
      : ".");
  best.formula_detail = {
    ...(best.formula_detail || {}),
    images_used: results.length,
    successful_images: identified.length,
    partial_images: partial.length,
    failed_images: best.failed_images,
    label_votes: agree,
    per_image: perImage,
  };
  return best;
}

/** Instant weight suggestion from 1..N photos (persists ImageEstimate). */
exports.previewEstimate = async (req, res, next) => {
  try {
    const files = collectUploadedFiles(req);
    const itemName =
      req.body.item_name ||
      files[0]?.originalname?.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ") ||
      "cargo";
    const quantity = Math.max(Number(req.body.quantity) || 1, 1);
    const declared =
      req.body.declared_weight_kg != null && req.body.declared_weight_kg !== ""
        ? Number(req.body.declared_weight_kg)
        : null;

    const diameterMm =
      req.body.diameter_mm != null && req.body.diameter_mm !== ""
        ? Number(req.body.diameter_mm)
        : null;
    const lengthM =
      req.body.length_m != null && req.body.length_m !== ""
        ? Number(req.body.length_m)
        : null;

    // Text-only estimates (no uploaded photos) are safe to cache briefly —
    // the same cargo description should not re-run the estimator every keystroke.
    const textOnly = files.length === 0;
    const cacheKey = textOnly
      ? `estimate-preview:${crypto
          .createHash("sha1")
          .update(
            JSON.stringify({
              itemName,
              quantity,
              declared,
              diameterMm,
              lengthM,
              length_cm: req.body.length_cm || null,
              width_cm: req.body.width_cm || null,
              height_cm: req.body.height_cm || null,
              density: req.body.density || null,
            })
          )
          .digest("hex")}`
      : null;
    if (cacheKey) {
      const cached = await cacheRead(cacheKey);
      if (cached) {
        res.setHeader("X-Cache", "HIT");
        return res.json(cached);
      }
    }

    const perImage = [];
    if (files.length) {
      for (const file of files.slice(0, 8)) {
        const one = await estimateCargo({
          item_name: itemName,
          quantity,
          declared_weight_kg: Number.isFinite(declared) ? declared : null,
          image_path: file.path,
          length_cm: req.body.length_cm,
          width_cm: req.body.width_cm,
          height_cm: req.body.height_cm,
          density: req.body.density,
          diameter_mm: Number.isFinite(diameterMm) ? diameterMm : null,
          length_m: Number.isFinite(lengthM) ? lengthM : null,
        });
        perImage.push(one);
      }
    } else {
      perImage.push(
        await estimateCargo({
          item_name: itemName,
          quantity,
          declared_weight_kg: Number.isFinite(declared) ? declared : null,
          length_cm: req.body.length_cm,
          width_cm: req.body.width_cm,
          height_cm: req.body.height_cm,
          density: req.body.density,
          diameter_mm: Number.isFinite(diameterMm) ? diameterMm : null,
          length_m: Number.isFinite(lengthM) ? lengthM : null,
        })
      );
    }

    const result = mergeMultiImageEstimates(perImage);
    const imageUrls = files.map((f) => publicUploadPath(f.path));
    const imageEstimate = await persistImageEstimate({
      result: {
        ...result,
        formula_detail: {
          ...(result.formula_detail || {}),
          image_urls: imageUrls,
        },
      },
      userId: req.userId,
      imageUrl: imageUrls[0] || null,
    });

    const payload = {
      success: true,
      data: {
        ...publicEstimateView(result, imageEstimate),
        images_used: files.length || 0,
        image_urls: imageUrls,
      },
    };
    if (cacheKey) {
      await cacheWrite(cacheKey, payload, 45);
      res.setHeader("X-Cache", "MISS");
    }
    return res.json(payload);
  } catch (error) {
    return next(error);
  }
};

exports.uploadCargoImage = async (req, res, next) => {
  try {
    const cargoItem = await CargoItem.findByPk(req.params.cargoItemId, {
      include: [{ model: TransportRequest, as: "transport_request" }],
    });
    if (!cargoItem) return res.status(404).json({ success: false, message: "Cargo item not found" });
    if (req.user?.role === "customer" && cargoItem.transport_request?.customer_id !== req.userId) {
      return res.status(403).json({ success: false, message: "Access denied" });
    }

    const files = collectUploadedFiles(req);
    if (!files.length) {
      return res.status(400).json({ success: false, message: "Cargo image file is required" });
    }

    const images = [];
    const perImage = [];
    for (const file of files.slice(0, 8)) {
      const imageUrl = publicUploadPath(file.path);
      const image = await CargoImage.create({
        cargo_item_id: cargoItem.id,
        image_url: imageUrl,
        uploaded_by: req.userId,
        taken_at: new Date(),
      });
      images.push(image);
      perImage.push(
        await estimateCargo({
          item_name: cargoItem.item_name,
          quantity: cargoItem.quantity,
          declared_weight_kg: cargoItem.declared_weight_kg,
          image_path: file.path,
        })
      );
    }

    const result = mergeMultiImageEstimates(perImage);
    const estimate = await CargoEstimate.create({
      cargo_item_id: cargoItem.id,
      ...sanitizeEstimatePayload(result),
      source: "ai",
    });
    const imageEstimate = await persistImageEstimate({
      result: {
        ...result,
        formula_detail: {
          ...(result.formula_detail || {}),
          image_urls: images.map((i) => i.image_url),
        },
      },
      userId: req.userId,
      cargoItemId: cargoItem.id,
      imageUrl: images[0]?.image_url || null,
    });

    res.status(201).json({
      success: true,
      data: {
        image: images[0],
        images,
        estimate,
        image_estimate: imageEstimate,
        ai: {
          ...publicEstimateView(result, imageEstimate),
          images_used: images.length,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

exports.estimateCargo = async (req, res, next) => {
  try {
    const cargoItem = await CargoItem.findByPk(req.params.cargoItemId, {
      include: [{ model: CargoImage, as: "images" }],
    });
    if (!cargoItem) return res.status(404).json({ success: false, message: "Cargo item not found" });

    const latestImage = cargoItem.images?.[0];
    const imagePath = absoluteFromPublicUrl(latestImage?.image_url);

    const result = await estimateCargo({
      item_name: cargoItem.item_name || req.body.item_name || "cargo",
      quantity: cargoItem.quantity || req.body.quantity || 1,
      declared_weight_kg: req.body.declared_weight_kg ?? cargoItem.declared_weight_kg,
      image_path: imagePath,
      length_cm: req.body.length_cm,
      width_cm: req.body.width_cm,
      height_cm: req.body.height_cm,
      density: req.body.density,
    });

    if (req.body.declared_weight_kg != null) {
      await cargoItem.update({ declared_weight_kg: req.body.declared_weight_kg });
    }

    const estimate = await CargoEstimate.create({
      cargo_item_id: cargoItem.id,
      ...sanitizeEstimatePayload(result),
      source: req.body.declared_weight_kg != null ? "manual" : "ai",
    });
    const imageEstimate = await persistImageEstimate({
      result,
      userId: req.userId,
      cargoItemId: cargoItem.id,
      imageUrl: latestImage?.image_url || null,
    });
    res.status(201).json({
      success: true,
      data: estimate,
      ai: publicEstimateView(result, imageEstimate),
    });
  } catch (error) {
    next(error);
  }
};

/** Customer / driver confirms actual measured weight. */
exports.verifyWeight = async (req, res, next) => {
  try {
    const estimate = await ImageEstimate.findByPk(req.params.estimateId);
    if (!estimate) {
      return res.status(404).json({ success: false, message: "Image estimate not found" });
    }
    const actual = Number(req.body.actual_weight_kg);
    if (!Number.isFinite(actual) || actual <= 0) {
      return res.status(400).json({
        success: false,
        message: "actual_weight_kg is required",
      });
    }

    const source =
      req.user?.role === "driver" ? "driver" : req.user?.role === "admin" ? "admin" : "customer";

    const verification = await WeightVerification.create({
      image_estimate_id: estimate.id,
      actual_weight_kg: actual,
      verified_by: req.userId,
      verification_date: new Date(),
      notes: req.body.notes || null,
      source: req.body.source || source,
    });

    await estimate.update({
      estimation_status: source === "customer" ? "customer_confirmed" : "verified",
      estimated_weight_kg: actual,
    });

    if (estimate.cargo_item_id) {
      await CargoItem.update(
        { declared_weight_kg: actual },
        { where: { id: estimate.cargo_item_id } }
      );
    }

    res.status(201).json({
      success: true,
      data: { verification, image_estimate: estimate },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Resolve route distance, match vehicles, optionally persist quotes.
 */
exports.matchAndQuote = async (req, res, next) => {
  try {
    const requestRow = await loadRequestBundle(req.params.id);
    if (!requestRow) {
      return res.status(404).json({ success: false, message: "Transport request not found" });
    }
    if (req.user?.role === "customer" && requestRow.customer_id !== req.userId) {
      return res.status(403).json({ success: false, message: "Access denied" });
    }
    if (!requestRow.cargo_items?.length) {
      return res.status(400).json({
        success: false,
        message: "Add at least one cargo item before matching vehicles",
      });
    }

    // Fail closed: no quotes until weight is known (ID + estimate, or declared / rod dims)
    const { cargoRequirements } = require("../services/vehicleMatchingService");
    const preflight = cargoRequirements(requestRow.cargo_items);
    if (!preflight.weight_ready) {
      return res.status(422).json({
        success: false,
        message:
          "Weight unavailable until goods are identified. Confirm the load type, enter weight, or provide rod diameter/length before matching.",
        pricing_status: "price_pending",
        requirements: preflight,
      });
    }

    const trip = await resolveTripDistance({
      sequelize,
      pickup: {
        latitude: requestRow.pickup_latitude,
        longitude: requestRow.pickup_longitude,
      },
      delivery: {
        latitude: requestRow.delivery_latitude,
        longitude: requestRow.delivery_longitude,
      },
    });

    let route = await Route.create({
      transport_request_id: requestRow.id,
      provider: trip.provider,
      distance_km: trip.distance_km,
      duration_minutes: trip.duration_minutes,
      route_geometry_json: trip.route_geometry_json,
      traffic_factor: null,
    });

    const matched = await matchVehiclesForRequest({
      cargoItems: requestRow.cargo_items,
      pickup: {
        latitude: requestRow.pickup_latitude,
        longitude: requestRow.pickup_longitude,
      },
      distance_km: trip.distance_km,
      duration_minutes: trip.duration_minutes,
      waiting_minutes: Number(req.body.waiting_minutes || 0),
      include_return: Boolean(req.body.include_return),
      is_night: Boolean(req.body.is_night),
      limit: Number(req.body.limit || 20),
    });

    const persistQuotes = req.body.persist_quotes !== false;
    const quotes = [];

    if (persistQuotes && matched.matches.length) {
      const rule = await PricingRule.findOne({ where: { is_active: true, scope: "global" } });
      const bookingFee = Number(rule?.booking_fee_flat || 0);
      const commissionPct = Number(rule?.commission_pct || 8);

      for (const m of matched.matches) {
        const commission = Number(((m.total_amount * commissionPct) / 100).toFixed(2));
        const total = Number((m.total_amount + bookingFee).toFixed(2));
        const quote = await Quote.create({
          transport_request_id: requestRow.id,
          transporter_id: m.transporter_id,
          vehicle_id: m.vehicle_id,
          route_id: route.id,
          quote_number: createQuoteNumber(),
          currency: "KES",
          base_amount: m.total_amount,
          booking_fee: bookingFee,
          commission_amount: commission,
          tax_amount: 0,
          total_amount: total,
          pricing_breakdown_json: {
            ...m.pricing_breakdown,
            suitability_score: m.suitability_score,
            distance_to_pickup_km: m.distance_to_pickup_km,
            booking_fee: bookingFee,
            commission_pct: commissionPct,
            commission_amount: commission,
          },
          status: "open",
          expires_at: new Date(Date.now() + 1000 * 60 * 60 * 6),
        });
        quotes.push(quote);
        m.quote_id = quote.id;
        m.total_amount_with_fees = total;
      }

      await requestRow.update({ status: "quoted" });
    }

    res.json({
      success: true,
      data: {
        transport_request_id: requestRow.id,
        route,
        trip: {
          distance_km: trip.distance_km,
          duration_minutes: trip.duration_minutes,
          provider: trip.provider,
          straight_line_km: trip.straight_line_km,
        },
        requirements: matched.requirements,
        fuel_price_per_liter: matched.fuel_price_per_liter,
        matches: matched.matches,
        quotes,
      },
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    next(error);
  }
};
