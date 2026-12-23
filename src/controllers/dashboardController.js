const { Op, fn, col } = require("sequelize");
const { Form, Submission, User, FormAssignment } = require("../models");
const { buildDashboard } = require("../services/dashboardStats");

const PERIODS = [7, 30, 90, 365];
const RECENT_LIMIT = 8;

/**
 * GET /api/dashboard?days=30&tz=-180
 *   days → 7 | 30 | 90 | 365 (default 30)
 *   tz   → viewer's Date#getTimezoneOffset() so days and hours match their clock
 */
exports.getDashboard = async (req, res, next) => {
  try {
    const requested = Number(req.query.days);
    const days = PERIODS.includes(requested) ? requested : 30;
    const tzRaw = Number(req.query.tz);
    const tzOffset = Number.isFinite(tzRaw) && Math.abs(tzRaw) <= 14 * 60 ? tzRaw : 0;

    // Two full periods (plus a day of timezone slack) so the trend can compare against the previous one.
    const since = new Date(Date.now() - (days * 2 + 1) * 24 * 60 * 60 * 1000);

    const [forms, users, assignments, countRows, submissions, recentRows] = await Promise.all([
      Form.findAll({ attributes: ["id", "title", "code", "status", "created_at"], raw: true }),
      User.findAll({ attributes: ["id", "name", "role", "created_at"], raw: true }),
      FormAssignment.findAll({ attributes: ["form_id", "user_id"], raw: true }),
      Submission.findAll({
        attributes: ["form_id", [fn("COUNT", col("id")), "count"]],
        group: ["form_id"],
        raw: true,
      }),
      Submission.findAll({
        attributes: ["form_id", "submitted_by", "created_at", "started_at", "completed_at"],
        where: { created_at: { [Op.gte]: since } },
        raw: true,
      }),
      Submission.findAll({
        attributes: ["id", "form_id", "created_at"],
        include: [
          { model: Form, as: "form", attributes: ["id", "title"] },
          { model: User, as: "submitter", attributes: ["id", "name"] },
        ],
        order: [["created_at", "DESC"]],
        limit: RECENT_LIMIT,
      }),
    ]);

    const allTimeByForm = Object.fromEntries(countRows.map((r) => [r.form_id, Number(r.count)]));
    const withCreated = (rows) => rows.map((r) => ({ ...r, created_at: r.created_at ?? r.createdAt }));
    const data = buildDashboard({
      forms: withCreated(forms),
      users: withCreated(users),
      assignments,
      allTimeByForm,
      submissions: withCreated(submissions),
      days,
      tzOffset,
    });

    data.recent = recentRows.map((r) => ({
      id: r.id,
      form_id: r.form_id,
      form_title: r.form?.title || "Deleted form",
      enumerator: r.submitter?.name || "Unknown",
      created_at: r.get("created_at") ?? r.get("createdAt") ?? null,
    }));

    return res.json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};
