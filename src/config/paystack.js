/**
 * Paystack config. Without PAYSTACK_SECRET_KEY the integration runs in
 * simulated mode so the full hold → deliver → payout workflow can be tested.
 */
const paystackConfig = {
  secretKey: process.env.PAYSTACK_SECRET_KEY || "",
  publicKey: process.env.PAYSTACK_PUBLIC_KEY || "",
  baseUrl: (process.env.PAYSTACK_BASE_URL || "https://api.paystack.co").replace(/\/$/, ""),
};

function isPaystackConfigured() {
  return Boolean(paystackConfig.secretKey);
}

function paystackMode() {
  return isPaystackConfigured() ? "live" : "simulated";
}

module.exports = {
  paystackConfig,
  isPaystackConfigured,
  paystackMode,
};
