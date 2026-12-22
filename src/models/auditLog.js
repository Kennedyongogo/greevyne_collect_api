const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const AuditLog = sequelize.define(
    "AuditLog",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      actor_user_id: { type: DataTypes.UUID, allowNull: true },
      action: { type: DataTypes.STRING(100), allowNull: false },
      entity_type: { type: DataTypes.STRING(80), allowNull: false },
      entity_id: { type: DataTypes.UUID, allowNull: true },
      booking_id: { type: DataTypes.UUID, allowNull: true },
      request_id: { type: DataTypes.UUID, allowNull: true },
      before_json: { type: DataTypes.JSONB, allowNull: true },
      after_json: { type: DataTypes.JSONB, allowNull: true },
      ip_address: { type: DataTypes.STRING(64), allowNull: true },
      user_agent: { type: DataTypes.TEXT, allowNull: true },
    },
    {
      tableName: "audit_logs",
      timestamps: true,
      underscored: true,
      updatedAt: false,
    }
  );

  return AuditLog;
};
