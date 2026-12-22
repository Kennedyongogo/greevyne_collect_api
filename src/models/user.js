const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const User = sequelize.define(
    "User",
    {
      id: {
        type: DataTypes.UUID,
        primaryKey: true,
        defaultValue: DataTypes.UUIDV4,
      },
      email: {
        type: DataTypes.STRING(100),
        allowNull: false,
        unique: true,
        validate: { isEmail: true },
      },
      password_hash: {
        type: DataTypes.STRING(255),
        allowNull: false,
      },
      role: {
        type: DataTypes.ENUM("admin", "customer", "driver"),
        allowNull: false,
        defaultValue: "customer",
      },
      full_name: {
        type: DataTypes.STRING(120),
        allowNull: false,
      },
      phone: {
        type: DataTypes.STRING(20),
        allowNull: true,
      },
      whatsapp_phone: {
        type: DataTypes.STRING(20),
        allowNull: true,
      },
      auth_provider: {
        type: DataTypes.STRING(30),
        allowNull: false,
        defaultValue: "local",
        validate: {
          isIn: [["local", "google", "apple"]],
        },
      },
      profile_image_url: {
        type: DataTypes.STRING(255),
        allowNull: true,
      },
      national_id_number: {
        type: DataTypes.STRING(50),
        allowNull: true,
        unique: true,
      },
      kra_pin: {
        type: DataTypes.STRING(20),
        allowNull: true,
      },
      timezone: {
        type: DataTypes.STRING(50),
        allowNull: false,
        defaultValue: "Africa/Nairobi",
      },
      preferred_language: {
        type: DataTypes.STRING(10),
        allowNull: false,
        defaultValue: "en",
      },
      country_code: {
        type: DataTypes.STRING(3),
        allowNull: false,
        defaultValue: "KE",
      },
      email_verified_at: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      phone_verified_at: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      account_status: {
        type: DataTypes.ENUM("pending_verification", "active", "suspended", "closed"),
        allowNull: false,
        defaultValue: "pending_verification",
      },
      status_reason: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      status_changed_at: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      last_login: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      last_login_ip: {
        type: DataTypes.STRING(64),
        allowNull: true,
      },
      last_seen_at: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      last_latitude: {
        type: DataTypes.DECIMAL(10, 7),
        allowNull: true,
      },
      last_longitude: {
        type: DataTypes.DECIMAL(10, 7),
        allowNull: true,
      },
      last_location_at: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      // Explicit presence for drivers: set true on login / GPS sync, false on logout.
      is_online: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      deleted_at: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      /** Data protection: when the user accepted the privacy policy. */
      privacy_consent_at: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      /** Data protection: set when the user asks for account and data deletion. */
      deletion_requested_at: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      /** Password reset: sha256 hash of one-time token emailed to the user. */
      password_reset_token_hash: {
        type: DataTypes.STRING(64),
        allowNull: true,
      },
      password_reset_expires_at: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      is_active: {
        type: DataTypes.BOOLEAN,
        defaultValue: true,
      },
      is_public: {
        type: DataTypes.BOOLEAN,
        defaultValue: false,
      },
    },
    {
      tableName: "users",
      timestamps: true,
      underscored: true,
      paranoid: true,
      deletedAt: "deleted_at",
    }
  );

  return User;
};
