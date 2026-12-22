const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const CargoImage = sequelize.define(
    "CargoImage",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      cargo_item_id: { type: DataTypes.UUID, allowNull: false },
      image_url: { type: DataTypes.STRING(255), allowNull: false },
      uploaded_by: { type: DataTypes.UUID, allowNull: true },
      taken_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: "cargo_images",
      timestamps: true,
      underscored: true,
    }
  );

  return CargoImage;
};
