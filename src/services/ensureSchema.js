const { sequelize } = require("../config/database");

async function columnExists(table, column) {
  const [rows] = await sequelize.query(
    `SELECT 1
     FROM information_schema.columns
     WHERE table_name = :table AND column_name = :column
     LIMIT 1`,
    { replacements: { table, column } }
  );
  return rows.length > 0;
}

async function addColumnIfMissing(table, column, ddl) {
  if (await columnExists(table, column)) return false;
  await sequelize.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  return true;
}

async function ensureLogisticsSchema() {
  const added = [];

  const costCols = [
    ["rate_per_km", "DECIMAL(10,4)"],
    ["loading_fee", "DECIMAL(10,2)"],
    ["offloading_fee", "DECIMAL(10,2)"],
    ["waiting_fee_per_hour", "DECIMAL(10,2)"],
    ["night_surcharge_pct", "DECIMAL(5,2)"],
    ["return_trip_pct", "DECIMAL(5,2)"],
  ];
  for (const [col, ddl] of costCols) {
    if (await addColumnIfMissing("vehicle_cost_profiles", col, ddl)) {
      added.push(`vehicle_cost_profiles.${col}`);
    }
  }

  try {
    await sequelize.query("CREATE EXTENSION IF NOT EXISTS postgis");
    added.push("postgis");
  } catch (_err) {
    // optional
  }

  const {
    Goods,
    ImageEstimate,
    WeightVerification,
    JobOffer,
    Invoice,
    Dispute,
    VehicleType,
    DriverPaymentAccount,
  } = require("../models");
  for (const model of [
    Goods,
    ImageEstimate,
    WeightVerification,
    JobOffer,
    Invoice,
    Dispute,
    DriverPaymentAccount,
  ]) {
    await model.sync();
  }

  // Additive columns for hybrid catalog
  const goodsCols = [
    ["subcategory", "VARCHAR(120)"],
    ["typical_weight_kg", "DECIMAL(10,2)"],
    ["weight_min_kg", "DECIMAL(10,2)"],
    ["weight_max_kg", "DECIMAL(10,2)"],
    ["weight_method", "VARCHAR(20) DEFAULT 'reference'"],
  ];
  for (const [col, ddl] of goodsCols) {
    if (await addColumnIfMissing("goods", col, ddl)) {
      added.push(`goods.${col}`);
    }
  }

  if (await addColumnIfMissing("cargo_items", "description", "TEXT")) {
    added.push("cargo_items.description");
  }

  // Allow null density for reference-weight goods
  try {
    await sequelize.query(
      `ALTER TABLE goods ALTER COLUMN estimated_density DROP NOT NULL`
    );
  } catch (_err) {
    // already nullable or unsupported
  }

  // Hardcoded seed catalog removed. One-shot cleanup (set in .env then remove):
  // CLEAR_SEEDED_GOODS=true  → deactivate previously seeded default names
  // CLEAR_ALL_GOODS=true     → deactivate every goods row
  const clearAll = String(process.env.CLEAR_ALL_GOODS || "").toLowerCase() === "true";
  const clearSeeded =
    clearAll ||
    String(process.env.CLEAR_SEEDED_GOODS || "").toLowerCase() === "true";

  if (clearAll) {
    const [n] = await Goods.update({ is_active: false }, { where: { is_active: true } });
    added.push(`goods_deactivated_all:${n}`);
  } else if (clearSeeded) {
    const seededNames = [
      "portable mini refrigerator",
      "refrigerator",
      "washing machine",
      "microwave",
      "cooker",
      "dishwasher",
      "metal rod",
      "television",
      "generator",
      "sofa",
      "mattress",
      "office chair",
      "dining table",
      "wardrobe",
      "motorcycle",
      "gas cylinder",
      "cardboard carton",
      "maize sack",
      "cement bag",
      "sand / aggregate",
      "general cargo",
    ];
    const { Op } = require("sequelize");
    const [n] = await Goods.update(
      { is_active: false },
      { where: { name: { [Op.in]: seededNames }, is_active: true } }
    );
    added.push(`goods_deactivated_seeded:${n}`);
  }

  // Data protection, landmarks, insurance, receiver codes, driver ratings and compliance.
  const additiveColumns = [
    ["users", "privacy_consent_at", "TIMESTAMPTZ"],
    ["users", "deletion_requested_at", "TIMESTAMPTZ"],
    ["users", "password_reset_token_hash", "VARCHAR(64)"],
    ["users", "password_reset_expires_at", "TIMESTAMPTZ"],
    ["users", "is_online", "BOOLEAN NOT NULL DEFAULT false"],
    ["transport_requests", "pickup_landmark", "VARCHAR(160)"],
    ["transport_requests", "delivery_landmark", "VARCHAR(160)"],
    ["bookings", "insurance_selected", "BOOLEAN NOT NULL DEFAULT false"],
    ["bookings", "insured_value", "DECIMAL(12,2)"],
    ["bookings", "insurance_premium", "DECIMAL(12,2)"],
    ["deliveries", "receiver_otp", "VARCHAR(10)"],
    ["driver_profiles", "rating_avg", "DECIMAL(3,2)"],
    ["driver_profiles", "rating_count", "INTEGER NOT NULL DEFAULT 0"],
    ["driver_profiles", "goods_license_expires_at", "DATE"],
  ];
  for (const [table, column, ddl] of additiveColumns) {
    try {
      if (await addColumnIfMissing(table, column, ddl)) {
        added.push(`${table}.${column}`);
      }
    } catch (err) {
      console.warn(`Schema patch ${table}.${column} skipped:`, err.message);
    }
  }

  // Vehicle types for the Kenyan market (idempotent).
  const kenyanVehicleTypes = [
    { code: "boda_boda", name: "Boda boda", description: "Motorcycle courier for small parcels", min_payload_kg: 5, max_payload_kg: 60 },
    { code: "tuk_tuk", name: "Tuk-tuk", description: "Three-wheeler for small loads", min_payload_kg: 50, max_payload_kg: 500 },
    { code: "matatu", name: "Matatu (14-seater)", description: "Van-based passenger matatu carrying light cargo", min_payload_kg: 200, max_payload_kg: 1000 },
  ];
  for (const type of kenyanVehicleTypes) {
    const [, created] = await VehicleType.findOrCreate({ where: { code: type.code }, defaults: type });
    if (created) added.push(`vehicle_type:${type.code}`);
  }

  if (added.length) {
    console.log("Schema patches applied:", added.join(", "));
  }
}

module.exports = { ensureLogisticsSchema };
