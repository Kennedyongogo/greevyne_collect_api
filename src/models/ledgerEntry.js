const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const LedgerEntry = sequelize.define(
    "LedgerEntry",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      booking_id: { type: DataTypes.UUID, allowNull: true },
      user_id: { type: DataTypes.UUID, allowNull: true },
      transporter_id: { type: DataTypes.UUID, allowNull: true },
      entry_type: {
        type: DataTypes.ENUM("debit", "credit"),
        allowNull: false,
      },
      account_code: { type: DataTypes.STRING(50), allowNull: false },
      amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
      currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: "KES" },
      reference_type: { type: DataTypes.STRING(50), allowNull: true },
      reference_id: { type: DataTypes.UUID, allowNull: true },
      narration: { type: DataTypes.STRING(255), allowNull: true },
      posted_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    },
    {
      tableName: "ledger_entries",
      timestamps: true,
      underscored: true,
    }
  );

  return LedgerEntry;
};
