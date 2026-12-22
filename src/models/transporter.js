const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const Transporter = sequelize.define(
    "Transporter",
    {
      id: {
        type: DataTypes.UUID,
        primaryKey: true,
        defaultValue: DataTypes.UUIDV4,
      },
      type: {
        type: DataTypes.ENUM("individual", "company"),
        allowNull: false,
      },
      legal_name: {
        type: DataTypes.STRING(160),
        allowNull: false,
      },
      display_name: {
        type: DataTypes.STRING(160),
        allowNull: true,
      },
      registration_number: {
        type: DataTypes.STRING(60),
        allowNull: true,
      },
      tax_pin: {
        type: DataTypes.STRING(20),
        allowNull: true,
      },
      owner_user_id: {
        type: DataTypes.UUID,
        allowNull: true,
      },
      support_phone: {
        type: DataTypes.STRING(20),
        allowNull: true,
      },
      support_email: {
        type: DataTypes.STRING(120),
        allowNull: true,
        validate: { isEmail: true },
      },
      verification_status: {
        type: DataTypes.ENUM("pending", "verified", "rejected"),
        allowNull: false,
        defaultValue: "pending",
      },
      rating_avg: {
        type: DataTypes.DECIMAL(3, 2),
        allowNull: false,
        defaultValue: 0,
      },
      rating_count: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      is_active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
    },
    {
      tableName: "transporters",
      timestamps: true,
      underscored: true,
    }
  );

  return Transporter;
};
