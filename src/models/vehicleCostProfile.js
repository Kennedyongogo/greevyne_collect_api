const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const VehicleCostProfile = sequelize.define(
    "VehicleCostProfile",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      vehicle_id: { type: DataTypes.UUID, allowNull: false, unique: true },
      fuel_consumption_km_per_liter: { type: DataTypes.DECIMAL(8, 3), allowNull: true },
      /** Driver-advertised price customers see: KES per km */
      rate_per_km: { type: DataTypes.DECIMAL(10, 4), allowNull: true },
      driver_cost_per_trip: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      maintenance_cost_per_km: { type: DataTypes.DECIMAL(10, 4), allowNull: true },
      tyre_cost_per_km: { type: DataTypes.DECIMAL(10, 4), allowNull: true },
      depreciation_cost_per_km: { type: DataTypes.DECIMAL(10, 4), allowNull: true },
      target_margin_pct: { type: DataTypes.DECIMAL(5, 2), allowNull: true },
      min_trip_charge: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      loading_fee: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      offloading_fee: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      waiting_fee_per_hour: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      night_surcharge_pct: { type: DataTypes.DECIMAL(5, 2), allowNull: true },
      return_trip_pct: { type: DataTypes.DECIMAL(5, 2), allowNull: true },
    },
    {
      tableName: "vehicle_cost_profiles",
      timestamps: true,
      underscored: true,
    }
  );

  return VehicleCostProfile;
};
