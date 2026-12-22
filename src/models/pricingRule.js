const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const PricingRule = sequelize.define(
    "PricingRule",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      name: { type: DataTypes.STRING(120), allowNull: false },
      scope: {
        type: DataTypes.ENUM("global", "town", "vehicle_type"),
        allowNull: false,
        defaultValue: "global",
      },
      town: { type: DataTypes.STRING(100), allowNull: true },
      vehicle_type_id: { type: DataTypes.UUID, allowNull: true },
      commission_pct: { type: DataTypes.DECIMAL(5, 2), allowNull: true },
      booking_fee_flat: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      waiting_fee_per_minute: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      minimum_charge: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      effective_from: { type: DataTypes.DATE, allowNull: true },
      effective_to: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: "pricing_rules",
      timestamps: true,
      underscored: true,
    }
  );

  return PricingRule;
};
