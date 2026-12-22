const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const TransporterMember = sequelize.define(
    "TransporterMember",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      transporter_id: { type: DataTypes.UUID, allowNull: false },
      user_id: { type: DataTypes.UUID, allowNull: false },
      member_role: {
        type: DataTypes.ENUM("owner", "manager", "dispatcher", "driver"),
        allowNull: false,
        defaultValue: "driver",
      },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: "transporter_members",
      timestamps: true,
      underscored: true,
      indexes: [{ unique: true, fields: ["transporter_id", "user_id"] }],
    }
  );

  return TransporterMember;
};
