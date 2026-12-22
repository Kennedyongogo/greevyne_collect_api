const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const Vehicle = sequelize.define(
    "Vehicle",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      transporter_id: { type: DataTypes.UUID, allowNull: false },
      vehicle_type_id: { type: DataTypes.UUID, allowNull: false },
      registration_number: { type: DataTypes.STRING(30), allowNull: false, unique: true },
      make: { type: DataTypes.STRING(80), allowNull: true },
      model: { type: DataTypes.STRING(80), allowNull: true },
      year: { type: DataTypes.INTEGER, allowNull: true },
      color: { type: DataTypes.STRING(40), allowNull: true },
      fuel_type: {
        type: DataTypes.ENUM("petrol", "diesel", "electric", "hybrid"),
        allowNull: false,
        defaultValue: "diesel",
      },
      payload_kg: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      cargo_volume_m3: { type: DataTypes.DECIMAL(10, 3), allowNull: true },
      fuel_consumption_km_per_liter: { type: DataTypes.DECIMAL(8, 3), allowNull: true },
      image_url: { type: DataTypes.STRING(255), allowNull: true },
      verification_status: {
        type: DataTypes.ENUM("pending", "verified", "rejected"),
        allowNull: false,
        defaultValue: "pending",
      },
      current_latitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
      current_longitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: "vehicles",
      timestamps: true,
      underscored: true,
    }
  );

  return Vehicle;
};
