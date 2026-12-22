const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const DeliveryProof = sequelize.define(
    "DeliveryProof",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      delivery_id: { type: DataTypes.UUID, allowNull: false },
      proof_type: {
        type: DataTypes.ENUM("photo", "signature", "otp"),
        allowNull: false,
      },
      proof_url: { type: DataTypes.STRING(255), allowNull: true },
      recipient_name: { type: DataTypes.STRING(120), allowNull: true },
      recipient_phone: { type: DataTypes.STRING(20), allowNull: true },
      otp_code: { type: DataTypes.STRING(20), allowNull: true },
      verified_at: { type: DataTypes.DATE, allowNull: true },
      notes: { type: DataTypes.STRING(255), allowNull: true },
    },
    {
      tableName: "delivery_proofs",
      timestamps: true,
      underscored: true,
    }
  );

  return DeliveryProof;
};
