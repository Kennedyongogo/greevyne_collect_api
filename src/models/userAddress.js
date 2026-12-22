const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const UserAddress = sequelize.define(
    "UserAddress",
    {
      id: {
        type: DataTypes.UUID,
        primaryKey: true,
        defaultValue: DataTypes.UUIDV4,
      },
      user_id: {
        type: DataTypes.UUID,
        allowNull: false,
      },
      label: {
        type: DataTypes.STRING(80),
        allowNull: false,
      },
      contact_name: {
        type: DataTypes.STRING(120),
        allowNull: true,
      },
      contact_phone: {
        type: DataTypes.STRING(20),
        allowNull: true,
      },
      line1: {
        type: DataTypes.STRING(180),
        allowNull: false,
      },
      line2: {
        type: DataTypes.STRING(180),
        allowNull: true,
      },
      town: {
        type: DataTypes.STRING(100),
        allowNull: false,
      },
      county: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      country: {
        type: DataTypes.STRING(2),
        allowNull: false,
        defaultValue: "KE",
      },
      latitude: {
        type: DataTypes.DECIMAL(10, 7),
        allowNull: true,
      },
      longitude: {
        type: DataTypes.DECIMAL(10, 7),
        allowNull: true,
      },
      is_default_pickup: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      is_default_delivery: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
    },
    {
      tableName: "user_addresses",
      timestamps: true,
      underscored: true,
    }
  );

  return UserAddress;
};
