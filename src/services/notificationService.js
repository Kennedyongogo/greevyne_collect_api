/**
 * Notifications: in-app (stored + socket push) and SMS.
 * SMS uses Africa's Talking when AFRICASTALKING_USERNAME and AFRICASTALKING_API_KEY are set.
 * Without them, messages are logged to the console and stored with status "simulated".
 */
const { Notification, User } = require("../models");
const { emitToUser } = require("./realtime");
const { normalizeKenyanPhone } = require("./policy");

const AT_USERNAME = process.env.AFRICASTALKING_USERNAME || "";
const AT_API_KEY = process.env.AFRICASTALKING_API_KEY || "";
const AT_SENDER_ID = process.env.AFRICASTALKING_SENDER_ID || "";

function smsMode() {
  return AT_USERNAME && AT_API_KEY ? "africastalking" : "simulated";
}

function smsEndpoint() {
  return String(process.env.AFRICASTALKING_ENV || "sandbox").toLowerCase() === "production"
    ? "https://api.africastalking.com/version1/messaging"
    : "https://api.sandbox.africastalking.com/version1/messaging";
}

/** Sends one SMS. Never throws, so a failed text cannot break a business action. */
async function sendSms({ to, message }) {
  const phone = normalizeKenyanPhone(to);
  if (!phone) return { status: "invalid_number", phone: null, provider_id: null };

  if (smsMode() !== "africastalking") {
    console.log(`[SMS simulated] +${phone}: ${message}`);
    return { status: "simulated", phone, provider_id: null };
  }

  try {
    const body = new URLSearchParams({ username: AT_USERNAME, to: `+${phone}`, message });
    if (AT_SENDER_ID) body.set("from", AT_SENDER_ID);
    const res = await fetch(smsEndpoint(), {
      method: "POST",
      headers: {
        apiKey: AT_API_KEY,
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
    const data = await res.json().catch(() => ({}));
    const recipient = data?.SMSMessageData?.Recipients?.[0];
    return {
      status: recipient?.status === "Success" ? "sent" : "failed",
      phone,
      provider_id: recipient?.messageId || null,
    };
  } catch (error) {
    console.warn("SMS send failed:", error.message);
    return { status: "failed", phone, provider_id: null };
  }
}

/**
 * Stores an in-app notification, pushes it over the socket, and optionally
 * sends an SMS to the user's phone.
 */
async function notifyUser(userId, { type, title, body, metadata = {}, sms = false }) {
  if (!userId) return null;
  let smsResult = null;

  if (sms) {
    const user = await User.findByPk(userId, { attributes: ["phone"] });
    if (user?.phone) smsResult = await sendSms({ to: user.phone, message: body });
  }

  const row = await Notification.create({
    user_id: userId,
    channel: smsResult ? "sms" : "in_app",
    type,
    title: title || null,
    body,
    metadata_json: { ...metadata, ...(smsResult ? { sms_status: smsResult.status } : {}) },
    sent_at: new Date(),
  });

  emitToUser(userId, "notification:new", { id: row.id, type, title, body });
  return row;
}

module.exports = { sendSms, notifyUser, smsMode };
