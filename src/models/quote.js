const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const Quote = sequelize.define(
    "Quote",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      transport_request_id: { type: DataTypes.UUID, allowNull: false },
      transporter_id: { type: DataTypes.UUID, allowNull: false },
      vehicle_id: { type: DataTypes.UUID, allowNull: false },
      route_id: { type: DataTypes.UUID, allowNull: true },
      fuel_price_id: { type: DataTypes.UUID, allowNull: true },
      quote_number: { type: DataTypes.STRING(40), allowNull: false, unique: true },
      currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: "KES" },
      base_amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
      booking_fee: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      commission_amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      tax_amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      total_amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
      pricing_breakdown_json: { type: DataTypes.JSONB, allowNull: true },
      status: {
        type: DataTypes.ENUM("open", "accepted", "expired", "withdrawn"),
        allowNull: false,
        defaultValue: "open",
      },
      expires_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: "quotes",
      timestamps: true,
      underscored: true,
    }
  );

  return Quote;
};
