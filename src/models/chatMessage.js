const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  /** Every message in a support thread: customer/driver, bot, human agent or system events. */
  const ChatMessage = sequelize.define(
    "ChatMessage",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      conversation_id: { type: DataTypes.UUID, allowNull: false },
      sender_type: {
        type: DataTypes.ENUM("user", "bot", "agent", "system"),
        allowNull: false,
      },
      sender_id: { type: DataTypes.UUID, allowNull: true },
      content: { type: DataTypes.TEXT, allowNull: false },
      // Quick replies, intent, linked booking, etc.
      metadata: { type: DataTypes.JSONB, allowNull: true },
    },
    {
      tableName: "chat_messages",
      timestamps: true,
      underscored: true,
    }
  );

  return ChatMessage;
};
