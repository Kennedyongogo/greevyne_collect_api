/**
 * One-time setup for the LODIT Assistant chat tables and default knowledge.
 * Safe to run more than once: it only creates missing tables and missing articles.
 *
 * Usage (from d:\LODIT\lodit_api):
 *   node scripts/setup-chat.js
 */
require("dotenv").config();

const {
  sequelize,
  ChatConversation,
  ChatMessage,
  SupportTicket,
  KnowledgeArticle,
} = require("../src/models");
const { KNOWLEDGE_ARTICLES } = require("../src/services/chat/knowledgeSeed");

async function main() {
  await sequelize.authenticate();
  console.log("Connected to database.");

  // Creates only the tables that do not exist yet.
  for (const model of [ChatConversation, ChatMessage, SupportTicket, KnowledgeArticle]) {
    await model.sync();
    console.log(`Table ready: ${model.getTableName()}`);
  }

  // Upgrades tables created before guest (pre-login) support. Every statement
  // is safe to run more than once.
  const upgrades = [
    "ALTER TABLE chat_conversations ALTER COLUMN user_id DROP NOT NULL",
    "ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS guest_token_hash VARCHAR(64)",
    "ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS guest_name VARCHAR(120)",
    "ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS guest_phone VARCHAR(20)",
    "ALTER TYPE enum_chat_conversations_role_context ADD VALUE IF NOT EXISTS 'guest'",
    "CREATE INDEX IF NOT EXISTS chat_conversations_guest_token_hash_idx ON chat_conversations (guest_token_hash)",
    "ALTER TABLE support_tickets ALTER COLUMN user_id DROP NOT NULL",
  ];
  for (const statement of upgrades) {
    await sequelize.query(statement);
  }
  console.log("Guest support columns and constraints ready.");

  let created = 0;
  for (const article of KNOWLEDGE_ARTICLES) {
    const [, isNew] = await KnowledgeArticle.findOrCreate({
      where: { slug: article.slug },
      defaults: article,
    });
    if (isNew) created += 1;
  }
  console.log(`Knowledge articles: ${created} added, ${KNOWLEDGE_ARTICLES.length - created} already present.`);

  await sequelize.close();
}

main().catch(async (error) => {
  console.error("Chat setup failed:", error.message);
  await sequelize.close().catch(() => {});
  process.exit(1);
});
