const { Op } = require("sequelize");
const {
  VehicleMake,
  VehicleModelCatalog,
  VehicleModelSpec,
  VehicleType,
  sequelize,
} = require("../models");
const { CATALOG } = require("./vehicleCatalogSeed");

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

let seedPromise = null;

async function ensureVehicleTypes() {
  for (const row of DEFAULT_VEHICLE_TYPES) {
    await VehicleType.findOrCreate({
      where: { code: row.code },
      defaults: { ...row, is_active: true },
    });
  }
}

async function ensureCatalogTables() {
  // Create tables if missing (works even when DB_SYNC=false on boot).
  await VehicleMake.sync();
  await VehicleModelCatalog.sync();
  await VehicleModelSpec.sync();
}

const CURRENT_YEAR = new Date().getFullYear();

/** Keep generation bands distinct (do not stretch older gens into current year). */
function normalizeYearRange(spec) {
  const yearFrom = Number(spec.year_from) || 2000;
  let yearTo = Number(spec.year_to) || CURRENT_YEAR + 1;
  // Only nudge open-ended / current-gen upper bounds forward for new model years.
  if (yearTo >= CURRENT_YEAR - 1) {
    yearTo = Math.max(yearTo, CURRENT_YEAR + 1);
  }
  return { year_from: yearFrom, year_to: yearTo };
}

async function upsertCatalogFromSeed(transaction) {
  let created = 0;
  let updated = 0;

  for (const entry of CATALOG) {
    const [make] = await VehicleMake.findOrCreate({
      where: { name: entry.make },
      defaults: {
        name: entry.make,
        country: entry.country || null,
        is_active: true,
      },
      transaction,
    });

    for (const model of entry.models) {
      const [catalogModel] = await VehicleModelCatalog.findOrCreate({
        where: { make_id: make.id, name: model.name },
        defaults: {
          make_id: make.id,
          name: model.name,
          vehicle_type_code: model.type,
          body_style: model.body_style || null,
          is_active: true,
        },
        transaction,
      });

      // Keep type/body in sync if seed improves
      await catalogModel.update(
        {
          vehicle_type_code: model.type,
          body_style: model.body_style || catalogModel.body_style,
          is_active: true,
        },
        { transaction }
      );

      for (const spec of model.specs || []) {
        const years = normalizeYearRange(spec);
        // Prefer matching by overlapping band / same fuel payload fingerprint
        let found = await VehicleModelSpec.findOne({
          where: {
            model_id: catalogModel.id,
            fuel_type: spec.fuel_type || "diesel",
            payload_kg: spec.payload_kg ?? null,
          },
          transaction,
        });
        if (!found) {
          found = await VehicleModelSpec.findOne({
            where: {
              model_id: catalogModel.id,
              year_from: spec.year_from,
              year_to: spec.year_to,
            },
            transaction,
          });
        }

        const payload = {
          model_id: catalogModel.id,
          year_from: years.year_from,
          year_to: years.year_to,
          payload_kg: spec.payload_kg ?? null,
          cargo_volume_m3: spec.cargo_volume_m3 ?? null,
          fuel_type: spec.fuel_type || "diesel",
          tank_liters: spec.tank_liters ?? null,
          fuel_consumption_km_per_liter: spec.fuel_consumption_km_per_liter ?? null,
          length_m: spec.length_m ?? null,
          width_m: spec.width_m ?? null,
          height_m: spec.height_m ?? null,
          notes: spec.notes || null,
          is_active: true,
        };

        if (found) {
          await found.update(payload, { transaction });
          updated += 1;
        } else {
          await VehicleModelSpec.create(payload, { transaction });
          created += 1;
        }
      }
    }
  }

  return { created, updated };
}

let logisticsBackfillPromise = null;

async function runCatalogUpsert({ force = false, logistics = false } = {}) {
  const t = await sequelize.transaction();
  try {
    const result = await upsertCatalogFromSeed(t);
    await t.commit();
    try {
      const { cacheWrite } = require("../middleware/cache");
      await cacheWrite("setup-bootstrap:catalog", null, 1);
    } catch {
      /* cache optional */
    }
    const makes = await VehicleMake.count();
    return { seeded: true, makes, ...result, logistics: Boolean(logistics || force) };
  } catch (error) {
    await t.rollback();
    throw error;
  }
}

/**
 * Idempotent seed. Pass { force: true } to refresh year ranges / specs from seed.
 * Safe to call from request handlers (single-flight).
 *
 * IMPORTANT: never block API requests on additive logistics backfills when a
 * commercial catalog already exists — that upsert is hundreds of remote writes.
 */
/** After first successful ensure, skip sync/count on every catalog GET. */
let catalogWarm = false;
let typesWarm = false;

async function ensureVehicleCatalogSeeded({ force = false } = {}) {
  if (!force && catalogWarm) {
    return { seeded: false, makes: -1, warm: true };
  }
  if (seedPromise) return seedPromise;

  seedPromise = (async () => {
    await ensureCatalogTables();
    await ensureVehicleTypes();
    typesWarm = true;

    const existing = await VehicleMake.count();
    const logisticsModelCount = await VehicleModelCatalog.count({
      where: { vehicle_type_code: ["boda_boda", "tuk_tuk", "matatu"] },
    });
    const needsLogisticsSeed = logisticsModelCount === 0;

    // Fresh install / explicit force: must await full upsert.
    if (force || existing === 0) {
      const result = await runCatalogUpsert({ force, logistics: needsLogisticsSeed });
      catalogWarm = true;
      return result;
    }

    catalogWarm = true;

    // Catalog already present. Backfill boda/tuk/matatu in the background so
    // driver setup / catalog GETs stay fast.
    if (needsLogisticsSeed && !logisticsBackfillPromise) {
      logisticsBackfillPromise = runCatalogUpsert({ logistics: true })
        .catch((err) => {
          console.warn("Logistics catalog backfill failed:", err.message);
          return null;
        })
        .finally(() => {
          logisticsBackfillPromise = null;
        });
    }

    return { seeded: false, makes: existing, logistics_backfill: needsLogisticsSeed };
  })().finally(() => {
    seedPromise = null;
  });

  return seedPromise;
}

/** Lightweight type ensure for bootstrap — no catalog upsert. */
async function ensureVehicleTypesReady() {
  if (typesWarm) return;
  await ensureCatalogTables();
  await ensureVehicleTypes();
  typesWarm = true;
}

function num(v) {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function specDto(spec, extras = {}) {
  return {
    id: spec.id,
    model_id: spec.model_id,
    year_from: spec.year_from,
    year_to: spec.year_to,
    payload_kg: num(spec.payload_kg),
    cargo_volume_m3: num(spec.cargo_volume_m3),
    fuel_type: spec.fuel_type,
    tank_liters: num(spec.tank_liters),
    fuel_consumption_km_per_liter: num(spec.fuel_consumption_km_per_liter),
    length_m: num(spec.length_m),
    width_m: num(spec.width_m),
    height_m: num(spec.height_m),
    notes: spec.notes,
    ...extras,
  };
}

async function listMakes({ typeCode } = {}) {
  await ensureVehicleCatalogSeeded();

  // When a vehicle type is provided, only return makes that have catalog
  // models for that type (pickup / van / light_truck / …).
  if (typeCode) {
    const code = String(typeCode).trim();
    const rows = await VehicleModelCatalog.findAll({
      where: { is_active: true, vehicle_type_code: code },
      attributes: ["make_id"],
      include: [
        {
          model: VehicleMake,
          as: "make",
          attributes: ["id", "name", "country"],
          where: { is_active: true },
          required: true,
        },
      ],
    });
    const byId = new Map();
    for (const row of rows) {
      if (row.make) byId.set(row.make.id, row.make);
    }
    return Array.from(byId.values()).sort((a, b) =>
      String(a.name).localeCompare(String(b.name))
    );
  }

  return VehicleMake.findAll({
    where: { is_active: true },
    attributes: ["id", "name", "country"],
    order: [["name", "ASC"]],
  });
}

async function listModels({ makeId, makeName, typeCode } = {}) {
  await ensureVehicleCatalogSeeded();

  let resolvedMakeId = makeId || null;
  if (!resolvedMakeId && makeName) {
    const make = await VehicleMake.findOne({
      where: { name: { [Op.iLike]: String(makeName).trim() }, is_active: true },
    });
    if (!make) return [];
    resolvedMakeId = make.id;
  }

  const where = { is_active: true };
  if (resolvedMakeId) where.make_id = resolvedMakeId;
  if (typeCode) where.vehicle_type_code = String(typeCode).trim();

  const rows = await VehicleModelCatalog.findAll({
    where,
    include: [
      {
        model: VehicleMake,
        as: "make",
        attributes: ["id", "name", "country"],
      },
    ],
    order: [
      [{ model: VehicleMake, as: "make" }, "name", "ASC"],
      ["name", "ASC"],
    ],
  });

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    body_style: row.body_style,
    vehicle_type_code: row.vehicle_type_code,
    make: row.make
      ? { id: row.make.id, name: row.make.name, country: row.make.country }
      : null,
  }));
}

async function listSpecs({ modelId, makeName, modelName, year } = {}) {
  await ensureVehicleCatalogSeeded();

  let resolvedModelId = modelId || null;
  if (!resolvedModelId && (makeName || modelName)) {
    const make = makeName
      ? await VehicleMake.findOne({
          where: { name: { [Op.iLike]: String(makeName).trim() }, is_active: true },
        })
      : null;
    const modelWhere = { is_active: true };
    if (make) modelWhere.make_id = make.id;
    if (modelName) modelWhere.name = { [Op.iLike]: String(modelName).trim() };
    const model = await VehicleModelCatalog.findOne({ where: modelWhere });
    if (!model) return [];
    resolvedModelId = model.id;
  }

  if (!resolvedModelId) return [];

  const where = { model_id: resolvedModelId, is_active: true };
  const yearNum = year != null && year !== "" ? Number(year) : null;
  if (Number.isFinite(yearNum)) {
    where.year_from = { [Op.lte]: yearNum };
    where.year_to = { [Op.gte]: yearNum };
  }

  const rows = await VehicleModelSpec.findAll({
    where,
    order: [
      ["year_from", "DESC"],
      ["year_to", "DESC"],
    ],
  });

  return rows.map((s) => specDto(s));
}

/**
 * One-shot catalog tree for a vehicle type: makes → models → specs.
 * Lets the driver setup UI cascade locally with no waits after type select.
 */
async function listCatalogTree({ typeCode } = {}) {
  await ensureVehicleCatalogSeeded();

  const code = String(typeCode || "").trim();
  if (!code) return { type: null, makes: [] };

  const models = await VehicleModelCatalog.findAll({
    where: { is_active: true, vehicle_type_code: code },
    include: [
      {
        model: VehicleMake,
        as: "make",
        attributes: ["id", "name", "country"],
        where: { is_active: true },
        required: true,
      },
      {
        model: VehicleModelSpec,
        as: "specs",
        where: { is_active: true },
        required: false,
        separate: true,
        order: [
          ["year_from", "DESC"],
          ["year_to", "DESC"],
        ],
      },
    ],
    order: [
      [{ model: VehicleMake, as: "make" }, "name", "ASC"],
      ["name", "ASC"],
    ],
  });

  const byMake = new Map();
  for (const row of models) {
    if (!row.make) continue;
    if (!byMake.has(row.make.id)) {
      byMake.set(row.make.id, {
        id: row.make.id,
        name: row.make.name,
        country: row.make.country || null,
        models: [],
      });
    }
    byMake.get(row.make.id).models.push({
      id: row.id,
      name: row.name,
      body_style: row.body_style,
      vehicle_type_code: row.vehicle_type_code,
      specs: (row.specs || []).map((s) => specDto(s)),
    });
  }

  return {
    type: code,
    makes: Array.from(byMake.values()),
  };
}

function pickNearestSpec(specs, yearNum) {
  if (!specs.length) return { spec: null, yearExact: false };
  if (!Number.isFinite(yearNum)) {
    return { spec: specs[0], yearExact: false };
  }

  let exact = null;
  let nearest = null;
  let nearestDist = Infinity;

  for (const s of specs) {
    const from = Number(s.year_from);
    const to = Number(s.year_to);
    if (yearNum >= from && yearNum <= to) {
      exact = s;
      break;
    }
    const dist = yearNum < from ? from - yearNum : yearNum - to;
    if (dist < nearestDist) {
      nearestDist = dist;
      nearest = s;
    }
  }

  return { spec: exact || nearest, yearExact: Boolean(exact) };
}

function expandYearsFromSpecs(specs, { minYear = 1995, maxYear = CURRENT_YEAR + 1 } = {}) {
  const set = new Set();
  for (const s of specs) {
    const from = Math.max(minYear, Number(s.year_from) || minYear);
    const to = Math.min(maxYear, Number(s.year_to) || maxYear);
    for (let y = from; y <= to; y += 1) set.add(y);
  }
  // Always expose a wide selectable window so odd manufacture years still work in UI.
  for (let y = minYear; y <= maxYear; y += 1) set.add(y);
  return Array.from(set).sort((a, b) => b - a);
}

async function resolveModelRow({ modelId, makeName, modelName }) {
  if (modelId) {
    return VehicleModelCatalog.findOne({
      where: { id: modelId, is_active: true },
      include: [{ model: VehicleMake, as: "make", attributes: ["id", "name", "country"] }],
    });
  }
  if (!makeName || !modelName) return null;
  const make = await VehicleMake.findOne({
    where: { name: { [Op.iLike]: String(makeName).trim() }, is_active: true },
  });
  if (!make) return null;
  return VehicleModelCatalog.findOne({
    where: {
      make_id: make.id,
      name: { [Op.iLike]: String(modelName).trim() },
      is_active: true,
    },
    include: [{ model: VehicleMake, as: "make", attributes: ["id", "name", "country"] }],
  });
}

/** Discrete manufacture years for a make/model (for dropdowns). */
async function listYears({ modelId, makeName, modelName } = {}) {
  await ensureVehicleCatalogSeeded();
  const modelRow = await resolveModelRow({ modelId, makeName, modelName });
  if (!modelRow) {
    return {
      years: expandYearsFromSpecs([]),
      catalog_years: [],
      model: null,
    };
  }

  const specs = await VehicleModelSpec.findAll({
    where: { model_id: modelRow.id, is_active: true },
    order: [["year_from", "ASC"]],
  });

  const catalogYears = [];
  for (const s of specs) {
    for (let y = Number(s.year_from); y <= Number(s.year_to); y += 1) {
      catalogYears.push(y);
    }
  }
  const uniqueCatalog = Array.from(new Set(catalogYears)).sort((a, b) => b - a);

  return {
    years: expandYearsFromSpecs(specs),
    catalog_years: uniqueCatalog,
    model: {
      id: modelRow.id,
      name: modelRow.name,
      vehicle_type_code: modelRow.vehicle_type_code,
      make: modelRow.make
        ? { id: modelRow.make.id, name: modelRow.make.name, country: modelRow.make.country }
        : null,
    },
  };
}

/**
 * One-shot lookup for driver autofill: make + model + year → best matching spec.
 * Any manufacture year is accepted; if outside a band we use the nearest spec.
 */
async function lookupSpec({ make, model, year } = {}) {
  await ensureVehicleCatalogSeeded();

  const makeName = String(make || "").trim();
  const modelName = String(model || "").trim();
  const yearNum = year != null && year !== "" ? Number(year) : null;

  if (!makeName || !modelName) {
    return null;
  }

  const modelRow = await resolveModelRow({ makeName, modelName });
  if (!modelRow?.make) return null;
  const makeRow = modelRow.make;

  const specs = await VehicleModelSpec.findAll({
    where: { model_id: modelRow.id, is_active: true },
    order: [
      ["year_from", "DESC"],
      ["year_to", "DESC"],
    ],
  });

  const { spec, yearExact } = pickNearestSpec(specs, yearNum);
  if (!spec) return null;

  const chosenYear = Number.isFinite(yearNum) ? yearNum : Number(spec.year_to);

  return {
    make: { id: makeRow.id, name: makeRow.name, country: makeRow.country },
    model: {
      id: modelRow.id,
      name: modelRow.name,
      body_style: modelRow.body_style,
      vehicle_type_code: modelRow.vehicle_type_code,
    },
    year: chosenYear,
    year_exact: yearExact,
    year_matched_band: { from: spec.year_from, to: spec.year_to },
    available_years: expandYearsFromSpecs(specs),
    spec: specDto(spec),
    suggested_vehicle_fields: {
      make: makeRow.name,
      model: modelRow.name,
      year: chosenYear,
      fuel_type: spec.fuel_type,
      payload_kg: num(spec.payload_kg),
      cargo_volume_m3: num(spec.cargo_volume_m3),
      fuel_consumption_km_per_liter: num(spec.fuel_consumption_km_per_liter),
      vehicle_type_code: modelRow.vehicle_type_code,
      tank_liters: num(spec.tank_liters),
      length_m: num(spec.length_m),
      width_m: num(spec.width_m),
      height_m: num(spec.height_m),
    },
  };
}

module.exports = {
  ensureVehicleCatalogSeeded,
  ensureVehicleTypesReady,
  listMakes,
  listModels,
  listSpecs,
  listYears,
  listCatalogTree,
  lookupSpec,
  CATALOG,
};
