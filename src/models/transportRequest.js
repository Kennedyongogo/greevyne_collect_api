const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const TransportRequest = sequelize.define(
    "TransportRequest",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      customer_id: { type: DataTypes.UUID, allowNull: false },
      request_number: { type: DataTypes.STRING(30), allowNull: false, unique: true },
      pickup_address_text: { type: DataTypes.STRING(255), allowNull: false },
      pickup_latitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
      pickup_longitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
      delivery_address_text: { type: DataTypes.STRING(255), allowNull: false },
      delivery_latitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
      delivery_longitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
      /** Kenyan addresses are often landmarks rather than street numbers. */
      pickup_landmark: { type: DataTypes.STRING(160), allowNull: true },
      delivery_landmark: { type: DataTypes.STRING(160), allowNull: true },
      preferred_pickup_at: { type: DataTypes.DATE, allowNull: true },
      notes: { type: DataTypes.TEXT, allowNull: true },
      requested_service: {
        type: DataTypes.ENUM("household", "parcel", "business_freight", "construction", "agri"),
        allowNull: false,
        defaultValue: "business_freight",
      },
      status: {
        type: DataTypes.ENUM("draft", "open", "quoted", "booked", "cancelled", "completed"),
        allowNull: false,
        defaultValue: "draft",
      },
    },
    {
      tableName: "transport_requests",
      timestamps: true,
      underscored: true,
    }
  );

  return TransportRequest;
};
