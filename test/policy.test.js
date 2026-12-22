const test = require("node:test");
const assert = require("node:assert/strict");
const policy = require("../src/services/policy");

test("VAT is split out of a VAT-inclusive total", () => {
  const split = policy.splitVat(116, 16);
  assert.equal(split.subtotal, 100);
  assert.equal(split.vat_amount, 16);
  assert.equal(split.total, 116);
});

test("insurance premium is 1.5% of value with a KES 500 minimum", () => {
  process.env.INSURANCE_RATE_PCT = "1.5";
  process.env.INSURANCE_MIN_PREMIUM = "500";
  assert.equal(policy.insurancePremium(100000), 1500);
  assert.equal(policy.insurancePremium(10000), 500);
  assert.throws(() => policy.insurancePremium(0), /greater than zero/);
  assert.throws(() => policy.insurancePremium(999999999), /cannot exceed/);
});

test("delivery moves follow the state table", () => {
  assert.equal(policy.nextDeliveryStatus("assigned", "pickup"), "picked_up");
  assert.equal(policy.nextDeliveryStatus("picked_up", "transit"), "in_transit");
  assert.equal(policy.nextDeliveryStatus("in_transit", "deliver"), "delivered");
  assert.equal(policy.nextDeliveryStatus("assigned", "fail"), "failed");
  assert.throws(() => policy.nextDeliveryStatus("assigned", "deliver"), (e) => e.status === 409);
  assert.throws(() => policy.nextDeliveryStatus("delivered", "fail"), (e) => e.status === 409);
  assert.throws(() => policy.nextDeliveryStatus("assigned", "teleport"), (e) => e.status === 400);
});

test("booking status follows delivery status", () => {
  assert.equal(policy.bookingStatusFor("picked_up"), "in_transit");
  assert.equal(policy.bookingStatusFor("delivered"), "completed");
  assert.equal(policy.bookingStatusFor("failed"), "cancelled");
  assert.equal(policy.bookingStatusFor("assigned"), null);
});

test("OTP is six digits and matches only exactly", () => {
  for (let i = 0; i < 50; i += 1) {
    assert.match(policy.generateOtp(), /^\d{6}$/);
  }
  assert.equal(policy.otpMatches("123456", "123456"), true);
  assert.equal(policy.otpMatches("123456", " 123456 "), true);
  assert.equal(policy.otpMatches("123456", "654321"), false);
  assert.equal(policy.otpMatches("123456", ""), false);
  assert.equal(policy.otpMatches(null, "123456"), false);
});

test("Kenyan phone numbers normalise to 254 format", () => {
  assert.equal(policy.normalizeKenyanPhone("0712345678"), "254712345678");
  assert.equal(policy.normalizeKenyanPhone("+254 712 345 678"), "254712345678");
  assert.equal(policy.normalizeKenyanPhone("254110000000"), "254110000000");
  assert.equal(policy.normalizeKenyanPhone("712345678"), "254712345678");
  assert.equal(policy.normalizeKenyanPhone("12345"), null);
  assert.equal(policy.normalizeKenyanPhone("0212345678"), null);
});

test("M-Pesa success callback is parsed", () => {
  const parsed = policy.parseStkCallback({
    Body: {
      stkCallback: {
        MerchantRequestID: "M-1",
        CheckoutRequestID: "ws_CO_123",
        ResultCode: 0,
        ResultDesc: "The service request is processed successfully.",
        CallbackMetadata: {
          Item: [
            { Name: "Amount", Value: 1160 },
            { Name: "MpesaReceiptNumber", Value: "QKL7ABC123" },
            { Name: "PhoneNumber", Value: 254712345678 },
          ],
        },
      },
    },
  });
  assert.equal(parsed.checkout_request_id, "ws_CO_123");
  assert.equal(parsed.result_code, 0);
  assert.equal(parsed.amount, 1160);
  assert.equal(parsed.receipt, "QKL7ABC123");
  assert.equal(parsed.phone, "254712345678");
});

test("M-Pesa failed callback is parsed without metadata", () => {
  const parsed = policy.parseStkCallback({
    Body: { stkCallback: { CheckoutRequestID: "ws_CO_9", ResultCode: 1032, ResultDesc: "Cancelled" } },
  });
  assert.equal(parsed.result_code, 1032);
  assert.equal(parsed.receipt, null);
});

test("unrecognised callbacks return null", () => {
  assert.equal(policy.parseStkCallback({}), null);
  assert.equal(policy.parseStkCallback({ Body: { stkCallback: {} } }), null);
});

test("USSD text is split into menu choices", () => {
  assert.deepEqual(policy.parseUssdText(""), []);
  assert.deepEqual(policy.parseUssdText("1"), ["1"]);
  assert.deepEqual(policy.parseUssdText("4*123456"), ["4", "123456"]);
});

const today = new Date("2026-12-02T08:00:00Z");

test("expired insurance blocks the driver", () => {
  const result = policy.evaluateCompliance({
    vehicleIds: ["v1"],
    docs: [
      { vehicle_id: "v1", document_type: "insurance", expires_at: "2026-11-01", verification_status: "verified" },
      { vehicle_id: "v1", document_type: "inspection", expires_at: "2027-06-01", verification_status: "verified" },
      { vehicle_id: "v1", document_type: "road_license", expires_at: "2027-06-01", verification_status: "verified" },
    ],
    today,
  });
  assert.equal(result.ok, false);
  assert.match(result.problems[0], /Vehicle insurance expired on 2026-11-01/);
});

test("valid documents pass, and a renewed expired document is accepted", () => {
  const result = policy.evaluateCompliance({
    vehicleIds: ["v1"],
    docs: [
      { vehicle_id: "v1", document_type: "insurance", expires_at: "2026-11-01", verification_status: "verified" },
      { vehicle_id: "v1", document_type: "insurance", expires_at: "2027-11-01", verification_status: "verified" },
      { vehicle_id: "v1", document_type: "inspection", expires_at: "2027-06-01", verification_status: "verified" },
      { vehicle_id: "v1", document_type: "road_license", expires_at: "2027-06-01", verification_status: "verified" },
    ],
    today,
  });
  assert.equal(result.ok, true);
});

test("missing documents block only in strict mode", () => {
  assert.equal(policy.evaluateCompliance({ vehicleIds: ["v1"], docs: [], today }).ok, true);
  const strict = policy.evaluateCompliance({ vehicleIds: ["v1"], docs: [], today, requireDocuments: true });
  assert.equal(strict.ok, false);
  assert.equal(strict.problems.length, 3);
});

test("expired goods-carrier licence blocks the driver", () => {
  const result = policy.evaluateCompliance({ vehicleIds: [], docs: [], goodsLicenseExpiresAt: "2026-01-01", today });
  assert.equal(result.ok, false);
});

test("ratings average correctly", () => {
  assert.deepEqual(policy.nextRatingAverage(null, 0, 5), { rating_avg: 5, rating_count: 1 });
  assert.deepEqual(policy.nextRatingAverage(4.5, 2, 3), { rating_avg: 4, rating_count: 3 });
});
