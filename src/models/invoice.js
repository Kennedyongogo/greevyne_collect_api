const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const Invoice = sequelize.define(
    "Invoice",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      booking_id: { type: DataTypes.UUID, allowNull: false },
      customer_id: { type: DataTypes.UUID, allowNull: false },
      invoice_number: { type: DataTypes.STRING(40), allowNull: false, unique: true },
      /** Amounts are VAT-inclusive totals split into net + VAT. */
      subtotal: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
      vat_rate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 16 },
      vat_amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
      total: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
      currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: "KES" },
      status: {
        type: DataTypes.ENUM("issued", "paid", "void"),
        allowNull: false,
        defaultValue: "issued",
      },
      /** KRA eTIMS submission state. "simulated" until live credentials are configured. */
      etims_status: {
        type: DataTypes.ENUM("not_submitted", "simulated", "submitted", "failed"),
        allowNull: false,
        defaultValue: "not_submitted",
      },
      etims_reference: { type: DataTypes.STRING(120), allowNull: true },
      etims_qr_payload: { type: DataTypes.TEXT, allowNull: true },
      issued_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      payload_json: { type: DataTypes.JSONB, allowNull: true },
    },
    {
      tableName: "invoices",
      timestamps: true,
      underscored: true,
    }
  );

  return Invoice;
};
