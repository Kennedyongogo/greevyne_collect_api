/**
 * USSD driver menu (Africa's Talking-style callback: form fields sessionId, phoneNumber, text).
 * Stateless: each request carries the whole menu path in `text`, joined by '*'.
 */
const { Op } = require("sequelize");
const { User, DriverProfile, Delivery } = require("../models");
const { parseUssdText, normalizeKenyanPhone } = require("../services/policy");
const { listDriverJobs, acceptOffer } = require("../services/dispatchService");
const { advanceDelivery } = require("../services/deliveryService");
const { assertDriverCompliant } = require("../services/driverVerification");

const MENU = "CON LODIT Driver\n1. My jobs\n2. Accept latest offer\n3. Confirm pickup\n4. Complete delivery";
const ACTIVE = ["assigned", "picked_up", "in_transit"];

function reply(res, text) {
  res.set("Content-Type", "text/plain");
  res.send(text);
}

async function findDriverByPhone(phoneNumber) {
  const phone = normalizeKenyanPhone(phoneNumber);
  if (!phone) return null;
  const last9 = phone.slice(-9);
  const candidates = await User.findAll({
    where: { role: "driver", phone: { [Op.like]: `%${last9}` } },
    attributes: ["id", "phone", "full_name", "is_active", "account_status"],
    limit: 5,
  });
  return candidates.find((u) => normalizeKenyanPhone(u.phone) === phone) || null;
}

async function activeDelivery(userId) {
  return Delivery.findOne({
    where: { driver_user_id: userId, status: ACTIVE },
    order: [["created_at", "ASC"]],
  });
}

async function handle(user, parts) {
  if (!parts.length) return MENU;

  const choice = parts[0];

  if (choice === "1") {
    const { active, offers } = await listDriverJobs(user.id);
    if (!active.length && !offers.length) return "END You have no jobs right now.";
    const lines = [];
    for (const job of active.slice(0, 3)) {
      lines.push(`${job.delivery_status}: ${job.pickup_address_text || "Pickup"} > ${job.delivery_address_text || "Drop-off"}`);
    }
    if (offers.length) lines.push(`${offers.length} open offer(s). Choose option 2.`);
    return `END ${lines.join("\n")}`.slice(0, 480);
  }

  if (choice === "2") {
    if (parts.length === 1) return "CON Accept the latest offer?\n1. Yes\n2. No";
    if (parts[1] !== "1") return "END Cancelled.";
    await assertDriverCompliant(user.id);
    const { offers } = await listDriverJobs(user.id);
    if (!offers.length) return "END No open offers right now.";
    await acceptOffer(user.id, offers[0].id);
    return "END Job accepted. Head to pickup. Open LODIT for the map.";
  }

  if (choice === "3") {
    const delivery = await activeDelivery(user.id);
    if (!delivery || delivery.status !== "assigned") return "END No job waiting for pickup.";
    if (parts.length === 1) return "CON Confirm you have picked up the cargo?\n1. Yes\n2. No";
    if (parts[1] !== "1") return "END Cancelled.";
    await advanceDelivery({ userId: user.id, deliveryId: delivery.id, action: "pickup" });
    return "END Pickup confirmed. Drive safely.";
  }

  if (choice === "4") {
    const delivery = await activeDelivery(user.id);
    if (!delivery || delivery.status === "assigned") return "END No cargo in transit to deliver.";
    if (parts.length === 1) return "CON Enter the 6-digit code from the receiver:";
    await advanceDelivery({
      userId: user.id,
      deliveryId: delivery.id,
      action: "deliver",
      otp: parts[1],
      recipientName: "Receiver (USSD)",
    });
    return "END Delivery completed. Thank you.";
  }

  return "END Invalid choice.";
}

// POST /api/ussd
exports.handleUssd = async (req, res) => {
  const phoneNumber = req.body?.phoneNumber || req.body?.phone_number || "";
  const parts = parseUssdText(req.body?.text);

  try {
    const user = await findDriverByPhone(phoneNumber);
    if (!user) {
      return reply(res, "END This number is not registered as a LODIT driver.");
    }
    if (!user.is_active || user.account_status !== "active") {
      return reply(res, "END Your account is not active. Contact LODIT support.");
    }
    const profile = await DriverProfile.findOne({ where: { user_id: user.id }, attributes: ["verification_status"] });
    if (!profile || profile.verification_status !== "verified") {
      return reply(res, "END Your driver account is awaiting verification.");
    }

    return reply(res, await handle(user, parts));
  } catch (error) {
    const message = error.status && error.status < 500 ? error.message : "Something went wrong. Try again.";
    return reply(res, `END ${String(message).slice(0, 140)}`);
  }
};
