const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  /**
   * Company knowledge the assistant answers from (policies, how-tos, FAQs).
   * Editable by admins; `keywords` is a comma-separated list used for matching.
   */
  const KnowledgeArticle = sequelize.define(
    "KnowledgeArticle",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      slug: { type: DataTypes.STRING(80), allowNull: false, unique: true },
      audience: {
        type: DataTypes.ENUM("customer", "driver", "both"),
        allowNull: false,
        defaultValue: "both",
      },
      title: { type: DataTypes.STRING(160), allowNull: false },
      keywords: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
      content: { type: DataTypes.TEXT, allowNull: false },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: "knowledge_articles",
      timestamps: true,
      underscored: true,
    }
  );

  return KnowledgeArticle;
};
