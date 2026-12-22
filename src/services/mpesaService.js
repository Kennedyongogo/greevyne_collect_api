/**
 * M-Pesa payments. Real STK Push when MPESA_* credentials are configured,
 * otherwise simulated payments that go through the same result handling.
 */
const crypto = require("crypto");
const { Booking, Payment, Delivery, sequelize } = require("../models");
const { mpesaConfig, mpesaBaseUrl, isMpesaConfigured, getCallbackUrl } = require("../config/mpesa");
const { normalizeKenyanPhone, parseStkCallback } = require("./policy");
const { issueInvoice } = require("./invoiceService");
const { notifyUser } = require("./notificationService");
const { emitToUser } = require("./realtime");

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function mpesaMode() {
  return isMpesaConfigured() ? "live" : "simulated";
}

/** Safaricom timestamps are in East Africa Time (UTC+3). */
function eatTimestamp() {
  return new Date(Date.now() + 3 * 3600 * 1000)
    .toISOString()
    .replace(/[-:T.Z]/g, "")
    .slice(0, 14);
}

let tokenCache = { token: null, expiresAt: 0 };

async function getAccessToken() {
  if (tokenCache.token && Date.now() < tokenCache.expiresAt) return tokenCache.token;
  const basic = Buffer.from(`${mpesaConfig.consumerKey}:${mpesaConfig.consumerSecret}`).toString("base64");
  const res = await fetch(`${mpesaBaseUrl()}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${basic}` },
  });
  if (!res.ok) throw httpError(502, "M-Pesa authentication failed");
  const data = await res.json();
  tokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + (Number(data.expires_in || 3599) - 60) * 1000,
  };
  return tokenCache.token;
}

async function stkPush({ amount, phone, accountRef, description }) {
  const token = await getAccessToken();
  const timestamp = eatTimestamp();
  const password = Buffer.from(`${mpesaConfig.shortCode}${mpesaConfig.passkey}${timestamp}`).toString("base64");
  const res = await fetch(`${mpesaBaseUrl()}/mpesa/stkpush/v1/processrequest`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      BusinessShortCode: mpesaConfig.shortCode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: mpesaConfig.transactionType,
      Amount: Math.ceil(Number(amount)),
      PartyA: phone,
      PartyB: mpesaConfig.shortCode,
      PhoneNumber: phone,
      CallBackURL: getCallbackUrl(),
      AccountReference: String(accountRef).slice(0, 12),
      TransactionDesc: String(description).slice(0, 13),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ResponseCode !== "0") {
    throw httpError(502, data.errorMessage || data.ResponseDescription || "M-Pesa request failed");
  }
  return { checkout_request_id: data.CheckoutRequestID, merchant_request_id: data.MerchantRequestID };
}

/**
 * Starts payment for a booking. Reuses a payment started in the last 2 minutes
 * so double taps do not charge twice.
 */
async function startBookingPayment({ bookingId, customerId, phone }) {
  const booking = await Booking.findByPk(bookingId);
  if (!booking) throw httpError(404, "Booking not found");
  if (booking.customer_id !== customerId) throw httpError(403, "Access denied");
  if (booking.status === "cancelled") {
    throw httpError(409, "This booking has been cancelled");
  }

  const alreadyPaid = await Payment.findOne({
    where: { booking_id: booking.id, status: "paid" },
  });
  if (alreadyPaid) {
    throw httpError(409, "This booking is already paid");
  }

  const mode = mpesaMode();
  const normalized = normalizeKenyanPhone(phone) || (mode === "simulated" ? "254700000000" : null);
  if (!normalized) throw httpError(400, "Enter a valid Safaricom number, e.g. 0712345678");

  const recent = await Payment.findOne({
    where: { booking_id: booking.id, status: "pending" },
    order: [["created_at", "DESC"]],
  });
  if (recent && Date.now() - new Date(recent.created_at).getTime() < 2 * 60 * 1000) {
    return { payment: recent, mode: recent.metadata_json?.mode || mode, reused: true };
  }

  let providerReference;
  let extra = {};
  if (mode === "live") {
    const result = await stkPush({
      amount: booking.total_amount,
      phone: normalized,
      accountRef: booking.booking_number,
      description: "LODIT move",
    });
    providerReference = result.checkout_request_id;
    extra = { merchant_request_id: result.merchant_request_id };
  } else {
    providerReference = `SIM-${crypto.randomUUID()}`;
  }

  const payment = await Payment.create({
    booking_id: booking.id,
    customer_id: customerId,
    provider: "mpesa",
    provider_reference: providerReference,
    amount: booking.total_amount,
    currency: booking.currency || "KES",
    status: "pending",
    metadata_json: { mode, phone: normalized, ...extra },
  });

  return { payment, mode, reused: false };
}

/**
 * Applies the outcome of a payment (from the callback or the simulator).
 * Idempotent: a payment that is no longer pending is left alone.
 */
async function applyPaymentResult(payment, { success, receipt = null, amount = null, reason = "" }) {
  const outcome = await sequelize.transaction(async (t) => {
    const locked = await Payment.findByPk(payment.id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!locked || locked.status !== "pending") return { alreadyProcessed: true };

    const booking = await Booking.findByPk(locked.booking_id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!booking) throw httpError(404, "Booking not found");

    if (!success) {
      await locked.update(
        { status: "failed", metadata_json: { ...(locked.metadata_json || {}), failure: reason } },
        { transaction: t }
      );
      return { alreadyProcessed: false, booking, paid: false };
    }

    await locked.update(
      {
        status: "paid",
        paid_at: new Date(),
        metadata_json: { ...(locked.metadata_json || {}), receipt, paid_amount: amount },
      },
      { transaction: t }
    );
    if (booking.status === "pending_payment") {
      await booking.update({ status: "confirmed" }, { transaction: t });
    }
    const invoice = await issueInvoice(booking, { transaction: t });
    return { alreadyProcessed: false, booking, paid: true, receipt, invoice };
  });

  if (outcome.alreadyProcessed) return { processed: false };

  const { booking } = outcome;
  if (outcome.paid) {
    const amountText = `KES ${Number(booking.total_amount).toLocaleString()}`;
    await notifyUser(booking.customer_id, {
      type: "payment_received",
      title: "Payment received",
      body: `We received ${amountText} for ${booking.booking_number}${
        outcome.receipt ? ` (receipt ${outcome.receipt})` : ""
      }. Invoice ${outcome.invoice.invoice_number} is ready.`,
      metadata: { booking_id: booking.id, invoice_id: outcome.invoice.id },
      sms: true,
    });

    // Assigned driver can proceed to pickup once payment is held.
    const assigned = await Delivery.findOne({
      where: { booking_id: booking.id },
      attributes: ["id", "driver_user_id"],
      order: [["created_at", "DESC"]],
    });
    if (assigned?.driver_user_id) {
      await notifyUser(assigned.driver_user_id, {
        type: "booking_paid",
        title: "Payment confirmed — ready for pickup",
        body: `${booking.booking_number} is paid (${amountText}). You can tap Picked up when you collect the cargo.`,
        metadata: {
          booking_id: booking.id,
          delivery_id: assigned.id,
        },
        sms: true,
      });
      emitToUser(assigned.driver_user_id, "job:update", {
        booking_id: booking.id,
        delivery_id: assigned.id,
        payment_status: "paid",
      });
    }
  } else {
    await notifyUser(booking.customer_id, {
      type: "payment_failed",
      title: "Payment not completed",
      body: `Your payment for ${booking.booking_number} was not completed. You can try again.`,
      metadata: { booking_id: booking.id },
    });
  }
  emitToUser(booking.customer_id, "booking:update", {
    booking_id: booking.id,
    status: outcome.paid ? "confirmed" : "pending_payment",
  });
  return { processed: true, paid: outcome.paid };
}

/** Safaricom callback. Always answers 200 so Safaricom does not keep retrying. */
async function handleStkCallback(body) {
  const parsed = parseStkCallback(body);
  if (!parsed) return { ok: false, reason: "unrecognised callback" };

  const payment = await Payment.findOne({
    where: { provider_reference: parsed.checkout_request_id },
  });
  if (!payment) return { ok: true, reason: "unknown checkout request" };

  await applyPaymentResult(payment, {
    success: parsed.result_code === 0,
    receipt: parsed.receipt,
    amount: parsed.amount,
    reason: parsed.result_desc,
  });
  return { ok: true };
}

/** Simulator for development and demos. Refused in production or with live keys. */
async function simulatePayment(paymentId, customerId) {
  if (process.env.NODE_ENV === "production" || isMpesaConfigured()) {
    throw httpError(404, "Route not found");
  }
  const payment = await Payment.findByPk(paymentId);
  if (!payment) throw httpError(404, "Payment not found");
  if (payment.customer_id !== customerId) throw httpError(403, "Access denied");
  if (payment.metadata_json?.mode !== "simulated") throw httpError(409, "Not a simulated payment");

  const receipt = `SIM${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  return applyPaymentResult(payment, {
    success: true,
    receipt,
    amount: payment.amount,
  });
}

module.exports = {
  mpesaMode,
  startBookingPayment,
  handleStkCallback,
  simulatePayment,
  applyPaymentResult,
};
