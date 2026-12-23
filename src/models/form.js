const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const Form = sequelize.define(
    "Form",
    {
      id: {
        type: DataTypes.UUID,
        primaryKey: true,
        defaultValue: DataTypes.UUIDV4,
      },
      title: {
        type: DataTypes.STRING(200),
        allowNull: false,
      },
      code: {
        type: DataTypes.STRING(60),
        allowNull: true,
        unique: true,
      },
      description: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      status: {
        type: DataTypes.ENUM("draft", "published", "closed"),
        allowNull: false,
        defaultValue: "draft",
      },
      version: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1,
      },
      /** Form definition: { sections: [{ id, title, description, fields: [...] }] } — see lib/formSchema.js. */
      schema: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: { sections: [] },
      },
      created_by: {
        type: DataTypes.UUID,
        allowNull: true,
      },
      published_at: {
        type: DataTypes.DATE,
        allowNull: true,
      },
    },
    {
      tableName: "forms",
      timestamps: true,
      underscored: true,
    }
  );

  return Form;
};
