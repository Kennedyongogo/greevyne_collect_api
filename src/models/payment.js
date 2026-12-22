const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const Payment = sequelize.define(
    "Payment",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      booking_id: { type: DataTypes.UUID, allowNull: false },
      customer_id: { type: DataTypes.UUID, allowNull: false },
      provider: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "mpesa" },
      provider_reference: { type: DataTypes.STRING(120), allowNull: true, unique: true },
      amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
      currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: "KES" },
      status: {
        type: DataTypes.ENUM("pending", "paid", "failed", "refunded"),
        allowNull: false,
        defaultValue: "pending",
      },
      paid_at: { type: DataTypes.DATE, allowNull: true },
      metadata_json: { type: DataTypes.JSONB, allowNull: true },
    },
    {
      tableName: "payments",
      timestamps: true,
      underscored: true,
    }
  );

  return Payment;
};
