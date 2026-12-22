const { Review, Booking, Delivery, DriverProfile } = require("../models");
const { nextRatingAverage } = require("../services/policy");
const { notifyUser } = require("../services/notificationService");

// POST /api/reviews  (customer, after the booking is completed)
exports.createReview = async (req, res, next) => {
  try {
    const { booking_id, rating, comment = null } = req.body;
    const stars = Number(rating);
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
      return res.status(400).json({ success: false, message: "Rating must be a whole number from 1 to 5" });
    }

    const booking = await Booking.findByPk(booking_id);
    if (!booking) return res.status(404).json({ success: false, message: "Booking not found" });
    if (booking.customer_id !== req.userId) {
      return res.status(403).json({ success: false, message: "Access denied" });
    }
    if (booking.status !== "completed") {
      return res.status(409).json({ success: false, message: "You can rate a delivery once it is completed" });
    }

    const existing = await Review.findOne({
      where: { booking_id: booking.id, reviewer_user_id: req.userId },
    });
    if (existing) {
      return res.status(409).json({ success: false, message: "You have already rated this delivery" });
    }

    const delivery = await Delivery.findOne({
      where: { booking_id: booking.id, status: "delivered" },
      order: [["created_at", "DESC"]],
    });
    const driverId = delivery?.driver_user_id || null;

    const review = await Review.create({
      booking_id: booking.id,
      reviewer_user_id: req.userId,
      reviewee_transporter_id: booking.transporter_id,
      reviewee_driver_user_id: driverId,
      rating: stars,
      comment: comment ? String(comment).trim().slice(0, 1000) : null,
    });

    if (driverId) {
      const profile = await DriverProfile.findOne({ where: { user_id: driverId } });
      if (profile) {
        const next = nextRatingAverage(profile.rating_avg, profile.rating_count, stars);
        await profile.update(next);
      }
      await notifyUser(driverId, {
        type: "rating_received",
        title: "New rating",
        body: `A customer rated your delivery ${stars} out of 5.`,
        metadata: {
          booking_id: booking.id,
          review_id: review.id,
          delivery_id: delivery?.id || null,
        },
      });
    }

    res.status(201).json({ success: true, data: review });
  } catch (error) {
    next(error);
  }
};
