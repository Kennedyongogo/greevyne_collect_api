/**
 * Driver-side delivery lifecycle: pickup -> in transit -> delivered (or failed).
 * Pickup requires customer payment. Deliver triggers simulated/live Paystack payout.
 */
const {
  Booking,
  Delivery,
  DeliveryProof,
  TrackingEvent,
  Payment,
  User,
  sequelize,
} = require("../models");
const { nextDeliveryStatus, bookingStatusFor, otpMatches } = require("./policy");
const { notifyUser } = require("./notificationService");
const { emitToUser } = require("./realtime");
const { initiateDriverPayout } = require("./payoutService");

function httpError(status, message, code) {
  return Object.assign(new Error(message), { status, code });
}

const CUSTOMER_MESSAGES = {
  pickup: { type: "delivery_picked_up", title: "Cargo picked up", text: "Your cargo has been picked up and is on its way.", sms: true },
  transit: { type: "delivery_in_transit", title: "On the way", text: "Your cargo is on the way to the drop-off point.", sms: false },
  deliver: { type: "delivery_completed", title: "Delivered", text: "Your cargo has been delivered. Thank you for using LODIT.", sms: true },
  fail: { type: "delivery_failed", title: "Delivery could not be completed", text: "We could not complete this delivery. Our team will contact you.", sms: true },
};

/**
 * Applies a driver action to a delivery.
 * @param {object} input
 * @param {"pickup"|"transit"|"deliver"|"fail"} input.action
 * @param {string} [input.otp]
 * @param {string} [input.recipientName]
 * @param {string} [input.photoUrl]
 * @param {string} [input.reason]
 */
async function advanceDelivery({ userId, deliveryId, action, otp, recipientName, photoUrl, reason }) {
  const delivery = await Delivery.findOne({ where: { id: deliveryId, driver_user_id: userId } });
  if (!delivery) throw httpError(404, "Delivery not found");

  const nextStatus = nextDeliveryStatus(delivery.status, action);

  if (action === "deliver") {
    if (delivery.receiver_otp) {
      if (!otpMatches(delivery.receiver_otp, otp)) {
        throw httpError(400, "The receiver code does not match. Ask the receiver for the 6-digit code.", "OTP_MISMATCH");
      }
    } else if (!photoUrl || !recipientName) {
      throw httpError(400, "Add a proof photo and the receiver's name to complete this delivery");
    }
  }

  if (action === "fail" && !String(reason || "").trim()) {
    throw httpError(400, "Give a reason for the failed delivery");
  }

  const driver = await User.findByPk(userId, { attributes: ["last_latitude", "last_longitude"] });
  const lat = driver?.last_latitude ?? null;
  const lng = driver?.last_longitude ?? null;

  const booking = await Booking.findByPk(delivery.booking_id);
  if (!booking) throw httpError(404, "Booking not found");

  if (action === "pickup") {
    const paid = await Payment.findOne({
      where: { booking_id: booking.id, status: "paid" },
    });
    if (!paid) {
      throw httpError(
        409,
        "Customer payment is required before pickup. Wait until the booking is paid.",
        "PAYMENT_REQUIRED"
      );
    }
  }

  await sequelize.transaction(async (t) => {
    const now = new Date();
    const patch = { status: nextStatus };
    if (action === "pickup") patch.pickup_confirmed_at = now;
    if (action === "deliver") patch.delivered_at = now;
    if (action === "fail") patch.failure_reason = String(reason).slice(0, 255);
    await delivery.update(patch, { transaction: t });

    await TrackingEvent.create(
      {
        booking_id: delivery.booking_id,
        delivery_id: delivery.id,
        event_type: "status_change",
        status: nextStatus,
        latitude: lat,
        longitude: lng,
        occurred_at: now,
        payload_json: { action, recipient_name: recipientName || null },
      },
      { transaction: t }
    );

    if (action === "deliver") {
      if (photoUrl) {
        await DeliveryProof.create(
          { delivery_id: delivery.id, proof_type: "photo", proof_url: photoUrl, recipient_name: recipientName || null, notes: "Proof photo" },
          { transaction: t }
        );
      }
      await DeliveryProof.create(
        {
          delivery_id: delivery.id,
          proof_type: "otp",
          recipient_name: recipientName || null,
          verified_at: now,
          notes: delivery.receiver_otp ? "Receiver code verified" : "Receiver code not issued (legacy job)",
        },
        { transaction: t }
      );
    }

    const bookingStatus = bookingStatusFor(nextStatus);
    if (bookingStatus && bookingStatus !== booking.status) {
      const bookingPatch = { status: bookingStatus };
      if (action === "deliver") bookingPatch.delivered_at = now;
      if (action === "pickup") bookingPatch.pickup_at = now;
      await booking.update(bookingPatch, { transaction: t });
    }
  });

  const message = CUSTOMER_MESSAGES[action];
  await notifyUser(booking.customer_id, {
    type: message.type,
    title: message.title,
    body: action === "fail" ? `${message.text} Reason: ${reason}` : message.text,
    metadata: { booking_id: booking.id, delivery_id: delivery.id, status: nextStatus },
    sms: message.sms,
  });
  emitToUser(booking.customer_id, "booking:update", { booking_id: booking.id, status: nextStatus });
  emitToUser(userId, "job:update", { booking_id: booking.id, delivery_id: delivery.id, status: nextStatus });

  let payout = null;
  if (action === "deliver") {
    try {
      const result = await initiateDriverPayout({
        bookingId: booking.id,
        driverUserId: userId,
      });
      payout = {
        id: result.payout?.id,
        status: result.payout?.status,
        amount: result.payout?.amount,
        mode: result.mode || null,
        skipped: Boolean(result.skipped),
      };
    } catch (payoutErr) {
      // Delivery already succeeded — surface payout issue without rolling back delivery.
      console.warn("Driver payout after deliver failed:", payoutErr.message);
      payout = {
        status: "failed",
        error: payoutErr.message,
        code: payoutErr.code || null,
      };
      emitToUser(userId, "job:update", {
        booking_id: booking.id,
        delivery_id: delivery.id,
        status: nextStatus,
        payout_error: payoutErr.message,
      });
    }
  }

  return {
    delivery_id: delivery.id,
    status: nextStatus,
    booking_id: booking.id,
    payout,
  };
}

module.exports = { advanceDelivery };
