const { Op } = require("sequelize");
const {
  Booking,
  Quote,
  TransportRequest,
  Payment,
  Payout,
  Delivery,
  DeliveryProof,
  TrackingEvent,
  Dispute,
  Invoice,
  Review,
  User,
  Vehicle,
} = require("../models");
const { notifyUser } = require("../services/notificationService");
const { sendDeletionCompletedEmails } = require("../services/mailService");

const NO_MATCH = "00000000-0000-0000-0000-000000000000";
const OPEN_DISPUTE = ["open", "under_review"];

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function publicUser(user) {
  if (!user) return null;
  const json = user.toJSON ? user.toJSON() : { ...user };
  delete json.password_hash;
  return json;
}

function latestDelivery(bookingsOrBooking) {
  const list = Array.isArray(bookingsOrBooking)
    ? bookingsOrBooking
    : bookingsOrBooking?.deliveries || [];
  if (!list.length) return null;
  return [...list].sort(
    (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)
  )[0];
}

function summarizeBooking(row) {
  const booking = row.toJSON ? row.toJSON() : row;
  const delivery = latestDelivery(booking.deliveries || []);
  const disputes = booking.disputes || [];
  const openDispute =
    disputes.find((d) => OPEN_DISPUTE.includes(d.status)) || null;
  const payments = booking.payments || [];
  const paid = payments.some((p) => p.status === "paid");
  const payout = (booking.payouts || [])[0] || null;
  const tr = booking.quote?.transport_request || null;

  return {
    id: booking.id,
    booking_number: booking.booking_number,
    status: booking.status,
    total_amount: booking.total_amount,
    currency: booking.currency || "KES",
    created_at: booking.created_at,
    pickup_at: booking.pickup_at,
    delivered_at: booking.delivered_at || delivery?.delivered_at || null,
    pickup_address: tr?.pickup_address_text || null,
    delivery_address: tr?.delivery_address_text || null,
    customer: booking.customer
      ? {
          id: booking.customer.id,
          full_name: booking.customer.full_name,
          phone: booking.customer.phone,
          email: booking.customer.email,
          profile_image_url: booking.customer.profile_image_url || null,
        }
      : null,
    driver: delivery?.driver
      ? {
          id: delivery.driver.id,
          full_name: delivery.driver.full_name,
          phone: delivery.driver.phone,
          profile_image_url: delivery.driver.profile_image_url || null,
        }
      : null,
    delivery_status: delivery?.status || null,
    delivery_id: delivery?.id || null,
    payment_paid: paid,
    payout_status: payout?.status || null,
    open_dispute: openDispute
      ? {
          id: openDispute.id,
          status: openDispute.status,
          description: openDispute.description,
          created_at: openDispute.created_at,
        }
      : null,
    dispute_count: disputes.length,
    has_attention: Boolean(openDispute),
  };
}

async function bookingIdsWithOpenDisputes() {
  const rows = await Dispute.findAll({
    where: { status: { [Op.in]: OPEN_DISPUTE } },
    attributes: ["booking_id"],
    raw: true,
  });
  const ids = [...new Set(rows.map((r) => r.booking_id).filter(Boolean))];
  return ids.length ? ids : [NO_MATCH];
}

const listInclude = [
  {
    model: User,
    as: "customer",
    attributes: ["id", "full_name", "phone", "email", "profile_image_url"],
  },
  {
    model: Quote,
    as: "quote",
    attributes: ["id", "total_amount", "commission_amount", "currency"],
    include: [
      {
        model: TransportRequest,
        as: "transport_request",
        attributes: [
          "pickup_address_text",
          "delivery_address_text",
          "pickup_landmark",
          "delivery_landmark",
        ],
      },
    ],
  },
  {
    model: Payment,
    as: "payments",
    attributes: ["id", "status", "amount", "paid_at"],
  },
  {
    model: Payout,
    as: "payouts",
    attributes: ["id", "status", "amount", "paid_at"],
  },
  {
    model: Delivery,
    as: "deliveries",
    include: [
      {
        model: User,
        as: "driver",
        attributes: ["id", "full_name", "phone", "profile_image_url"],
      },
    ],
  },
  {
    model: Dispute,
    as: "disputes",
    attributes: ["id", "status", "description", "created_at", "kind"],
  },
];

// GET /api/admin/ops/deliveries
exports.listOpsDeliveries = async (req, res, next) => {
  try {
    const filter = String(req.query.filter || "all").trim();
    const status = req.query.status ? String(req.query.status).trim() : "";
    const q = String(req.query.q || "").trim();
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 30));
    const offset = (page - 1) * limit;

    const where = {};

    if (filter === "attention") {
      where.id = await bookingIdsWithOpenDisputes();
    } else if (filter === "active") {
      where.status = { [Op.in]: ["pending_payment", "confirmed", "in_transit"] };
    } else if (filter === "completed") {
      where.status = "completed";
    }

    if (status) {
      where.status = status;
    }

    const customerWhere = q
      ? {
          [Op.or]: [
            { full_name: { [Op.iLike]: `%${q}%` } },
            { phone: { [Op.iLike]: `%${q}%` } },
            { email: { [Op.iLike]: `%${q}%` } },
          ],
        }
      : undefined;

    let rows;
    let count;

    if (q) {
      const byNumber = await Booking.findAndCountAll({
        where: {
          ...where,
          booking_number: { [Op.iLike]: `%${q}%` },
        },
        include: listInclude,
        order: [["created_at", "DESC"]],
        limit,
        offset,
        distinct: true,
      });

      if (byNumber.count > 0) {
        rows = byNumber.rows;
        count = byNumber.count;
      } else {
        const byCustomer = await Booking.findAndCountAll({
          where,
          include: listInclude.map((inc) =>
            inc.as === "customer"
              ? { ...inc, where: customerWhere, required: true }
              : inc
          ),
          order: [["created_at", "DESC"]],
          limit,
          offset,
          distinct: true,
        });
        rows = byCustomer.rows;
        count = byCustomer.count;
      }
    } else {
      const result = await Booking.findAndCountAll({
        where,
        include: listInclude,
        order: [["created_at", "DESC"]],
        limit,
        offset,
        distinct: true,
      });
      rows = result.rows;
      count = result.count;
    }

    const [attentionCount, activeCount, deletionCount] = await Promise.all([
      Dispute.count({ where: { status: { [Op.in]: OPEN_DISPUTE } } }),
      Booking.count({
        where: { status: { [Op.in]: ["pending_payment", "confirmed", "in_transit"] } },
      }),
      User.count({ where: { deletion_requested_at: { [Op.ne]: null } } }),
    ]);

    res.json({
      success: true,
      data: {
        items: rows.map(summarizeBooking),
        page,
        limit,
        total: count,
        counts: {
          attention: attentionCount,
          active: activeCount,
          open_disputes: attentionCount,
          deletion_requests: deletionCount,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/admin/ops/deliveries/:bookingId
exports.getOpsDelivery = async (req, res, next) => {
  try {
    const booking = await Booking.findByPk(req.params.bookingId, {
      include: [
        {
          model: User,
          as: "customer",
          attributes: {
            exclude: ["password_hash"],
          },
        },
        {
          model: Quote,
          as: "quote",
          include: [
            {
              model: TransportRequest,
              as: "transport_request",
            },
          ],
        },
        {
          model: Payment,
          as: "payments",
          attributes: { exclude: ["provider_reference"] },
        },
        { model: Payout, as: "payouts" },
        {
          model: Delivery,
          as: "deliveries",
          include: [
            {
              model: User,
              as: "driver",
              attributes: { exclude: ["password_hash"] },
            },
            {
              model: Vehicle,
              as: "vehicle",
              attributes: [
                "id",
                "registration_number",
                "make",
                "model",
                "color",
                "image_url",
              ],
            },
            {
              model: DeliveryProof,
              as: "proofs",
            },
          ],
        },
        { model: Dispute, as: "disputes" },
        { model: Invoice, as: "invoices" },
        {
          model: Review,
          as: "reviews",
          attributes: ["id", "rating", "comment", "created_at", "reviewer_user_id"],
        },
        {
          model: TrackingEvent,
          as: "tracking_events",
          separate: true,
          limit: 80,
          order: [["occurred_at", "DESC"]],
        },
        {
          model: Vehicle,
          as: "vehicle",
          attributes: [
            "id",
            "registration_number",
            "make",
            "model",
            "color",
            "image_url",
          ],
        },
      ],
    });

    if (!booking) throw httpError(404, "Booking not found");

    const json = booking.toJSON();
    const delivery = latestDelivery(json.deliveries || []);
    const proofs = (delivery?.proofs || []).filter(
      (p) => p.proof_type === "photo" && p.proof_url
    );
    const disputeEvidence = [];
    for (const d of json.disputes || []) {
      const urls = Array.isArray(d.evidence_urls) ? d.evidence_urls : [];
      urls.forEach((url) => {
        if (url) disputeEvidence.push({ url, dispute_id: d.id });
      });
    }

    const timeline = [];
    timeline.push({
      at: json.created_at,
      type: "booking_created",
      label: "Booking created",
      detail: json.booking_number,
    });
    (json.payments || []).forEach((p) => {
      if (p.status === "paid") {
        timeline.push({
          at: p.paid_at || p.created_at,
          type: "payment_paid",
          label: "Payment received",
          detail: `${json.currency || "KES"} ${Number(p.amount || 0).toLocaleString()}`,
        });
      }
    });
    if (delivery) {
      timeline.push({
        at: delivery.created_at,
        type: "driver_assigned",
        label: "Driver assigned",
        detail: delivery.driver?.full_name || null,
      });
      if (delivery.pickup_confirmed_at) {
        timeline.push({
          at: delivery.pickup_confirmed_at,
          type: "picked_up",
          label: "Picked up",
          detail: null,
        });
      }
      if (delivery.delivered_at || delivery.status === "delivered") {
        timeline.push({
          at: delivery.delivered_at || delivery.updated_at,
          type: "delivered",
          label: "Delivered",
          detail: null,
        });
      }
    }
    (json.disputes || []).forEach((d) => {
      timeline.push({
        at: d.created_at,
        type: "dispute_opened",
        label: "Problem reported",
        detail: d.description?.slice(0, 120) || null,
      });
      if (d.resolved_at) {
        timeline.push({
          at: d.resolved_at,
          type: "dispute_resolved",
          label: `Report ${d.status.replace(/_/g, " ")}`,
          detail: d.resolution_notes || null,
        });
      }
    });
    (json.tracking_events || [])
      .filter((e) => e.event_type === "status_change")
      .forEach((e) => {
        timeline.push({
          at: e.occurred_at,
          type: "status_change",
          label: e.status ? `Status: ${e.status}` : "Status update",
          detail: null,
        });
      });

    timeline.sort((a, b) => new Date(a.at || 0) - new Date(b.at || 0));

    res.json({
      success: true,
      data: {
        booking: {
          ...json,
          customer: publicUser(json.customer),
        },
        delivery: delivery
          ? {
              ...delivery,
              driver: publicUser(delivery.driver),
            }
          : null,
        proofs,
        dispute_evidence: disputeEvidence,
        timeline,
        open_dispute:
          (json.disputes || []).find((d) => OPEN_DISPUTE.includes(d.status)) || null,
      },
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/admin/ops/deletion-requests
exports.listDeletionRequests = async (req, res, next) => {
  try {
    const rows = await User.findAll({
      where: { deletion_requested_at: { [Op.ne]: null } },
      attributes: {
        exclude: ["password_hash"],
      },
      order: [["deletion_requested_at", "DESC"]],
      limit: 100,
    });

    const items = await Promise.all(
      rows.map(async (user) => {
        const [bookings, openDisputes] = await Promise.all([
          Booking.count({ where: { customer_id: user.id } }),
          Dispute.count({
            where: {
              customer_id: user.id,
              status: { [Op.in]: OPEN_DISPUTE },
            },
          }),
        ]);
        return {
          ...publicUser(user),
          booking_count: bookings,
          open_dispute_count: openDisputes,
        };
      })
    );

    res.json({ success: true, data: { items } });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/admin/ops/deletion-requests/:userId
// body: { action: "complete" | "decline", notes?: string }
exports.updateDeletionRequest = async (req, res, next) => {
  try {
    const action = String(req.body.action || "").trim();
    const notes = req.body.notes != null ? String(req.body.notes).trim().slice(0, 1000) : "";
    if (!["complete", "decline"].includes(action)) {
      throw httpError(400, "action must be complete or decline");
    }

    const user = await User.findByPk(req.params.userId);
    if (!user) throw httpError(404, "User not found");
    if (!user.deletion_requested_at) {
      throw httpError(409, "This user has no pending deletion request");
    }
    if (user.role === "admin") {
      throw httpError(403, "Admin accounts cannot be deleted from this queue");
    }

    if (action === "decline") {
      await user.update({
        deletion_requested_at: null,
        status_reason: notes || user.status_reason,
        status_changed_at: new Date(),
      });
      await notifyUser(user.id, {
        type: "deletion_declined",
        title: "Deletion request update",
        body:
          notes ||
          "We could not complete your deletion request yet. Contact LODIT support if you need help.",
        sms: true,
      });
      return res.json({
        success: true,
        message: "Deletion request declined",
        data: publicUser(user),
      });
    }

    // complete — close account (paranoid soft-delete keeps tax/audit trail)
    const closedAccount = {
      id: user.id,
      full_name: user.full_name,
      email: user.email,
      phone: user.phone,
      role: user.role,
    };

    await user.update({
      account_status: "closed",
      is_active: false,
      is_online: false,
      status_reason: notes || "Account deleted at user request",
      status_changed_at: new Date(),
    });
    await user.destroy();

    res.json({
      success: true,
      message: "Account closed and deletion completed",
      data: { id: user.id, action: "complete" },
    });

    setImmediate(() => {
      notifyUser(closedAccount.id, {
        type: "deletion_completed",
        title: "Account deleted",
        body: "Your LODIT account deletion request has been completed.",
        sms: false,
      }).catch((notifyError) => {
        console.error("Deletion completed notification failed:", notifyError.message);
      });
      sendDeletionCompletedEmails(closedAccount).catch((mailError) => {
        console.error("Deletion completed email failed:", mailError.message);
      });
    });
    return;
  } catch (error) {
    next(error);
  }
};
