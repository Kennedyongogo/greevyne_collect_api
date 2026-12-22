const { DataTypes } = require("sequelize");

/** Catalog model (make → model). Named to avoid clashing with Sequelize "model". */
module.exports = (sequelize) => {
  const VehicleModelCatalog = sequelize.define(
    "VehicleModelCatalog",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      make_id: { type: DataTypes.UUID, allowNull: false },
      vehicle_type_code: {
        type: DataTypes.STRING(40),
        allowNull: false,
        comment: "Matches vehicle_types.code: pickup, van, light_truck, lorry, trailer",
      },
      name: { type: DataTypes.STRING(120), allowNull: false },
      body_style: { type: DataTypes.STRING(80), allowNull: true },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: "vehicle_models",
      timestamps: true,
      underscored: true,
      indexes: [
        { unique: true, fields: ["make_id", "name"] },
        { fields: ["vehicle_type_code"] },
      ],
    }
  );

  return VehicleModelCatalog;
};
