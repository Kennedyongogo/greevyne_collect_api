const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  /**
   * One support thread per customer or driver. The bot answers while
   * status = bot_active; once escalated, a human agent owns the thread and the
   * bot stays silent until the agent returns it.
   */
  const ChatConversation = sequelize.define(
    "ChatConversation",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      // Null for guest visitors (before login). Guests are identified by a
      // hashed browser token plus the name and phone they share in chat.
      user_id: { type: DataTypes.UUID, allowNull: true },
      guest_token_hash: { type: DataTypes.STRING(64), allowNull: true },
      guest_name: { type: DataTypes.STRING(120), allowNull: true },
      guest_phone: { type: DataTypes.STRING(20), allowNull: true },
      role_context: {
        type: DataTypes.ENUM("customer", "driver", "guest"),
        allowNull: false,
        defaultValue: "customer",
      },
      channel: {
        type: DataTypes.ENUM("web", "whatsapp"),
        allowNull: false,
        defaultValue: "web",
      },
      status: {
        type: DataTypes.ENUM("bot_active", "waiting_for_human", "human_active", "resolved"),
        allowNull: false,
        defaultValue: "bot_active",
      },
      assigned_admin_id: { type: DataTypes.UUID, allowNull: true },
      subject: { type: DataTypes.STRING(160), allowNull: true },
      last_message_at: { type: DataTypes.DATE, allowNull: true },
      // Short-lived bot memory, e.g. { misses: 1, last_intent: "tracking" }
      context: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
    },
    {
      tableName: "chat_conversations",
      timestamps: true,
      underscored: true,
    }
  );

  return ChatConversation;
};
