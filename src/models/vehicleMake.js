const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const VehicleMake = sequelize.define(
    "VehicleMake",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      name: { type: DataTypes.STRING(80), allowNull: false, unique: true },
      country: { type: DataTypes.STRING(80), allowNull: true },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: "vehicle_makes",
      timestamps: true,
      underscored: true,
    }
  );

  return VehicleMake;
};
