const {
  ensureVehicleCatalogSeeded,
  listMakes,
  listModels,
  listSpecs,
  listYears,
  listCatalogTree,
  lookupSpec,
} = require("../services/vehicleCatalogService");

/** GET /api/vehicles/catalog/makes?type=light_truck */
exports.listCatalogMakes = async (req, res, next) => {
  try {
    const data = await listMakes({
      typeCode: req.query.type || null,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

/** GET /api/vehicles/catalog/models?make_id=&make=&type= */
exports.listCatalogModels = async (req, res, next) => {
  try {
    const data = await listModels({
      makeId: req.query.make_id || null,
      makeName: req.query.make || null,
      typeCode: req.query.type || null,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

/** GET /api/vehicles/catalog/specs?model_id=&make=&model=&year= */
exports.listCatalogSpecs = async (req, res, next) => {
  try {
    const data = await listSpecs({
      modelId: req.query.model_id || null,
      makeName: req.query.make || null,
      modelName: req.query.model || null,
      year: req.query.year || null,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

/** GET /api/vehicles/catalog/tree?type=boda_boda — full cascade payload for one type. */
exports.listCatalogTree = async (req, res, next) => {
  try {
    const data = await listCatalogTree({
      typeCode: req.query.type || null,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/vehicles/catalog/years?make=Isuzu&model=NPR
 * Discrete manufacture years (wide list so older fleet still selectable).
 */
exports.listCatalogYears = async (req, res, next) => {
  try {
    const data = await listYears({
      modelId: req.query.model_id || null,
      makeName: req.query.make || null,
      modelName: req.query.model || null,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/vehicles/catalog/lookup?make=Isuzu&model=NPR&year=2019
 * Returns autofill payload for driver vehicle registration.
 * Any year is accepted; nearest generation band is used when needed.
 */
exports.lookupCatalogSpec = async (req, res, next) => {
  try {
    const data = await lookupSpec({
      make: req.query.make,
      model: req.query.model,
      year: req.query.year,
    });
    if (!data) {
      return res.status(404).json({
        success: false,
        message: "No catalog match for that make / model / year",
      });
    }
    return res.json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

/** POST /api/vehicles/catalog/seed — admin-only. ?force=true refreshes year bands/specs. */
exports.seedCatalog = async (req, res, next) => {
  try {
    const force = String(req.query.force || req.body?.force || "") === "true";
    const result = await ensureVehicleCatalogSeeded({ force });
    return res.json({
      success: true,
      message: result.seeded
        ? force
          ? "Vehicle catalog refreshed"
          : "Vehicle catalog seeded"
        : "Vehicle catalog already present",
      data: result,
    });
  } catch (error) {
    return next(error);
  }
};
