const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const Booking = sequelize.define(
    "Booking",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      quote_id: { type: DataTypes.UUID, allowNull: false, unique: true },
      customer_id: { type: DataTypes.UUID, allowNull: false },
      transporter_id: { type: DataTypes.UUID, allowNull: false },
      vehicle_id: { type: DataTypes.UUID, allowNull: false },
      booking_number: { type: DataTypes.STRING(40), allowNull: false, unique: true },
      status: {
        type: DataTypes.ENUM("pending_payment", "confirmed", "in_transit", "completed", "cancelled"),
        allowNull: false,
        defaultValue: "pending_payment",
      },
      pickup_at: { type: DataTypes.DATE, allowNull: true },
      delivered_at: { type: DataTypes.DATE, allowNull: true },
      total_amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
      currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: "KES" },
      cancelled_by: { type: DataTypes.UUID, allowNull: true },
      cancellation_reason: { type: DataTypes.STRING(255), allowNull: true },
      /** Optional cargo insurance bought at checkout; premium is included in total_amount. */
      insurance_selected: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      insured_value: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
      insurance_premium: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
    },
    {
      tableName: "bookings",
      timestamps: true,
      underscored: true,
    }
  );

  return Booking;
};
