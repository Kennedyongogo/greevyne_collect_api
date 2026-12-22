/**
 * Pure business rules. No database or network access, so they can be unit tested.
 */
const crypto = require("crypto");

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// ---- VAT -------------------------------------------------------------------

/** Booking totals are VAT-inclusive. Splits a gross total into net + VAT. */
function splitVat(totalInclusive, vatRatePct = Number(process.env.VAT_RATE_PCT || 16)) {
  const total = round2(totalInclusive);
  const subtotal = round2(total / (1 + vatRatePct / 100));
  const vatAmount = round2(total - subtotal);
  return { subtotal, vat_amount: vatAmount, total, vat_rate: vatRatePct };
}

// ---- Cargo insurance -------------------------------------------------------

const INSURANCE_RATE_PCT = () => Number(process.env.INSURANCE_RATE_PCT || 1.5);
const INSURANCE_MIN_PREMIUM = () => Number(process.env.INSURANCE_MIN_PREMIUM || 500);
const INSURANCE_MAX_VALUE = () => Number(process.env.INSURANCE_MAX_VALUE || 2000000);

/** Premium = max(rate × insured value, minimum). Throws on invalid values. */
function insurancePremium(insuredValue) {
  const value = Number(insuredValue);
  if (!Number.isFinite(value) || value <= 0) {
    throw Object.assign(new Error("Insured value must be greater than zero"), { status: 400 });
  }
  if (value > INSURANCE_MAX_VALUE()) {
    throw Object.assign(
      new Error(`Insured value cannot exceed KES ${INSURANCE_MAX_VALUE().toLocaleString()}`),
      { status: 400 }
    );
  }
  return round2(Math.max((value * INSURANCE_RATE_PCT()) / 100, INSURANCE_MIN_PREMIUM()));
}

// ---- Delivery lifecycle ----------------------------------------------------

const DELIVERY_ACTIONS = {
  pickup: { from: ["assigned"], to: "picked_up" },
  transit: { from: ["picked_up"], to: "in_transit" },
  deliver: { from: ["picked_up", "in_transit"], to: "delivered" },
  fail: { from: ["assigned", "picked_up", "in_transit"], to: "failed" },
};

/** Returns the next status for an action, or throws 409 if the move is not allowed. */
function nextDeliveryStatus(current, action) {
  const rule = DELIVERY_ACTIONS[action];
  if (!rule) throw Object.assign(new Error(`Unknown delivery action: ${action}`), { status: 400 });
  if (!rule.from.includes(current)) {
    throw Object.assign(new Error(`Cannot ${action} a delivery that is ${current}`), { status: 409 });
  }
  return rule.to;
}

/** Booking status that follows a delivery status. */
function bookingStatusFor(deliveryStatus) {
  if (deliveryStatus === "picked_up" || deliveryStatus === "in_transit") return "in_transit";
  if (deliveryStatus === "delivered") return "completed";
  if (deliveryStatus === "failed") return "cancelled";
  return null;
}

// ---- OTP -------------------------------------------------------------------

function generateOtp() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, "0");
}

function otpMatches(expected, given) {
  if (!expected || !given) return false;
  const a = Buffer.from(String(expected));
  const b = Buffer.from(String(given).trim());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---- Phone numbers ---------------------------------------------------------

/** Normalises Kenyan mobile numbers to 2547XXXXXXXX / 2541XXXXXXXX. Returns null if invalid. */
function normalizeKenyanPhone(input) {
  const digits = String(input || "").replace(/\D/g, "");
  let local = null;
  if (digits.length === 12 && digits.startsWith("254")) local = digits.slice(3);
  else if (digits.length === 10 && digits.startsWith("0")) local = digits.slice(1);
  else if (digits.length === 9) local = digits;
  if (!local || !/^[71]\d{8}$/.test(local)) return null;
  return `254${local}`;
}

// ---- M-Pesa callback -------------------------------------------------------

/** Parses an STK Push callback body into a flat object. */
function parseStkCallback(body) {
  const cb = body?.Body?.stkCallback;
  if (!cb || !cb.CheckoutRequestID) return null;
  const items = cb.CallbackMetadata?.Item || [];
  const pick = (name) => items.find((i) => i.Name === name)?.Value ?? null;
  return {
    checkout_request_id: cb.CheckoutRequestID,
    merchant_request_id: cb.MerchantRequestID || null,
    result_code: Number(cb.ResultCode),
    result_desc: cb.ResultDesc || "",
    amount: pick("Amount") != null ? Number(pick("Amount")) : null,
    receipt: pick("MpesaReceiptNumber"),
    phone: pick("PhoneNumber") != null ? String(pick("PhoneNumber")) : null,
  };
}

// ---- USSD ------------------------------------------------------------------

/** Africa's Talking sends all menu choices as one string separated by '*'. */
function parseUssdText(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return [];
  return trimmed.split("*").map((part) => part.trim());
}

// ---- Driver compliance -----------------------------------------------------

const REQUIRED_VEHICLE_DOCS = ["insurance", "inspection", "road_license"];

/**
 * Checks whether a driver may take jobs.
 * - Any expired required document blocks the driver.
 * - Missing documents block only when requireDocuments is true (strict mode).
 */
function evaluateCompliance({
  vehicleIds = [],
  docs = [],
  goodsLicenseExpiresAt = null,
  today = new Date(),
  requireDocuments = false,
}) {
  const todayStr = today.toISOString().slice(0, 10);
  const problems = [];

  if (goodsLicenseExpiresAt && String(goodsLicenseExpiresAt) < todayStr) {
    problems.push(`Goods-carrier licence expired on ${goodsLicenseExpiresAt}`);
  }

  for (const vehicleId of vehicleIds) {
    for (const type of REQUIRED_VEHICLE_DOCS) {
      const ofType = docs.filter((d) => d.vehicle_id === vehicleId && d.document_type === type);
      const valid = ofType.some(
        (d) =>
          d.verification_status === "verified" &&
          (!d.expires_at || String(d.expires_at) >= todayStr)
      );
      if (valid) continue;

      const expired = ofType.filter((d) => d.expires_at && String(d.expires_at) < todayStr);
      if (expired.length) {
        const last = expired.map((d) => String(d.expires_at)).sort().pop();
        problems.push(`${labelFor(type)} expired on ${last}`);
      } else if (requireDocuments) {
        problems.push(`${labelFor(type)} missing or not yet verified`);
      }
    }
  }

  return { ok: problems.length === 0, problems };
}

function labelFor(type) {
  return {
    insurance: "Vehicle insurance",
    inspection: "NTSA inspection certificate",
    road_license: "Road licence",
  }[type] || type;
}

// ---- Ratings ---------------------------------------------------------------

function nextRatingAverage(currentAvg, currentCount, rating) {
  const count = Number(currentCount || 0) + 1;
  const avg = ((Number(currentAvg || 0) * (count - 1)) + Number(rating)) / count;
  return { rating_avg: round2(avg), rating_count: count };
}

module.exports = {
  round2,
  splitVat,
  insurancePremium,
  DELIVERY_ACTIONS,
  nextDeliveryStatus,
  bookingStatusFor,
  generateOtp,
  otpMatches,
  normalizeKenyanPhone,
  parseStkCallback,
  parseUssdText,
  REQUIRED_VEHICLE_DOCS,
  evaluateCompliance,
  nextRatingAverage,
};
