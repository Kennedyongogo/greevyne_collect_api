const { DataTypes } = require("sequelize");

/** Links an enumerator to a form they may download and submit in the mobile app. */
module.exports = (sequelize) => {
  const FormAssignment = sequelize.define(
    "FormAssignment",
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
      user_id: {
        type: DataTypes.UUID,
        allowNull: false,
      },
      assigned_by: {
        type: DataTypes.UUID,
        allowNull: true,
      },
    },
    {
      tableName: "form_assignments",
      timestamps: true,
      underscored: true,
      indexes: [{ unique: true, fields: ["form_id", "user_id"] }, { fields: ["user_id"] }],
    }
  );

  return FormAssignment;
};
