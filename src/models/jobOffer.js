const { DataTypes } = require("sequelize");

/**
 * One row per (booking, driver) offer. A booking is won by the first driver
 * whose offer is accepted while the booking has no Delivery yet.
 */
module.exports = (sequelize) => {
  const JobOffer = sequelize.define(
    "JobOffer",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      booking_id: { type: DataTypes.UUID, allowNull: false },
      driver_user_id: { type: DataTypes.UUID, allowNull: false },
      transporter_id: { type: DataTypes.UUID, allowNull: false },
      status: {
        type: DataTypes.ENUM("pending", "accepted", "declined", "expired", "taken"),
        allowNull: false,
        defaultValue: "pending",
      },
      expires_at: { type: DataTypes.DATE, allowNull: false },
      responded_at: { type: DataTypes.DATE, allowNull: true },
      pickup_address_text: { type: DataTypes.STRING(255), allowNull: true },
      pickup_latitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
      pickup_longitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
      delivery_address_text: { type: DataTypes.STRING(255), allowNull: true },
      delivery_latitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
      delivery_longitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
      cargo_summary: { type: DataTypes.STRING(255), allowNull: true },
      total_amount: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
      currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: "KES" },
    },
    {
      tableName: "job_offers",
      timestamps: true,
      underscored: true,
      indexes: [
        { unique: true, fields: ["booking_id", "driver_user_id"] },
        { fields: ["driver_user_id", "status"] },
      ],
    }
  );

  return JobOffer;
};
