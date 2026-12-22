const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const CargoItem = sequelize.define(
    "CargoItem",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      transport_request_id: { type: DataTypes.UUID, allowNull: false },
      item_name: { type: DataTypes.STRING(120), allowNull: false },
      quantity: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
      declared_weight_kg: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      declared_length_cm: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      declared_width_cm: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      declared_height_cm: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      is_fragile: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      special_handling_notes: { type: DataTypes.STRING(255), allowNull: true },
      // Customer's own words about what is being moved (free text, optional).
      description: { type: DataTypes.TEXT, allowNull: true },
    },
    {
      tableName: "cargo_items",
      timestamps: true,
      underscored: true,
    }
  );

  return CargoItem;
};
