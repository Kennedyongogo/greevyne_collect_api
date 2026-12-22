const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const VehicleModelSpec = sequelize.define(
    "VehicleModelSpec",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      model_id: { type: DataTypes.UUID, allowNull: false },
      year_from: { type: DataTypes.INTEGER, allowNull: false },
      year_to: { type: DataTypes.INTEGER, allowNull: false },
      payload_kg: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      cargo_volume_m3: { type: DataTypes.DECIMAL(10, 3), allowNull: true },
      fuel_type: {
        type: DataTypes.ENUM("petrol", "diesel", "electric", "hybrid"),
        allowNull: false,
        defaultValue: "diesel",
      },
      tank_liters: { type: DataTypes.DECIMAL(8, 2), allowNull: true },
      fuel_consumption_km_per_liter: { type: DataTypes.DECIMAL(8, 3), allowNull: true },
      length_m: { type: DataTypes.DECIMAL(6, 2), allowNull: true },
      width_m: { type: DataTypes.DECIMAL(6, 2), allowNull: true },
      height_m: { type: DataTypes.DECIMAL(6, 2), allowNull: true },
      notes: { type: DataTypes.STRING(255), allowNull: true },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: "vehicle_model_specs",
      timestamps: true,
      underscored: true,
      indexes: [{ fields: ["model_id", "year_from", "year_to"] }],
    }
  );

  return VehicleModelSpec;
};
