const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const TrackingEvent = sequelize.define(
    "TrackingEvent",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      booking_id: { type: DataTypes.UUID, allowNull: false },
      delivery_id: { type: DataTypes.UUID, allowNull: true },
      event_type: {
        type: DataTypes.ENUM("location", "status_change", "delay", "incident"),
        allowNull: false,
      },
      status: { type: DataTypes.STRING(40), allowNull: true },
      latitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
      longitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
      speed_kmh: { type: DataTypes.DECIMAL(8, 2), allowNull: true },
      heading: { type: DataTypes.DECIMAL(8, 2), allowNull: true },
      occurred_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      payload_json: { type: DataTypes.JSONB, allowNull: true },
    },
    {
      tableName: "tracking_events",
      timestamps: true,
      underscored: true,
    }
  );

  return TrackingEvent;
};
