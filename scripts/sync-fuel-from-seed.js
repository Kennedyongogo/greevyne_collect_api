/**
 * Push fuel_consumption_km_per_liter from seed into DB (and other core spec fields).
 * Safer/faster than a full force reseed for fuel-economy refreshes.
 */
require("dotenv").config();
const { Op } = require("sequelize");
const {
  sequelize,
  VehicleMake,
  VehicleModelCatalog,
  VehicleModelSpec,
  setupAssociations,
} = require("../src/models");
const { CATALOG } = require("../src/services/vehicleCatalogSeed");

(async () => {
  if (typeof setupAssociations === "function") setupAssociations();

  let updated = 0;
  let missing = 0;

  for (const entry of CATALOG) {
    const make = await VehicleMake.findOne({ where: { name: entry.make } });
    if (!make) {
      missing += entry.models.length;
      continue;
    }
    for (const model of entry.models) {
      const catalogModel = await VehicleModelCatalog.findOne({
        where: { make_id: make.id, name: model.name },
      });
      if (!catalogModel) {
        missing += 1;
        continue;
      }
      for (const spec of model.specs || []) {
        if (spec.fuel_consumption_km_per_liter == null) continue;
        const [count] = await VehicleModelSpec.update(
          {
            fuel_consumption_km_per_liter: spec.fuel_consumption_km_per_liter,
            payload_kg: spec.payload_kg ?? null,
            cargo_volume_m3: spec.cargo_volume_m3 ?? null,
            fuel_type: spec.fuel_type || "diesel",
            tank_liters: spec.tank_liters ?? null,
          },
          {
            where: {
              model_id: catalogModel.id,
              year_from: spec.year_from,
              is_active: true,
            },
          }
        );
        if (count) updated += count;
        else missing += 1;
      }
    }
  }

  console.log(JSON.stringify({ updated, unmatched: missing }));
  await sequelize.close();
})().catch(async (e) => {
  console.error(e);
  try {
    await sequelize.close();
  } catch (_) {}
  process.exit(1);
});
