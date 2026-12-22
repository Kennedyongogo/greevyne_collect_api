const { Op } = require("sequelize");
const {
  PricingRule,
  Booking,
  Payment,
  Payout,
  Quote,
  Delivery,
  User,
} = require("../models");

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function round2(v) {
  return Math.round(num(v) * 100) / 100;
}

async function getOrCreateGlobalCommissionRule() {
  let rule = await PricingRule.findOne({
    where: { is_active: true, scope: "global" },
    order: [["updated_at", "DESC"]],
  });
  if (rule) return rule;

  rule = await PricingRule.create({
    name: "LODIT global commission",
    scope: "global",
    commission_pct: 8,
    booking_fee_flat: 0,
    is_active: true,
    effective_from: new Date(),
  });
  return rule;
}

function serializeRule(rule) {
  if (!rule) return null;
  const plain = typeof rule.toJSON === "function" ? rule.toJSON() : rule;
  const commissionPct = num(plain.commission_pct ?? 8);
  const exampleTrip = 5000;
  const exampleCommission = round2((exampleTrip * commissionPct) / 100);
  return {
    id: plain.id,
    name: plain.name,
    scope: plain.scope,
    commission_pct: commissionPct,
    booking_fee_flat: num(plain.booking_fee_flat),
    waiting_fee_per_minute: plain.waiting_fee_per_minute != null ? num(plain.waiting_fee_per_minute) : null,
    minimum_charge: plain.minimum_charge != null ? num(plain.minimum_charge) : null,
    is_active: Boolean(plain.is_active),
    effective_from: plain.effective_from,
    effective_to: plain.effective_to,
    updated_at: plain.updated_at || plain.updatedAt,
    example: {
      trip_amount_kes: exampleTrip,
      lodit_share_kes: exampleCommission,
      driver_share_kes: round2(exampleTrip - exampleCommission),
    },
  };
}

/** GET /api/admin/finance/commission */
exports.getCommission = async (req, res, next) => {
  try {
    const rule = await getOrCreateGlobalCommissionRule();
    res.json({ success: true, data: { rule: serializeRule(rule) } });
  } catch (error) {
    next(error);
  }
};

/** PUT /api/admin/finance/commission */
exports.updateCommission = async (req, res, next) => {
  try {
    const commissionPct = Number(req.body.commission_pct);
    if (!Number.isFinite(commissionPct) || commissionPct < 0 || commissionPct > 100) {
      throw httpError(400, "commission_pct must be a number between 0 and 100");
    }

    const bookingFee =
      req.body.booking_fee_flat === undefined || req.body.booking_fee_flat === null || req.body.booking_fee_flat === ""
        ? null
        : Number(req.body.booking_fee_flat);
    if (bookingFee != null && (!Number.isFinite(bookingFee) || bookingFee < 0)) {
      throw httpError(400, "booking_fee_flat must be a non-negative number");
    }

    const minimumCharge =
      req.body.minimum_charge === undefined || req.body.minimum_charge === null || req.body.minimum_charge === ""
        ? null
        : Number(req.body.minimum_charge);
    if (minimumCharge != null && (!Number.isFinite(minimumCharge) || minimumCharge < 0)) {
      throw httpError(400, "minimum_charge must be a non-negative number");
    }

    const nameRaw = String(req.body.name || "").trim();
    const rule = await getOrCreateGlobalCommissionRule();
    await rule.update({
      name: nameRaw ? nameRaw.slice(0, 120) : rule.name || "LODIT global commission",
      commission_pct: round2(commissionPct),
      booking_fee_flat: bookingFee != null ? round2(bookingFee) : rule.booking_fee_flat,
      minimum_charge: minimumCharge != null ? round2(minimumCharge) : rule.minimum_charge,
      is_active: true,
      scope: "global",
      effective_from: rule.effective_from || new Date(),
    });

    // Deactivate other global actives so one rule wins.
    await PricingRule.update(
      { is_active: false },
      {
        where: {
          scope: "global",
          is_active: true,
          id: { [Op.ne]: rule.id },
        },
      }
    );

    await rule.reload();
    res.json({
      success: true,
      message: "Commission split updated. New quotes will use this rate.",
      data: { rule: serializeRule(rule) },
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    next(error);
  }
};

function moneyStage({ paid, bookingStatus, payoutStatus, deliveryStatus }) {
  if (!paid) return "unpaid";
  if (bookingStatus === "cancelled") return "cancelled";
  if (payoutStatus === "paid") return "driver_paid";
  if (payoutStatus === "processing") return "payout_processing";
  if (payoutStatus === "failed") return "payout_failed";
  if (deliveryStatus === "delivered" || bookingStatus === "completed") return "ready_for_payout";
  if (["confirmed", "in_transit"].includes(bookingStatus) || deliveryStatus) return "held";
  return "held";
}

/** GET /api/admin/finance/revenue-flow */
exports.getRevenueFlow = async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const stageFilter = String(req.query.stage || "").trim().toLowerCase();
    const q = String(req.query.q || "").trim();

    const where = {};
    if (q) {
      where.booking_number = { [Op.iLike]: `%${q}%` };
    }

    const bookings = await Booking.findAll({
      where,
      include: [
        {
          model: Payment,
          as: "payments",
          attributes: ["id", "amount", "status", "paid_at", "provider", "currency"],
          required: false,
        },
        {
          model: Payout,
          as: "payouts",
          attributes: ["id", "amount", "status", "paid_at", "payout_reference", "failure_reason"],
          required: false,
        },
        {
          model: Quote,
          as: "quote",
          attributes: ["id", "commission_amount", "total_amount", "base_amount"],
          required: false,
        },
        {
          model: Delivery,
          as: "deliveries",
          attributes: ["id", "status", "driver_user_id", "delivered_at"],
          required: false,
          include: [
            {
              model: User,
              as: "driver",
              attributes: ["id", "full_name", "phone"],
              required: false,
            },
          ],
        },
        {
          model: User,
          as: "customer",
          attributes: ["id", "full_name", "phone"],
          required: false,
        },
      ],
      order: [["created_at", "DESC"]],
      limit: stageFilter ? 500 : limit,
      offset: stageFilter ? 0 : offset,
    });

    const rule = await getOrCreateGlobalCommissionRule();
    const defaultPct = num(rule.commission_pct ?? 8);

    let rows = bookings.map((b) => {
      const plain = b.toJSON();
      const payments = plain.payments || [];
      const payouts = plain.payouts || [];
      const delivery = (plain.deliveries || [])[0] || null;
      const paidPayment = payments.find((p) => p.status === "paid") || null;
      const latestPayout = payouts.sort((a, c) => {
        const at = new Date(a.paid_at || a.created_at || 0).getTime();
        const ct = new Date(c.paid_at || c.created_at || 0).getTime();
        return ct - at;
      })[0] || null;

      const total = num(plain.total_amount);
      const commissionFromQuote = plain.quote?.commission_amount != null ? num(plain.quote.commission_amount) : null;
      const commission = commissionFromQuote != null ? commissionFromQuote : round2((total * defaultPct) / 100);
      const driverShare = round2(Math.max(total - commission, 0));
      const collected = paidPayment ? num(paidPayment.amount) : 0;
      const stage = moneyStage({
        paid: Boolean(paidPayment),
        bookingStatus: plain.status,
        payoutStatus: latestPayout?.status || null,
        deliveryStatus: delivery?.status || null,
      });

      return {
        booking_id: plain.id,
        booking_number: plain.booking_number,
        booking_status: plain.status,
        currency: plain.currency || "KES",
        total_amount: total,
        collected_amount: collected,
        commission_amount: commission,
        driver_share_amount: driverShare,
        commission_source: commissionFromQuote != null ? "quote" : "active_rule",
        stage,
        paid_at: paidPayment?.paid_at || null,
        payment_provider: paidPayment?.provider || null,
        customer: plain.customer
          ? { id: plain.customer.id, full_name: plain.customer.full_name, phone: plain.customer.phone }
          : null,
        driver: delivery?.driver
          ? { id: delivery.driver.id, full_name: delivery.driver.full_name, phone: delivery.driver.phone }
          : null,
        delivery_status: delivery?.status || null,
        delivered_at: delivery?.delivered_at || plain.delivered_at || null,
        payout: latestPayout
          ? {
              id: latestPayout.id,
              amount: num(latestPayout.amount),
              status: latestPayout.status,
              paid_at: latestPayout.paid_at,
              reference: latestPayout.payout_reference,
              failure_reason: latestPayout.failure_reason,
            }
          : null,
        created_at: plain.created_at || plain.createdAt,
      };
    });

    if (stageFilter) {
      rows = rows.filter((r) => r.stage === stageFilter);
      const totalFiltered = rows.length;
      rows = rows.slice(offset, offset + limit);
      return res.json({
        success: true,
        data: {
          rows,
          paging: { limit, offset, returned: rows.length, filtered: totalFiltered },
          rule: serializeRule(rule),
        },
      });
    }

    res.json({
      success: true,
      data: {
        rows,
        paging: { limit, offset, returned: rows.length },
        rule: serializeRule(rule),
      },
    });
  } catch (error) {
    next(error);
  }
};

/** GET /api/admin/finance/overview */
exports.getFinanceOverview = async (req, res, next) => {
  try {
    const rule = await getOrCreateGlobalCommissionRule();
    const defaultPct = num(rule.commission_pct ?? 8);

    const [payments, bookings, payouts] = await Promise.all([
      Payment.findAll({
        attributes: ["id", "booking_id", "amount", "status", "paid_at"],
        where: { status: "paid" },
      }),
      Booking.findAll({
        attributes: ["id", "status", "total_amount", "delivered_at"],
        include: [
          {
            model: Quote,
            as: "quote",
            attributes: ["commission_amount"],
            required: false,
          },
          {
            model: Payout,
            as: "payouts",
            attributes: ["id", "amount", "status"],
            required: false,
          },
          {
            model: Delivery,
            as: "deliveries",
            attributes: ["id", "status"],
            required: false,
          },
        ],
      }),
      Payout.findAll({
        attributes: ["id", "amount", "status"],
      }),
    ]);

    const collected = round2(payments.reduce((s, p) => s + num(p.amount), 0));
    const paidBookingIds = new Set(payments.map((p) => p.booking_id));

    let held = 0;
    let readyForPayout = 0;
    let commissionEarned = 0;
    let driverLiability = 0;
    let unpaidBookings = 0;

    for (const b of bookings) {
      const plain = b.toJSON ? b.toJSON() : b;
      const total = num(plain.total_amount);
      const commission =
        plain.quote?.commission_amount != null
          ? num(plain.quote.commission_amount)
          : round2((total * defaultPct) / 100);
      const driverShare = round2(Math.max(total - commission, 0));
      const paid = paidBookingIds.has(plain.id);
      const delivery = (plain.deliveries || [])[0];
      const payout = (plain.payouts || []).find((p) => p.status === "paid");

      if (!paid) {
        unpaidBookings += 1;
        continue;
      }

      if (payout) {
        commissionEarned = round2(commissionEarned + commission);
        continue;
      }

      const delivered =
        plain.status === "completed" || delivery?.status === "delivered";
      if (delivered) {
        readyForPayout = round2(readyForPayout + driverShare);
        commissionEarned = round2(commissionEarned + commission);
      } else if (plain.status !== "cancelled") {
        held = round2(held + total);
        driverLiability = round2(driverLiability + driverShare);
      }
    }

    const driverPaid = round2(
      payouts.filter((p) => p.status === "paid").reduce((s, p) => s + num(p.amount), 0)
    );
    const payoutFailed = payouts.filter((p) => p.status === "failed").length;
    const payoutPending = payouts.filter((p) => ["pending", "processing"].includes(p.status)).length;

    res.json({
      success: true,
      data: {
        rule: serializeRule(rule),
        kpis: {
          collected_kes: collected,
          held_kes: held,
          ready_for_payout_kes: readyForPayout,
          commission_earned_kes: commissionEarned,
          driver_paid_kes: driverPaid,
          driver_liability_held_kes: driverLiability,
          unpaid_bookings: unpaidBookings,
          payout_failed_count: payoutFailed,
          payout_pending_count: payoutPending,
          paid_payments_count: payments.length,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};
