const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  /**
   * Customer problem reports. Customers submit a description only (kind defaults
   * to "other"). Damage/loss kinds remain for admin insurance payouts.
   */
  const Dispute = sequelize.define(
    "Dispute",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      booking_id: { type: DataTypes.UUID, allowNull: false },
      delivery_id: { type: DataTypes.UUID, allowNull: true },
      customer_id: { type: DataTypes.UUID, allowNull: false },
      kind: {
        type: DataTypes.ENUM("damage", "loss", "late", "delivery_issue", "other"),
        allowNull: false,
        defaultValue: "other",
      },
      description: { type: DataTypes.TEXT, allowNull: false },
      claimed_amount: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
      status: {
        type: DataTypes.ENUM("open", "under_review", "approved", "rejected", "resolved"),
        allowNull: false,
        defaultValue: "open",
      },
      approved_amount: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
      resolution_notes: { type: DataTypes.TEXT, allowNull: true },
      resolved_by: { type: DataTypes.UUID, allowNull: true },
      resolved_at: { type: DataTypes.DATE, allowNull: true },
      evidence_urls: { type: DataTypes.JSONB, allowNull: true },
    },
    {
      tableName: "disputes",
      timestamps: true,
      underscored: true,
    }
  );

  return Dispute;
};
