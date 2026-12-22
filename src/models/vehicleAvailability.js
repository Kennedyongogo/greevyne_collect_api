const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const VehicleAvailability = sequelize.define(
    "VehicleAvailability",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      vehicle_id: { type: DataTypes.UUID, allowNull: false },
      start_at: { type: DataTypes.DATE, allowNull: false },
      end_at: { type: DataTypes.DATE, allowNull: false },
      status: {
        type: DataTypes.ENUM("available", "booked", "offline"),
        allowNull: false,
        defaultValue: "available",
      },
      notes: { type: DataTypes.STRING(255), allowNull: true },
    },
    {
      tableName: "vehicle_availability",
      timestamps: true,
      underscored: true,
    }
  );

  return VehicleAvailability;
};
