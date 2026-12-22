const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const WeightVerification = sequelize.define(
    "WeightVerification",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      image_estimate_id: { type: DataTypes.UUID, allowNull: false },
      actual_weight_kg: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
      verified_by: { type: DataTypes.UUID, allowNull: true },
      verification_date: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      notes: { type: DataTypes.STRING(255), allowNull: true },
      source: {
        type: DataTypes.ENUM("customer", "driver", "admin", "scale"),
        allowNull: false,
        defaultValue: "customer",
      },
    },
    {
      tableName: "weight_verifications",
      timestamps: true,
      underscored: true,
    }
  );

  return WeightVerification;
};
