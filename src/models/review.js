const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const Review = sequelize.define(
    "Review",
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      booking_id: { type: DataTypes.UUID, allowNull: false },
      reviewer_user_id: { type: DataTypes.UUID, allowNull: false },
      reviewee_transporter_id: { type: DataTypes.UUID, allowNull: true },
      reviewee_driver_user_id: { type: DataTypes.UUID, allowNull: true },
      rating: { type: DataTypes.INTEGER, allowNull: false },
      comment: { type: DataTypes.TEXT, allowNull: true },
    },
    {
      tableName: "reviews",
      timestamps: true,
      underscored: true,
      validate: {
        ratingRange() {
          if (this.rating < 1 || this.rating > 5) {
            throw new Error("rating must be between 1 and 5");
          }
        },
      },
    }
  );

  return Review;
};
