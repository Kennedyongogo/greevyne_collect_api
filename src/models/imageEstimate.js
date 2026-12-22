const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const ImageEstimate = sequelize.define(
    "ImageEstimate",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      user_id: { type: DataTypes.UUID, allowNull: true },
      cargo_item_id: { type: DataTypes.UUID, allowNull: true },
      goods_id: { type: DataTypes.UUID, allowNull: true },
      image_url: { type: DataTypes.STRING(255), allowNull: true },
      detected_item: { type: DataTypes.STRING(120), allowNull: true },
      category: { type: DataTypes.STRING(80), allowNull: true },
      estimated_length_cm: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      estimated_width_cm: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      estimated_height_cm: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      estimated_volume_m3: { type: DataTypes.DECIMAL(12, 4), allowNull: true },
      estimated_density: { type: DataTypes.DECIMAL(12, 3), allowNull: true },
      density_unit: { type: DataTypes.STRING(20), allowNull: true, defaultValue: "kg_per_m3" },
      estimated_weight_kg: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      confidence_score: { type: DataTypes.DECIMAL(4, 3), allowNull: true },
      quantity: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
      model_version: { type: DataTypes.STRING(80), allowNull: true },
      detection_method: { type: DataTypes.STRING(40), allowNull: true },
      formula: {
        type: DataTypes.STRING(80),
        allowNull: false,
        defaultValue: "weight = volume × density",
      },
      estimation_status: {
        type: DataTypes.ENUM("pending", "estimated", "customer_confirmed", "verified", "rejected"),
        allowNull: false,
        defaultValue: "estimated",
      },
      breakdown_json: { type: DataTypes.JSONB, allowNull: true },
    },
    {
      tableName: "image_estimates",
      timestamps: true,
      underscored: true,
    }
  );

  return ImageEstimate;
};
