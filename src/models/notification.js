const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const Notification = sequelize.define(
    "Notification",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      user_id: { type: DataTypes.UUID, allowNull: false },
      channel: {
        type: DataTypes.ENUM("in_app", "sms", "email", "push"),
        allowNull: false,
        defaultValue: "in_app",
      },
      type: { type: DataTypes.STRING(60), allowNull: false },
      title: { type: DataTypes.STRING(120), allowNull: true },
      body: { type: DataTypes.TEXT, allowNull: false },
      metadata_json: { type: DataTypes.JSONB, allowNull: true },
      sent_at: { type: DataTypes.DATE, allowNull: true },
      read_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: "notifications",
      timestamps: true,
      underscored: true,
    }
  );

  return Notification;
};
