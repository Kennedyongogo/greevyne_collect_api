const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const Goods = sequelize.define(
    "Goods",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      name: { type: DataTypes.STRING(120), allowNull: false, unique: true },
      category: {
        type: DataTypes.STRING(80),
        allowNull: false,
        defaultValue: "general",
      },
      subcategory: { type: DataTypes.STRING(120), allowNull: true },
      aliases: { type: DataTypes.JSONB, allowNull: true, defaultValue: [] },
      /** Typical dimensions used when depth/AR is unavailable (cm) */
      typical_length_cm: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
      typical_width_cm: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
      typical_height_cm: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
      /** Product/category reference weight (preferred for appliances/furniture) */
      typical_weight_kg: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      weight_min_kg: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      weight_max_kg: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      /**
       * reference = use typical_weight_kg
       * density = Weight = Volume × Density (bulk materials only)
       */
      weight_method: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: "reference",
      },
      /** Material density only when weight_method=density */
      estimated_density: { type: DataTypes.DECIMAL(12, 3), allowNull: true },
      density_unit: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: "kg_per_m3",
      },
      yolo_labels: { type: DataTypes.JSONB, allowNull: true, defaultValue: [] },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: "goods",
      timestamps: true,
      underscored: true,
    }
  );

  return Goods;
};
