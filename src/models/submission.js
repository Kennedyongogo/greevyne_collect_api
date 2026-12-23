const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const Submission = sequelize.define(
    "Submission",
    {
      id: {
        type: DataTypes.UUID,
        primaryKey: true,
        defaultValue: DataTypes.UUIDV4,
      },
      form_id: {
        type: DataTypes.UUID,
        allowNull: false,
      },
      /** Form version the answers were collected against. */
      form_version: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      /** Client-generated id so offline devices can retry uploads without creating duplicates. */
      client_uuid: {
        type: DataTypes.STRING(64),
        allowNull: true,
        unique: true,
      },
      submitted_by: {
        type: DataTypes.UUID,
        allowNull: true,
      },
      /** Answers keyed by field key; tables are arrays of row objects. */
      data: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
      started_at: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      completed_at: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      device_info: {
        type: DataTypes.STRING(255),
        allowNull: true,
      },
    },
    {
      tableName: "submissions",
      timestamps: true,
      underscored: true,
      indexes: [{ fields: ["form_id"] }, { fields: ["submitted_by"] }],
    }
  );

  return Submission;
};
