/**
 * Paystack Transfers for driver payouts.
 * Simulated when PAYSTACK_SECRET_KEY is missing — same workflow, no real money.
 */
const crypto = require("crypto");
const { paystackConfig, isPaystackConfigured, paystackMode } = require("../config/paystack");

function httpError(status, message, code) {
  return Object.assign(new Error(message), { status, code });
}

async function paystackRequest(path, { method = "GET", body } = {}) {
  if (!isPaystackConfigured()) {
    throw httpError(503, "Paystack is not configured", "PAYSTACK_NOT_CONFIGURED");
  }
  const res = await fetch(`${paystackConfig.baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${paystackConfig.secretKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.status === false) {
    throw httpError(
      res.status >= 400 ? res.status : 502,
      data.message || "Paystack request failed",
      "PAYSTACK_ERROR"
    );
  }
  return data.data;
}

/**
 * Ensure the driver has a Paystack transfer recipient (or a simulated code).
 */
async function ensureTransferRecipient(paymentAccount) {
  if (!paymentAccount) {
    throw httpError(409, "Driver has no payout bank account", "NO_PAYMENT_ACCOUNT");
  }

  if (paymentAccount.recipient_code) {
    return {
      recipient_code: paymentAccount.recipient_code,
      mode: paystackMode(),
      created: false,
    };
  }

  if (!isPaystackConfigured()) {
    const recipientCode = `RCP_SIM_${crypto.randomBytes(6).toString("hex")}`;
    await paymentAccount.update({
      recipient_code: recipientCode,
      verification_status: "verified",
      verification_message: "Simulated Paystack recipient (no live keys).",
      metadata_json: {
        ...(paymentAccount.metadata_json || {}),
        simulated_recipient: true,
        simulated_at: new Date().toISOString(),
      },
    });
    return { recipient_code: recipientCode, mode: "simulated", created: true };
  }

  const data = await paystackRequest("/transferrecipient", {
    method: "POST",
    body: {
      type: "nuban",
      name: paymentAccount.account_name,
      account_number: paymentAccount.account_number,
      bank_code: paymentAccount.bank_code,
      currency: "KES",
    },
  });

  await paymentAccount.update({
    recipient_code: data.recipient_code,
    verification_status: "verified",
    verification_message: "Paystack transfer recipient created",
    metadata_json: {
      ...(paymentAccount.metadata_json || {}),
      paystack_recipient: data,
    },
  });

  return { recipient_code: data.recipient_code, mode: "live", created: true };
}

/**
 * Transfer driver earnings. Amount is in KES major units.
 */
async function transferToDriver({
  recipientCode,
  amountKes,
  reference,
  reason = "LODIT driver payout",
}) {
  const amount = Math.round(Number(amountKes) * 100); // Paystack expects kobo/cents
  if (!Number.isFinite(amount) || amount <= 0) {
    throw httpError(400, "Invalid payout amount");
  }

  if (!isPaystackConfigured()) {
    return {
      mode: "simulated",
      reference: reference || `SIM-TRF-${crypto.randomBytes(5).toString("hex").toUpperCase()}`,
      transfer_code: `TRF_SIM_${crypto.randomBytes(5).toString("hex")}`,
      status: "success",
      amount_kes: Number(amountKes),
    };
  }

  const data = await paystackRequest("/transfer", {
    method: "POST",
    body: {
      source: "balance",
      amount,
      reference,
      recipient: recipientCode,
      reason,
      currency: "KES",
    },
  });

  return {
    mode: "live",
    reference: data.reference || reference,
    transfer_code: data.transfer_code,
    status: data.status || "pending",
    amount_kes: Number(amountKes),
    raw: data,
  };
}

module.exports = {
  paystackMode,
  isPaystackConfigured,
  ensureTransferRecipient,
  transferToDriver,
};
