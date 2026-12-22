const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const VehicleType = sequelize.define(
    "VehicleType",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      code: { type: DataTypes.STRING(40), allowNull: false, unique: true },
      name: { type: DataTypes.STRING(100), allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      min_payload_kg: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      max_payload_kg: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      min_volume_m3: { type: DataTypes.DECIMAL(10, 3), allowNull: true },
      max_volume_m3: { type: DataTypes.DECIMAL(10, 3), allowNull: true },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: "vehicle_types",
      timestamps: true,
      underscored: true,
    }
  );

  return VehicleType;
};
