const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const FuelPrice = sequelize.define(
    "FuelPrice",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      source: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "FuelKenya" },
      town: { type: DataTypes.STRING(100), allowNull: false },
      super_petrol: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      diesel: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      kerosene: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      valid_from: { type: DataTypes.DATEONLY, allowNull: false },
      valid_to: { type: DataTypes.DATEONLY, allowNull: false },
      payload_json: { type: DataTypes.JSONB, allowNull: true },
    },
    {
      tableName: "fuel_prices",
      timestamps: true,
      underscored: true,
      indexes: [{ fields: ["town", "valid_from", "valid_to"] }],
    }
  );

  return FuelPrice;
};
