const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const Payout = sequelize.define(
    "Payout",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      booking_id: { type: DataTypes.UUID, allowNull: false },
      transporter_id: { type: DataTypes.UUID, allowNull: false },
      amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
      currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: "KES" },
      status: {
        type: DataTypes.ENUM("pending", "processing", "paid", "failed"),
        allowNull: false,
        defaultValue: "pending",
      },
      payout_reference: { type: DataTypes.STRING(120), allowNull: true, unique: true },
      paid_at: { type: DataTypes.DATE, allowNull: true },
      failure_reason: { type: DataTypes.STRING(255), allowNull: true },
    },
    {
      tableName: "payouts",
      timestamps: true,
      underscored: true,
    }
  );

  return Payout;
};
