require("dotenv").config();
const { sequelize } = require("../src/config/database");

async function main() {
  const [cols] = await sequelize.query(`
    SELECT column_name, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_name = 'vehicle_cost_profiles'
      AND column_name = 'min_trip_charge'
  `);
  const [sample] = await sequelize.query(`
    SELECT vehicle_id, rate_per_km, min_trip_charge, updated_at
    FROM vehicle_cost_profiles
    ORDER BY updated_at DESC NULLS LAST
    LIMIT 8
  `);
  console.log(
    JSON.stringify(
      {
        column_exists: cols.length > 0,
        column: cols[0] || null,
        recent_profiles: sample,
      },
      null,
      2
    )
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sequelize.close();
  });
