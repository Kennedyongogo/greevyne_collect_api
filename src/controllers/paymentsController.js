const { Payment, Booking } = require("../models");
const { startBookingPayment, handleStkCallback, simulatePayment, mpesaMode } = require("../services/mpesaService");

// POST /api/bookings/:id/pay   { phone }
exports.payForBooking = async (req, res, next) => {
  try {
    const { payment, mode, reused } = await startBookingPayment({
      bookingId: req.params.id,
      customerId: req.userId,
      phone: req.body.phone,
    });
    res.status(202).json({
      success: true,
      message:
        mode === "live"
          ? "Check your phone and enter your M-Pesa PIN to complete payment."
          : "Simulated payment started. Use the confirm button to complete it.",
      data: {
        payment_id: payment.id,
        status: payment.status,
        mode,
        reused,
        amount: payment.amount,
      },
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/bookings/:id/payments
exports.listBookingPayments = async (req, res, next) => {
  try {
    const booking = await Booking.findByPk(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: "Booking not found" });
    if (req.user.role !== "admin" && booking.customer_id !== req.userId) {
      return res.status(403).json({ success: false, message: "Access denied" });
    }
    const rows = await Payment.findAll({
      where: { booking_id: booking.id },
      order: [["created_at", "DESC"]],
      attributes: { exclude: ["provider_reference"] },
    });
    res.json({ success: true, data: { rows, mode: mpesaMode() } });
  } catch (error) {
    next(error);
  }
};

// POST /api/payments/:id/simulate-confirm  (development only)
exports.simulatePaymentConfirm = async (req, res, next) => {
  try {
    const result = await simulatePayment(req.params.id, req.userId);
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

// POST /api/mpesa/callback  (called by Safaricom, no auth)
exports.mpesaCallback = async (req, res) => {
  try {
    const result = await handleStkCallback(req.body);
    if (!result.ok) console.warn("M-Pesa callback ignored:", result.reason);
  } catch (error) {
    console.error("M-Pesa callback failed:", error.message);
  }
  // Always acknowledge so Safaricom does not keep retrying.
  res.json({ ResultCode: 0, ResultDesc: "Accepted" });
};
