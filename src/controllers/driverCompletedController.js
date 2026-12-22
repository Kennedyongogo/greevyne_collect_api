const {
  Delivery,
  Booking,
  Quote,
  TransportRequest,
  Review,
  DriverProfile,
} = require("../models");

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;

function pickReview(reviews, driverId) {
  const list = Array.isArray(reviews) ? reviews : [];
  return (
    list.find((r) => r.reviewee_driver_user_id === driverId) ||
    list[0] ||
    null
  );
}

function mapCompletedJob(delivery, driverId) {
  const plain = typeof delivery.toJSON === "function" ? delivery.toJSON() : delivery;
  const booking = plain.booking || {};
  const tr = booking.quote?.transport_request || {};
  const review = pickReview(booking.reviews, driverId);

  return {
    id: plain.id,
    booking_id: plain.booking_id || booking.id || null,
    booking_number: booking.booking_number || "—",
    status: plain.status,
    amount: round2(num(booking.total_amount)),
    currency: booking.currency || "KES",
    pickup: tr.pickup_address_text || "Pickup",
    dropoff: tr.delivery_address_text || "Drop-off",
    delivered_at: plain.delivered_at || plain.updated_at || plain.created_at,
    created_at: plain.created_at,
    rating: review?.rating != null ? Number(review.rating) : null,
    rating_comment: review?.comment || null,
    review_id: review?.id || null,
    rated_at: review?.created_at || null,
  };
}

/**
 * GET /api/drivers/me/completed-jobs
 * Completed deliveries for the logged-in driver, with customer ratings attached.
 */
exports.getMyCompletedJobs = async (req, res, next) => {
  try {
    const driverId = req.userId || req.user?.id;
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const bookingId = req.query.booking_id || null;

    const where = {
      driver_user_id: driverId,
      status: "delivered",
    };
    if (bookingId) where.booking_id = bookingId;

    const [profile, reviewAgg, total, deliveries] = await Promise.all([
      DriverProfile.findOne({
        where: { user_id: driverId },
        attributes: ["rating_avg", "rating_count"],
      }),
      Review.findAll({
        where: { reviewee_driver_user_id: driverId },
        attributes: ["id", "rating"],
      }),
      Delivery.count({ where }),
      Delivery.findAll({
        where,
        attributes: [
          "id",
          "booking_id",
          "status",
          "delivered_at",
          "updated_at",
          "created_at",
        ],
        include: [
          {
            model: Booking,
            as: "booking",
            attributes: ["id", "booking_number", "total_amount", "currency", "status"],
            include: [
              {
                model: Quote,
                as: "quote",
                attributes: ["id"],
                required: false,
                include: [
                  {
                    model: TransportRequest,
                    as: "transport_request",
                    attributes: ["pickup_address_text", "delivery_address_text"],
                    required: false,
                  },
                ],
              },
              {
                model: Review,
                as: "reviews",
                attributes: [
                  "id",
                  "rating",
                  "comment",
                  "created_at",
                  "reviewee_driver_user_id",
                ],
                required: false,
              },
            ],
          },
        ],
        order: [
          ["delivered_at", "DESC"],
          ["created_at", "DESC"],
        ],
        limit,
        offset,
      }),
    ]);

    const jobs = deliveries.map((d) => mapCompletedJob(d, driverId));
    const liveAvg = reviewAgg.length
      ? round2(reviewAgg.reduce((s, r) => s + num(r.rating), 0) / reviewAgg.length)
      : 0;
    const ratingAvg =
      profile?.rating_avg != null ? Number(profile.rating_avg) : liveAvg;
    const ratingCount =
      profile?.rating_count != null ? Number(profile.rating_count) : reviewAgg.length;

    res.json({
      success: true,
      data: {
        summary: {
          completed_count: total,
          rating_avg: ratingAvg,
          rating_count: ratingCount,
          rated_jobs: jobs.filter((j) => j.rating != null).length,
        },
        jobs,
        pagination: {
          limit,
          offset,
          total,
          has_more: offset + jobs.length < total,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};
