const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  /** Escalated support case created when the bot hands a conversation to a human. */
  const SupportTicket = sequelize.define(
    "SupportTicket",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      ticket_number: { type: DataTypes.STRING(40), allowNull: false, unique: true },
      conversation_id: { type: DataTypes.UUID, allowNull: false },
      user_id: { type: DataTypes.UUID, allowNull: true },
      booking_id: { type: DataTypes.UUID, allowNull: true },
      category: {
        type: DataTypes.ENUM("general", "delivery_delay", "damage", "loss", "payment", "driver", "safety", "other"),
        allowNull: false,
        defaultValue: "general",
      },
      priority: {
        type: DataTypes.ENUM("low", "normal", "high", "urgent"),
        allowNull: false,
        defaultValue: "normal",
      },
      status: {
        type: DataTypes.ENUM("open", "assigned", "resolved"),
        allowNull: false,
        defaultValue: "open",
      },
      summary: { type: DataTypes.TEXT, allowNull: true },
      resolution_notes: { type: DataTypes.TEXT, allowNull: true },
      resolved_by: { type: DataTypes.UUID, allowNull: true },
      resolved_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: "support_tickets",
      timestamps: true,
      underscored: true,
    }
  );

  return SupportTicket;
};
