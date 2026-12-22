const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const CargoEstimate = sequelize.define(
    "CargoEstimate",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      cargo_item_id: { type: DataTypes.UUID, allowNull: false },
      estimated_weight_kg: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      estimated_length_cm: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      estimated_width_cm: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      estimated_height_cm: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      estimated_volume_m3: { type: DataTypes.DECIMAL(10, 3), allowNull: true },
      confidence_score: { type: DataTypes.DECIMAL(4, 3), allowNull: true },
      model_version: { type: DataTypes.STRING(50), allowNull: true },
      source: {
        type: DataTypes.ENUM("ai", "manual"),
        allowNull: false,
        defaultValue: "ai",
      },
    },
    {
      tableName: "cargo_estimates",
      timestamps: true,
      underscored: true,
    }
  );

  return CargoEstimate;
};
