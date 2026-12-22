const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const Route = sequelize.define(
    "Route",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      transport_request_id: { type: DataTypes.UUID, allowNull: false },
      provider: { type: DataTypes.STRING(30), allowNull: false, defaultValue: "osrm" },
      distance_km: { type: DataTypes.DECIMAL(10, 3), allowNull: false },
      duration_minutes: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      route_polyline: { type: DataTypes.TEXT, allowNull: true },
      route_geometry_json: { type: DataTypes.JSONB, allowNull: true },
      traffic_factor: { type: DataTypes.DECIMAL(6, 3), allowNull: true },
    },
    {
      tableName: "routes",
      timestamps: true,
      underscored: true,
    }
  );

  return Route;
};
