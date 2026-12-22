const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const DriverProfile = sequelize.define(
    "DriverProfile",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      user_id: { type: DataTypes.UUID, allowNull: false, unique: true },
      transporter_id: { type: DataTypes.UUID, allowNull: true },
      license_number: { type: DataTypes.STRING(60), allowNull: false, unique: true },
      license_class: { type: DataTypes.STRING(20), allowNull: true },
      license_expiry_date: { type: DataTypes.DATEONLY, allowNull: true },
      id_number: { type: DataTypes.STRING(50), allowNull: true },
      years_experience: { type: DataTypes.INTEGER, allowNull: true },
      emergency_contact_name: { type: DataTypes.STRING(120), allowNull: true },
      emergency_contact_phone: { type: DataTypes.STRING(20), allowNull: true },
      verification_status: {
        type: DataTypes.ENUM("pending", "verified", "rejected"),
        allowNull: false,
        defaultValue: "pending",
      },
      verification_notes: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      /** Average of customer ratings (1-5), updated when a review is saved. */
      rating_avg: { type: DataTypes.DECIMAL(3, 2), allowNull: true },
      rating_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      /** Goods-carrier licence expiry (required by the driver compliance check). */
      goods_license_expires_at: { type: DataTypes.DATEONLY, allowNull: true },
    },
    {
      tableName: "driver_profiles",
      timestamps: true,
      underscored: true,
    }
  );

  return DriverProfile;
};
