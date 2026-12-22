const { Op } = require("sequelize");
const { Notification, JobOffer } = require("../models");

const LIST_ATTRIBUTES = [
  "id",
  "type",
  "title",
  "body",
  "read_at",
  "created_at",
  "metadata_json",
];

/** Fast badge counts for the header bell — no full row payloads. */
exports.getNotificationBadge = async (req, res, next) => {
  try {
    const now = new Date();
    const [unreadCount, openOffers] = await Promise.all([
      Notification.count({
        where: {
          user_id: req.userId,
          read_at: null,
          type: { [Op.ne]: "job_offer" },
        },
      }),
      JobOffer.count({
        where: {
          driver_user_id: req.userId,
          status: "pending",
          expires_at: { [Op.gt]: now },
        },
      }),
    ]);

    return res.json({
      success: true,
      data: {
        unread_count: unreadCount,
        open_offers: openOffers,
        badge_count: unreadCount + openOffers,
      },
    });
  } catch (error) {
    return next(error);
  }
};

exports.listMyNotifications = async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 40, 1), 100);
    const rows = await Notification.findAll({
      where: { user_id: req.userId },
      attributes: LIST_ATTRIBUTES,
      order: [["created_at", "DESC"]],
      limit,
    });
    return res.json({ success: true, data: rows });
  } catch (error) {
    return next(error);
  }
};

exports.markAsRead = async (req, res, next) => {
  try {
    const row = await Notification.findOne({
      where: { id: req.params.id, user_id: req.userId },
      attributes: ["id", "read_at"],
    });
    if (!row) return res.status(404).json({ success: false, message: "Notification not found" });
    if (!row.read_at) await row.update({ read_at: new Date() });
    return res.json({ success: true, data: row });
  } catch (error) {
    return next(error);
  }
};

exports.markAllRead = async (req, res, next) => {
  try {
    await Notification.update(
      { read_at: new Date() },
      {
        where: {
          user_id: req.userId,
          read_at: null,
          type: { [Op.ne]: "job_offer" },
        },
      }
    );
    return res.json({ success: true });
  } catch (error) {
    return next(error);
  }
};
