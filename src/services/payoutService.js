/**
 * Driver payout after successful delivery.
 * Uses Paystack Transfers (live or simulated) and the unused Payout model.
 */
const {
  Booking,
  Payment,
  Payout,
  Quote,
  PricingRule,
  DriverPaymentAccount,
  Delivery,
  sequelize,
} = require("../models");
const { ensureTransferRecipient, transferToDriver, paystackMode } = require("./paystackService");
const { notifyUser } = require("./notificationService");
const { emitToUser } = require("./realtime");

function httpError(status, message, code) {
  return Object.assign(new Error(message), { status, code });
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function round2(v) {
  return Math.round((num(v) + Number.EPSILON) * 100) / 100;
}

async function activeCommissionPct() {
  const rule = await PricingRule.findOne({
    where: { is_active: true, scope: "global" },
    order: [["updated_at", "DESC"]],
  });
  return num(rule?.commission_pct ?? 8);
}

/**
 * Idempotent payout for a booking after delivery.
 * @returns {{ payout, skipped?: boolean, mode?: string }}
 */
async function initiateDriverPayout({ bookingId, driverUserId }) {
  const booking = await Booking.findByPk(bookingId, {
    include: [{ model: Quote, as: "quote", attributes: ["commission_amount", "total_amount"] }],
  });
  if (!booking) throw httpError(404, "Booking not found");

  const paid = await Payment.findOne({
    where: { booking_id: booking.id, status: "paid" },
  });
  if (!paid) {
    throw httpError(409, "Customer payment is required before payout", "PAYMENT_REQUIRED");
  }

  const delivery = await Delivery.findOne({
    where: { booking_id: booking.id, driver_user_id: driverUserId, status: "delivered" },
  });
  if (!delivery) {
    throw httpError(409, "Delivery must be completed before payout", "NOT_DELIVERED");
  }

  const existingPaid = await Payout.findOne({
    where: { booking_id: booking.id, status: "paid" },
  });
  if (existingPaid) {
    return { payout: existingPaid, skipped: true, reason: "already_paid" };
  }

  const processing = await Payout.findOne({
    where: { booking_id: booking.id, status: "processing" },
  });
  if (processing) {
    return { payout: processing, skipped: true, reason: "in_flight" };
  }

  const paymentAccount = await DriverPaymentAccount.findOne({
    where: { driver_user_id: driverUserId, is_active: true },
  });
  if (!paymentAccount) {
    throw httpError(
      409,
      "Add your payout bank details in Driver setup before earnings can be released",
      "NO_PAYMENT_ACCOUNT"
    );
  }

  const total = num(booking.total_amount);
  const commissionPct = await activeCommissionPct();
  const commission =
    booking.quote?.commission_amount != null
      ? num(booking.quote.commission_amount)
      : round2((total * commissionPct) / 100);
  const driverAmount = round2(Math.max(total - commission, 0));
  if (driverAmount <= 0) {
    throw httpError(409, "Nothing to pay out for this trip");
  }

  const reference = `LODIT-${String(booking.booking_number || booking.id).slice(0, 20)}-${Date.now()
    .toString(36)
    .toUpperCase()}`;

  let payout;
  await sequelize.transaction(async (t) => {
    payout = await Payout.create(
      {
        booking_id: booking.id,
        transporter_id: booking.transporter_id,
        amount: driverAmount,
        currency: booking.currency || "KES",
        status: "processing",
        payout_reference: reference,
      },
      { transaction: t }
    );
  });

  try {
    const { recipient_code: recipientCode, mode } = await ensureTransferRecipient(paymentAccount);
    const transfer = await transferToDriver({
      recipientCode,
      amountKes: driverAmount,
      reference,
      reason: `LODIT payout ${booking.booking_number}`,
    });

    const ok =
      !transfer.status ||
      ["success", "pending", "otp", "received"].includes(String(transfer.status).toLowerCase()) ||
      mode === "simulated";

    if (!ok) {
      await payout.update({
        status: "failed",
        failure_reason: `Paystack status: ${transfer.status}`,
      });
      throw httpError(502, `Payout failed (${transfer.status})`, "PAYOUT_FAILED");
    }

    // Simulated + immediate success statuses → mark paid. Live "pending" stays processing.
    const markPaid =
      mode === "simulated" ||
      ["success", "received"].includes(String(transfer.status || "").toLowerCase());

    await payout.update({
      status: markPaid ? "paid" : "processing",
      paid_at: markPaid ? new Date() : null,
      payout_reference: transfer.reference || reference,
      failure_reason: null,
    });

    await notifyUser(driverUserId, {
      type: "payout_released",
      title: markPaid ? "Earnings paid" : "Payout processing",
      body: markPaid
        ? `KES ${driverAmount.toLocaleString()} for ${booking.booking_number} was released to your bank (${mode}).`
        : `KES ${driverAmount.toLocaleString()} for ${booking.booking_number} is being sent to your bank.`,
      metadata: {
        booking_id: booking.id,
        payout_id: payout.id,
        amount: driverAmount,
        mode,
      },
      sms: markPaid,
    });
    emitToUser(driverUserId, "payout:update", {
      booking_id: booking.id,
      payout_id: payout.id,
      status: payout.status,
      amount: driverAmount,
    });

    return { payout, mode: mode || paystackMode(), skipped: false };
  } catch (err) {
    await payout.update({
      status: "failed",
      failure_reason: String(err.message || "Payout failed").slice(0, 255),
    });
    await notifyUser(driverUserId, {
      type: "payout_failed",
      title: "Payout failed",
      body: `We could not release earnings for ${booking.booking_number}: ${err.message}`,
      metadata: { booking_id: booking.id, payout_id: payout.id },
    });
    emitToUser(driverUserId, "payout:update", {
      booking_id: booking.id,
      payout_id: payout.id,
      status: "failed",
    });
    throw err;
  }
}

module.exports = { initiateDriverPayout };
