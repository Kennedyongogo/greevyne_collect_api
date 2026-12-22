const {
  Delivery,
  Booking,
  Payment,
  Payout,
  Quote,
  PricingRule,
  DriverPaymentAccount,
  TransportRequest,
} = require("../models");

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function round2(v) {
  return Math.round((num(v) + Number.EPSILON) * 100) / 100;
}

function maskAccount(value) {
  const digits = String(value || "").replace(/\s+/g, "");
  if (digits.length <= 4) return digits;
  return `${"*".repeat(Math.max(digits.length - 4, 0))}${digits.slice(-4)}`;
}

async function activeCommissionPct() {
  const rule = await PricingRule.findOne({
    where: { is_active: true, scope: "global" },
    order: [["updated_at", "DESC"]],
  });
  return num(rule?.commission_pct ?? 8);
}

function dayKey(d) {
  return new Date(d).toISOString().slice(0, 10);
}

function shortDayLabel(isoDay) {
  const dt = new Date(`${isoDay}T00:00:00Z`);
  return dt.toLocaleDateString("en-KE", { month: "short", day: "numeric" });
}

function build14DaySeries(nowMs) {
  const days = [];
  const map = new Map();
  for (let i = 13; i >= 0; i -= 1) {
    const key = dayKey(nowMs - i * 86400 * 1000);
    const row = { date: key, label: shortDayLabel(key), amount: 0, count: 0 };
    days.push(row);
    map.set(key, row);
  }
  return { days, map };
}

function tripStatus({ paid, deliveryStatus, payoutStatus }) {
  if (deliveryStatus === "failed") return "delivery_failed";
  if (!paid) return "awaiting_customer_payment";
  if (!["delivered"].includes(deliveryStatus)) return "in_progress";
  if (payoutStatus === "paid") return "paid";
  if (payoutStatus === "processing") return "releasing";
  if (payoutStatus === "failed") return "payout_failed";
  if (payoutStatus === "pending") return "pending_payout";
  return "ready_for_payout";
}

/**
 * GET /api/drivers/me/earnings
 * Driver-facing earnings: commission split, payout status, trip list.
 */
exports.getMyEarnings = async (req, res, next) => {
  try {
    const driverId = req.userId || req.user?.id;
    const commissionPct = await activeCommissionPct();
    const now = Date.now();
    const startOfWeek = new Date(now - 7 * 86400 * 1000);
    const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);

    const [deliveries, paymentAccount] = await Promise.all([
      Delivery.findAll({
        where: { driver_user_id: driverId },
        attributes: ["id", "booking_id", "status", "delivered_at", "created_at", "updated_at"],
        include: [
          {
            model: Booking,
            as: "booking",
            attributes: ["id", "booking_number", "total_amount", "currency", "status", "created_at"],
            include: [
              {
                model: Quote,
                as: "quote",
                attributes: ["commission_amount", "total_amount"],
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
                model: Payment,
                as: "payments",
                attributes: ["id", "amount", "status", "paid_at"],
                required: false,
              },
              {
                model: Payout,
                as: "payouts",
                attributes: ["id", "amount", "status", "paid_at", "failure_reason"],
                required: false,
              },
            ],
          },
        ],
        order: [["created_at", "DESC"]],
        limit: 100,
      }),
      DriverPaymentAccount.findOne({
        where: { driver_user_id: driverId, is_active: true },
      }),
    ]);

    const trips = [];
    let earnedWeek = 0;
    let earnedMonth = 0;
    let earnedAll = 0;
    let paidOut = 0;
    let pendingPayout = 0;
    let failedPayout = 0;
    let inProgressShare = 0;
    let awaitingPaymentShare = 0;
    let fareAll = 0;
    let commissionAll = 0;
    let earnedTrips = 0;
    let paidToday = 0;
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const statusTotals = {
      paid: { count: 0, amount: 0 },
      waiting: { count: 0, amount: 0 },
      failed: { count: 0, amount: 0 },
      in_progress: { count: 0, amount: 0 },
      awaiting_payment: { count: 0, amount: 0 },
      delivery_failed: { count: 0, amount: 0 },
    };
    const { days: paidTrend, map: paidDayMap } = build14DaySeries(now);

    for (const d of deliveries) {
      const plain = typeof d.toJSON === "function" ? d.toJSON() : d;
      const booking = plain.booking;
      if (!booking) continue;

      const total = num(booking.total_amount);
      const commissionFromQuote =
        booking.quote?.commission_amount != null ? num(booking.quote.commission_amount) : null;
      const commission =
        commissionFromQuote != null ? commissionFromQuote : round2((total * commissionPct) / 100);
      const driverShare = round2(Math.max(total - commission, 0));
      const paidPayment = (booking.payments || []).find((p) => p.status === "paid") || null;
      const latestPayout =
        (booking.payouts || [])
          .slice()
          .sort(
            (a, b) =>
              new Date(b.paid_at || b.created_at || 0).getTime() -
              new Date(a.paid_at || a.created_at || 0).getTime()
          )[0] || null;

      const status = tripStatus({
        paid: Boolean(paidPayment),
        deliveryStatus: plain.status,
        payoutStatus: latestPayout?.status || null,
      });

      const ts = new Date(
        plain.delivered_at || latestPayout?.paid_at || plain.updated_at || plain.created_at || booking.created_at
      );

      if (["paid", "ready_for_payout", "pending_payout", "releasing", "payout_failed"].includes(status)) {
        earnedAll = round2(earnedAll + driverShare);
        fareAll = round2(fareAll + total);
        commissionAll = round2(commissionAll + commission);
        earnedTrips += 1;
        if (ts >= startOfWeek) earnedWeek = round2(earnedWeek + driverShare);
        if (ts >= startOfMonth) earnedMonth = round2(earnedMonth + driverShare);
      }

      if (status === "paid") {
        const paidAmount = num(latestPayout?.amount || driverShare);
        paidOut = round2(paidOut + paidAmount);
        statusTotals.paid.count += 1;
        statusTotals.paid.amount = round2(statusTotals.paid.amount + paidAmount);
        const paidAt = latestPayout?.paid_at ? new Date(latestPayout.paid_at) : ts;
        if (paidAt >= startOfToday) paidToday = round2(paidToday + paidAmount);
        const day = paidDayMap.get(dayKey(paidAt));
        if (day) {
          day.count += 1;
          day.amount = round2(day.amount + paidAmount);
        }
      } else if (["ready_for_payout", "pending_payout", "releasing"].includes(status)) {
        pendingPayout = round2(pendingPayout + driverShare);
        statusTotals.waiting.count += 1;
        statusTotals.waiting.amount = round2(statusTotals.waiting.amount + driverShare);
      } else if (status === "payout_failed") {
        failedPayout = round2(failedPayout + driverShare);
        statusTotals.failed.count += 1;
        statusTotals.failed.amount = round2(statusTotals.failed.amount + driverShare);
      } else if (status === "in_progress") {
        inProgressShare = round2(inProgressShare + driverShare);
        statusTotals.in_progress.count += 1;
        statusTotals.in_progress.amount = round2(statusTotals.in_progress.amount + driverShare);
      } else if (status === "awaiting_customer_payment") {
        awaitingPaymentShare = round2(awaitingPaymentShare + driverShare);
        statusTotals.awaiting_payment.count += 1;
        statusTotals.awaiting_payment.amount = round2(statusTotals.awaiting_payment.amount + driverShare);
      } else if (status === "delivery_failed") {
        statusTotals.delivery_failed.count += 1;
        statusTotals.delivery_failed.amount = round2(statusTotals.delivery_failed.amount + driverShare);
      }

      trips.push({
        delivery_id: plain.id,
        booking_id: booking.id,
        booking_number: booking.booking_number,
        currency: booking.currency || "KES",
        trip_total: total,
        commission_amount: commission,
        commission_pct:
          total > 0 ? round2((commission / total) * 100) : commissionPct,
        driver_share: driverShare,
        status,
        delivery_status: plain.status,
        paid_at: paidPayment?.paid_at || null,
        delivered_at: plain.delivered_at || null,
        payout: latestPayout
          ? {
              status: latestPayout.status,
              amount: num(latestPayout.amount),
              paid_at: latestPayout.paid_at,
              failure_reason: latestPayout.failure_reason,
            }
          : null,
        pickup: booking.quote?.transport_request?.pickup_address_text || "Pickup",
        dropoff: booking.quote?.transport_request?.delivery_address_text || "Drop-off",
        created_at: plain.created_at,
      });
    }

    res.json({
      success: true,
      data: {
        commission: {
          pct: commissionPct,
          note: `LODIT keeps ${commissionPct}% of each trip. You receive the rest after delivery payout.`,
        },
        payout_account: paymentAccount
          ? {
              bank_name: paymentAccount.bank_name,
              account_number_masked: maskAccount(paymentAccount.account_number),
              account_name: paymentAccount.account_name,
              verification_status: paymentAccount.verification_status,
            }
          : null,
        kpis: {
          earned_week_kes: earnedWeek,
          earned_month_kes: earnedMonth,
          earned_all_kes: earnedAll,
          paid_out_kes: paidOut,
          pending_payout_kes: pendingPayout,
          failed_payout_kes: failedPayout,
          in_progress_kes: inProgressShare,
          awaiting_payment_kes: awaitingPaymentShare,
          paid_today_kes: paidToday,
          trip_count: trips.length,
        },
        analysis: {
          fare_all_kes: fareAll,
          commission_all_kes: commissionAll,
          share_all_kes: earnedAll,
          earned_trips: earnedTrips,
          avg_share_kes: earnedTrips ? round2(earnedAll / earnedTrips) : 0,
          paid_share_pct: earnedAll > 0 ? Math.round((paidOut / earnedAll) * 100) : 0,
          pipeline: [
            { key: "paid", label: "Paid out", ...statusTotals.paid },
            { key: "waiting", label: "Waiting release", ...statusTotals.waiting },
            { key: "failed", label: "Payout failed", ...statusTotals.failed },
            { key: "in_progress", label: "In progress", ...statusTotals.in_progress },
            { key: "awaiting_payment", label: "Awaiting customer payment", ...statusTotals.awaiting_payment },
            { key: "delivery_failed", label: "Delivery failed", ...statusTotals.delivery_failed },
          ],
          paid_trend: paidTrend,
        },
        trips,
      },
    });
  } catch (error) {
    next(error);
  }
};
