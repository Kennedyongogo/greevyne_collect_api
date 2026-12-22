const {
  Booking,
  Quote,
  TransportRequest,
  Payment,
  Delivery,
  DeliveryProof,
  TrackingEvent,
  Invoice,
  Dispute,
  Review,
} = require("../models");
const { assertDriverVerified } = require("../services/driverVerification");
const { createOffersForBooking } = require("../services/dispatchService");
const { insurancePremium, round2 } = require("../services/policy");

const NO_MATCH_ID = "00000000-0000-0000-0000-000000000000";

function createBookingNumber() {
  return `LB-${Date.now()}`;
}

// POST /api/bookings
exports.createBooking = async (req, res, next) => {
  try {
    const quote = await Quote.findByPk(req.body.quote_id);
    if (!quote) return res.status(404).json({ success: false, message: "Quote not found" });

    // Customers always book for themselves. Only admins may book on behalf of someone else.
    const customerId =
      req.user?.role === "admin" && req.body.customer_id ? req.body.customer_id : req.userId;

    // The total is never allowed below the quote. The client may add fees on top.
    const quoted = Number(quote.total_amount || 0);
    const requested = Number(req.body.total_amount || 0);
    let total = round2(Math.max(quoted, requested));

    let insurance = { insurance_selected: false, insured_value: null, insurance_premium: null };
    if (req.body.insurance_selected) {
      const premium = insurancePremium(req.body.insured_value);
      total = round2(total + premium);
      insurance = {
        insurance_selected: true,
        insured_value: round2(req.body.insured_value),
        insurance_premium: premium,
      };
    }

    const booking = await Booking.create({
      quote_id: quote.id,
      customer_id: customerId,
      transporter_id: quote.transporter_id,
      vehicle_id: quote.vehicle_id,
      booking_number: req.body.booking_number || createBookingNumber(),
      status: "pending_payment",
      pickup_at: req.body.pickup_at || null,
      total_amount: total,
      currency: quote.currency || "KES",
      ...insurance,
    });
    await quote.update({ status: "accepted" });
    try {
      await createOffersForBooking(booking);
    } catch (dispatchError) {
      console.warn("Job offers not created:", dispatchError.message);
    }
    res.status(201).json({ success: true, data: booking });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    next(error);
  }
};

// GET /api/bookings  (admins: all; customers: their own; drivers: jobs assigned to them)
exports.listBookings = async (req, res, next) => {
  try {
    let where = {};
    if (req.user?.role === "customer") {
      where = { customer_id: req.userId };
    } else if (req.user?.role === "driver") {
      const deliveries = await Delivery.findAll({
        where: { driver_user_id: req.userId },
        attributes: ["booking_id"],
      });
      const ids = deliveries.map((d) => d.booking_id);
      where = { id: ids.length ? ids : [NO_MATCH_ID] };
    }

    const rows = await Booking.findAll({
      where,
      include: [
        { model: Quote, as: "quote" },
        { model: Payment, as: "payments" },
        { model: Delivery, as: "deliveries" },
        { model: TrackingEvent, as: "tracking_events" },
      ],
      order: [["created_at", "DESC"]],
    });
    res.json({ success: true, data: rows });
  } catch (error) {
    next(error);
  }
};

// GET /api/bookings/mine  (customer's own bookings with payment, delivery, invoice and dispute state)
exports.listMyBookings = async (req, res, next) => {
  try {
    const rows = await Booking.findAll({
      where: { customer_id: req.userId },
      include: [
        {
          model: Quote,
          as: "quote",
          include: [{ model: TransportRequest, as: "transport_request", attributes: ["pickup_address_text", "delivery_address_text", "pickup_landmark", "delivery_landmark"] }],
        },
        { model: Payment, as: "payments", attributes: { exclude: ["provider_reference"] } },
        {
          model: Delivery,
          as: "deliveries",
          attributes: { exclude: ["driver_user_id"] },
          include: [
            {
              model: DeliveryProof,
              as: "proofs",
              attributes: [
                "id",
                "proof_type",
                "proof_url",
                "recipient_name",
                "verified_at",
                "notes",
                "created_at",
              ],
              required: false,
            },
          ],
        },
        { model: Invoice, as: "invoices" },
        { model: Dispute, as: "disputes" },
        { model: Review, as: "reviews", attributes: ["id", "rating", "comment"] },
      ],
      order: [["created_at", "DESC"]],
      limit: 50,
    });
    res.json({ success: true, data: rows });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/bookings/:id/status  (admin only; drivers move jobs through /api/deliveries)
exports.updateBookingStatus = async (req, res, next) => {
  try {
    if (req.user?.role === "driver") {
      await assertDriverVerified(req.userId);
    }

    const row = await Booking.findByPk(req.params.id);
    if (!row) return res.status(404).json({ success: false, message: "Booking not found" });
    await row.update({ status: req.body.status });
    res.json({ success: true, data: row });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        success: false,
        message: error.message,
        code: error.code,
        verification_status: error.verification_status,
      });
    }
    next(error);
  }
};
