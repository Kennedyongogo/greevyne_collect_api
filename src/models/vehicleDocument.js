const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const VehicleDocument = sequelize.define(
    "VehicleDocument",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      vehicle_id: { type: DataTypes.UUID, allowNull: false },
      document_type: {
        type: DataTypes.ENUM("insurance", "inspection", "logbook", "road_license", "other"),
        allowNull: false,
      },
      document_number: { type: DataTypes.STRING(100), allowNull: true },
      document_url: { type: DataTypes.STRING(255), allowNull: false },
      issued_at: { type: DataTypes.DATEONLY, allowNull: true },
      expires_at: { type: DataTypes.DATEONLY, allowNull: true },
      verification_status: {
        type: DataTypes.ENUM("pending", "verified", "rejected"),
        allowNull: false,
        defaultValue: "pending",
      },
      verified_by: { type: DataTypes.UUID, allowNull: true },
      verified_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: "vehicle_documents",
      timestamps: true,
      underscored: true,
    }
  );

  return VehicleDocument;
};
