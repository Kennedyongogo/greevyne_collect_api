/**
 * Create catalog tables (if missing) and seed Kenya commercial vehicles.
 *
 * Usage (from lodit-api):
 *   node scripts/seedVehicleCatalog.js
 *   node scripts/seedVehicleCatalog.js --force
 */
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { sequelize } = require("../src/config/database");
const { setupAssociations, initializeModels } = require("../src/models");
const { ensureVehicleCatalogSeeded } = require("../src/services/vehicleCatalogService");
const {
  VehicleMake,
  VehicleModelCatalog,
  VehicleModelSpec,
} = require("../src/models");

const force = process.argv.includes("--force");

async function applySqlMigration() {
  const sqlPath = path.join(__dirname, "..", "migrations", "20261205_vehicle_catalog.sql");
  const sql = fs.readFileSync(sqlPath, "utf8");
  await sequelize.query(sql);
}

async function main() {
  setupAssociations();
  // Prefer explicit SQL so this works even when DB_SYNC=false
  await applySqlMigration();
  // Also sync models when enabled
  await initializeModels();

  const result = await ensureVehicleCatalogSeeded({ force });
  const makes = await VehicleMake.count();
  const models = await VehicleModelCatalog.count();
  const specs = await VehicleModelSpec.count();

  console.log(
    JSON.stringify(
      {
        ok: true,
        force,
        seed: result,
        counts: { makes, models, specs },
      },
      null,
      2
    )
  );
}

main()
  .catch((err) => {
    console.error("seedVehicleCatalog failed:", err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sequelize.close();
  });
