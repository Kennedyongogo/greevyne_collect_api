const fs = require("fs");
const path = require("path");
const {
  Vehicle,
  VehicleType,
  VehicleDocument,
  VehicleAvailability,
  VehicleCostProfile,
  Transporter,
  DriverProfile,
  TransporterMember,
} = require("../models");
const { publicUploadPath, uploadsRoot } = require("../middleware/upload");
const { markDriverForReReview } = require("../services/driverVerification");
const { bustDriverPublicCaches } = require("../middleware/cache");

const DOCUMENT_TYPES = ["insurance", "inspection", "logbook", "road_license", "other"];

async function afterDriverSetupMutation(userId) {
  if (!userId) return { review_required: false };
  const result = await markDriverForReReview(userId);
  await bustDriverPublicCaches(userId);
  return { review_required: Boolean(result.changed) };
}

const DEFAULT_VEHICLE_TYPES = [
  { code: "boda_boda", name: "Boda boda", min_payload_kg: 5, max_payload_kg: 60 },
  { code: "tuk_tuk", name: "Tuk-tuk", min_payload_kg: 50, max_payload_kg: 500 },
  { code: "matatu", name: "Matatu (14-seater)", min_payload_kg: 200, max_payload_kg: 1000 },
  { code: "pickup", name: "Pickup", min_payload_kg: 500, max_payload_kg: 1500 },
  { code: "van", name: "Van", min_payload_kg: 800, max_payload_kg: 2500 },
  { code: "light_truck", name: "Light truck", min_payload_kg: 2000, max_payload_kg: 5000 },
  { code: "lorry", name: "Lorry", min_payload_kg: 5000, max_payload_kg: 15000 },
  { code: "trailer", name: "Trailer / semi", min_payload_kg: 15000, max_payload_kg: 40000 },
];

async function resolveTransporterIdForUser(userId, requestedTransporterId) {
  if (requestedTransporterId) {
    const membership = await TransporterMember.findOne({
      where: { transporter_id: requestedTransporterId, user_id: userId, is_active: true },
    });
    const owned = await Transporter.findOne({
      where: { id: requestedTransporterId, owner_user_id: userId },
    });
    if (membership || owned) return requestedTransporterId;
    return null;
  }

  const owned = await Transporter.findOne({ where: { owner_user_id: userId, is_active: true } });
  if (owned) return owned.id;

  const profile = await DriverProfile.findOne({ where: { user_id: userId } });
  if (profile?.transporter_id) return profile.transporter_id;

  const membership = await TransporterMember.findOne({ where: { user_id: userId, is_active: true } });
  return membership ? membership.transporter_id : null;
}

exports.listVehicleTypes = async (_req, res, next) => {
  try {
    for (const row of DEFAULT_VEHICLE_TYPES) {
      await VehicleType.findOrCreate({
        where: { code: row.code },
        defaults: { ...row, is_active: true },
      });
    }

    const rows = await VehicleType.findAll({
      where: { is_active: true },
      order: [["name", "ASC"]],
    });

    return res.json({ success: true, data: rows });
  } catch (error) {
    return next(error);
  }
};

exports.upsertVehicleCostProfile = async (req, res, next) => {
  try {
    const vehicle = await Vehicle.findByPk(req.params.id);
    if (!vehicle) return res.status(404).json({ success: false, message: "Vehicle not found" });

    const allowedTransporterId = await resolveTransporterIdForUser(req.userId, vehicle.transporter_id);
    const isAdmin = req.user?.role === "admin";
    if (!isAdmin && !allowedTransporterId) {
      return res.status(403).json({ success: false, message: "Access denied" });
    }

    const payload = {
      fuel_consumption_km_per_liter: req.body.fuel_consumption_km_per_liter ?? null,
      rate_per_km: req.body.rate_per_km ?? null,
      driver_cost_per_trip: req.body.driver_cost_per_trip ?? null,
      maintenance_cost_per_km: req.body.maintenance_cost_per_km ?? null,
      tyre_cost_per_km: req.body.tyre_cost_per_km ?? null,
      depreciation_cost_per_km: req.body.depreciation_cost_per_km ?? null,
      target_margin_pct: req.body.target_margin_pct ?? null,
      min_trip_charge: req.body.min_trip_charge ?? null,
      loading_fee: req.body.loading_fee ?? null,
      offloading_fee: req.body.offloading_fee ?? null,
      waiting_fee_per_hour: req.body.waiting_fee_per_hour ?? null,
      night_surcharge_pct: req.body.night_surcharge_pct ?? null,
      return_trip_pct: req.body.return_trip_pct ?? null,
    };

    const existing = await VehicleCostProfile.findOne({ where: { vehicle_id: vehicle.id } });
    let profile;
    if (existing) {
      await existing.update(payload);
      profile = existing;
    } else {
      profile = await VehicleCostProfile.create({ vehicle_id: vehicle.id, ...payload });
    }

    const { review_required } = isAdmin
      ? { review_required: false }
      : await afterDriverSetupMutation(req.userId);

    return res.json({
      success: true,
      data: profile,
      review_required,
      message: review_required
        ? "Cost profile saved. Your account is pending admin review again before you can receive jobs."
        : undefined,
    });
  } catch (error) {
    return next(error);
  }
};

exports.createVehicle = async (req, res, next) => {
  try {
    const {
      vehicle_type_id,
      registration_number,
      make,
      model,
      year,
      color,
      fuel_type,
      payload_kg,
      cargo_volume_m3,
      fuel_consumption_km_per_liter,
      transporter_id,
    } = req.body;

    if (!vehicle_type_id || !registration_number) {
      return res.status(400).json({
        success: false,
        message: "vehicle_type_id and registration_number are required",
      });
    }

    const resolvedTransporterId = await resolveTransporterIdForUser(req.userId, transporter_id);
    if (!resolvedTransporterId) {
      return res.status(400).json({
        success: false,
        message: "No transporter linked. Complete driver onboarding first.",
        code: "TRANSPORTER_REQUIRED",
      });
    }

    const vehicleType = await VehicleType.findByPk(vehicle_type_id);
    if (!vehicleType) {
      return res.status(400).json({ success: false, message: "Invalid vehicle_type_id" });
    }

    const vehicle = await Vehicle.create({
      transporter_id: resolvedTransporterId,
      vehicle_type_id,
      registration_number: String(registration_number).trim().toUpperCase(),
      make: make || null,
      model: model || null,
      year: year || null,
      color: color || null,
      fuel_type: fuel_type || "diesel",
      payload_kg: payload_kg || null,
      cargo_volume_m3: cargo_volume_m3 || null,
      fuel_consumption_km_per_liter: fuel_consumption_km_per_liter || null,
      verification_status: "pending",
      is_active: true,
    });

    const { review_required } = await afterDriverSetupMutation(req.userId);
    res.status(201).json({
      success: true,
      data: vehicle,
      review_required,
      message: review_required
        ? "Vehicle added. Your account is pending admin review again before you can receive jobs."
        : undefined,
    });
  } catch (error) {
    next(error);
  }
};

exports.updateVehicle = async (req, res, next) => {
  try {
    const vehicle = await Vehicle.findByPk(req.params.id);
    if (!vehicle) {
      return res.status(404).json({ success: false, message: "Vehicle not found" });
    }

    const allowedTransporterId = await resolveTransporterIdForUser(
      req.userId,
      vehicle.transporter_id
    );
    const isAdmin = req.user?.role === "admin";
    if (!isAdmin && !allowedTransporterId) {
      return res.status(403).json({ success: false, message: "Access denied" });
    }

    const updates = {};
    const fields = [
      "vehicle_type_id",
      "registration_number",
      "make",
      "model",
      "year",
      "color",
      "fuel_type",
      "payload_kg",
      "cargo_volume_m3",
      "fuel_consumption_km_per_liter",
    ];

    for (const key of fields) {
      if (req.body[key] !== undefined) updates[key] = req.body[key];
    }

    if (updates.registration_number != null) {
      updates.registration_number = String(updates.registration_number).trim().toUpperCase();
    }

    if (updates.vehicle_type_id) {
      const vehicleType = await VehicleType.findByPk(updates.vehicle_type_id);
      if (!vehicleType) {
        return res.status(400).json({ success: false, message: "Invalid vehicle_type_id" });
      }
    }

    if (!Object.keys(updates).length) {
      return res.status(400).json({ success: false, message: "No vehicle fields to update" });
    }

    await vehicle.update(updates);
    const { review_required } =
      !isAdmin && req.userId
        ? await afterDriverSetupMutation(req.userId)
        : { review_required: false };
    return res.json({
      success: true,
      data: vehicle,
      review_required,
      message: review_required
        ? "Vehicle updated. Your account is pending admin review again before you can receive jobs."
        : undefined,
    });
  } catch (error) {
    return next(error);
  }
};

exports.listVehicles = async (req, res, next) => {
  try {
    const where = {};
    if (req.query.mine === "true") {
      const transporterId = await resolveTransporterIdForUser(req.userId);
      if (!transporterId) return res.json({ success: true, data: [] });
      where.transporter_id = transporterId;
    }

    const rows = await Vehicle.findAll({
      where,
      include: [
        { model: VehicleType, as: "vehicle_type" },
        { model: Transporter, as: "transporter" },
        { model: VehicleDocument, as: "documents" },
        { model: VehicleAvailability, as: "availability_slots" },
      ],
      order: [["created_at", "DESC"]],
    });
    res.json({ success: true, data: rows });
  } catch (error) {
    next(error);
  }
};

function removeLocalUpload(fileUrl) {
  if (!fileUrl || typeof fileUrl !== "string") return;
  if (!fileUrl.startsWith("/uploads/")) return;
  const absolute = path.join(uploadsRoot, fileUrl.replace(/^\/uploads\//, ""));
  if (fs.existsSync(absolute)) {
    try {
      fs.unlinkSync(absolute);
    } catch (_err) {
      // ignore cleanup failures
    }
  }
}

exports.uploadVehicleImage = async (req, res, next) => {
  try {
    const vehicle = await Vehicle.findByPk(req.params.id);
    if (!vehicle) return res.status(404).json({ success: false, message: "Vehicle not found" });

    const allowedTransporterId = await resolveTransporterIdForUser(req.userId, vehicle.transporter_id);
    const isAdmin = req.user?.role === "admin";
    if (!isAdmin && !allowedTransporterId) {
      return res.status(403).json({ success: false, message: "Access denied" });
    }

    if (!req.file) {
      return res.status(400).json({ success: false, message: "Vehicle image file is required" });
    }

    const previous = vehicle.image_url;
    const imageUrl = publicUploadPath(req.file.path);
    await vehicle.update({ image_url: imageUrl });
    if (previous && previous !== imageUrl) removeLocalUpload(previous);
    const { review_required } =
      !isAdmin && req.userId
        ? await afterDriverSetupMutation(req.userId)
        : { review_required: false };
    return res.json({
      success: true,
      data: vehicle,
      review_required,
      message: review_required
        ? "Vehicle photo updated. Your account is pending admin review again before you can receive jobs."
        : undefined,
    });
  } catch (error) {
    return next(error);
  }
};

exports.deleteVehicleImage = async (req, res, next) => {
  try {
    const vehicle = await Vehicle.findByPk(req.params.id);
    if (!vehicle) return res.status(404).json({ success: false, message: "Vehicle not found" });

    const allowedTransporterId = await resolveTransporterIdForUser(req.userId, vehicle.transporter_id);
    const isAdmin = req.user?.role === "admin";
    if (!isAdmin && !allowedTransporterId) {
      return res.status(403).json({ success: false, message: "Access denied" });
    }

    const previous = vehicle.image_url;
    await vehicle.update({ image_url: null });
    removeLocalUpload(previous);
    const { review_required } =
      !isAdmin && req.userId
        ? await afterDriverSetupMutation(req.userId)
        : { review_required: false };
    return res.json({
      success: true,
      data: vehicle,
      review_required,
      message: review_required
        ? "Vehicle photo removed. Your account is pending admin review again before you can receive jobs."
        : undefined,
    });
  } catch (error) {
    return next(error);
  }
};

exports.addVehicleDocument = async (req, res, next) => {
  try {
    const vehicle = await Vehicle.findByPk(req.params.id);
    if (!vehicle) return res.status(404).json({ success: false, message: "Vehicle not found" });

    const allowedTransporterId = await resolveTransporterIdForUser(req.userId, vehicle.transporter_id);
    const isAdmin = req.user?.role === "admin";
    if (!isAdmin && !allowedTransporterId) {
      return res.status(403).json({ success: false, message: "Access denied" });
    }

    const documentType = String(req.body.document_type || "").trim();
    if (!DOCUMENT_TYPES.includes(documentType)) {
      return res.status(400).json({
        success: false,
        message: `document_type must be one of: ${DOCUMENT_TYPES.join(", ")}`,
      });
    }

    let documentUrl = req.body.document_url || null;
    if (req.file) {
      documentUrl = publicUploadPath(req.file.path);
    }
    if (!documentUrl) {
      return res.status(400).json({
        success: false,
        message: "Upload a document file or provide document_url",
      });
    }

    const doc = await VehicleDocument.create({
      vehicle_id: vehicle.id,
      document_type: documentType,
      document_number: req.body.document_number || null,
      document_url: documentUrl,
      issued_at: req.body.issued_at || null,
      expires_at: req.body.expires_at || null,
      verification_status: "pending",
    });
    const { review_required } =
      !isAdmin && req.userId
        ? await afterDriverSetupMutation(req.userId)
        : { review_required: false };
    res.status(201).json({
      success: true,
      data: doc,
      review_required,
      message: review_required
        ? "Document uploaded. Your account is pending admin review again before you can receive jobs."
        : undefined,
    });
  } catch (error) {
    next(error);
  }
};
