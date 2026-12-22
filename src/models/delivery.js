const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const Delivery = sequelize.define(
    "Delivery",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      booking_id: { type: DataTypes.UUID, allowNull: false },
      transporter_id: { type: DataTypes.UUID, allowNull: false },
      vehicle_id: { type: DataTypes.UUID, allowNull: false },
      driver_user_id: { type: DataTypes.UUID, allowNull: true },
      status: {
        type: DataTypes.ENUM("assigned", "picked_up", "in_transit", "delivered", "failed"),
        allowNull: false,
        defaultValue: "assigned",
      },
      pickup_confirmed_at: { type: DataTypes.DATE, allowNull: true },
      delivered_at: { type: DataTypes.DATE, allowNull: true },
      failure_reason: { type: DataTypes.STRING(255), allowNull: true },
      /** 6-digit code the receiver gives the driver. Shown only to the customer. */
      receiver_otp: { type: DataTypes.STRING(10), allowNull: true },
    },
    {
      tableName: "deliveries",
      timestamps: true,
      underscored: true,
    }
  );

  return Delivery;
};
