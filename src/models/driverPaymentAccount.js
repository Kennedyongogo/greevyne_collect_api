const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const DriverPaymentAccount = sequelize.define(
    "DriverPaymentAccount",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      driver_user_id: { type: DataTypes.UUID, allowNull: false, unique: true },
      provider: {
        type: DataTypes.STRING(40),
        allowNull: false,
        defaultValue: "paystack",
      },
      account_type: {
        type: DataTypes.ENUM("individual", "business"),
        allowNull: false,
        defaultValue: "individual",
      },
      /** Paystack business_name — legal name or registered business name. */
      business_name: { type: DataTypes.STRING(160), allowNull: false },
      /** Name registered with the bank. */
      account_name: { type: DataTypes.STRING(160), allowNull: false },
      bank_name: { type: DataTypes.STRING(120), allowNull: false },
      /** Paystack Kenya bank code (settlement_bank). */
      bank_code: { type: DataTypes.STRING(20), allowNull: false },
      account_number: { type: DataTypes.STRING(40), allowNull: false },
      account_email: { type: DataTypes.STRING(160), allowNull: true },
      account_phone: { type: DataTypes.STRING(30), allowNull: true },
      subaccount_code: { type: DataTypes.STRING(80), allowNull: true },
      recipient_code: { type: DataTypes.STRING(80), allowNull: true },
      verification_status: {
        type: DataTypes.ENUM("pending", "verified", "failed"),
        allowNull: false,
        defaultValue: "pending",
      },
      verification_message: { type: DataTypes.STRING(255), allowNull: true },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      metadata_json: { type: DataTypes.JSONB, allowNull: true },
    },
    {
      tableName: "driver_payment_accounts",
      timestamps: true,
      underscored: true,
    }
  );

  return DriverPaymentAccount;
};
