const {
  Invoice,
  Booking,
  Quote,
  TransportRequest,
  Payment,
  User,
} = require("../models");
const { buildInvoicePdf } = require("../services/invoicePdfService");

async function loadInvoiceDetail(id) {
  return Invoice.findByPk(id, {
    include: [
      {
        model: User,
        as: "customer",
        attributes: ["id", "full_name", "email", "phone", "kra_pin"],
      },
      {
        model: Booking,
        as: "booking",
        include: [
          {
            model: Quote,
            as: "quote",
            include: [
              {
                model: TransportRequest,
                as: "transport_request",
                attributes: [
                  "id",
                  "request_number",
                  "pickup_address_text",
                  "delivery_address_text",
                  "pickup_landmark",
                  "delivery_landmark",
                ],
              },
            ],
          },
          {
            model: Payment,
            as: "payments",
            attributes: [
              "id",
              "provider",
              "provider_reference",
              "amount",
              "currency",
              "status",
              "paid_at",
              "created_at",
              "metadata_json",
            ],
          },
        ],
      },
    ],
  });
}

// GET /api/invoices  (customers see their own, admins see all)
exports.listInvoices = async (req, res, next) => {
  try {
    const where = req.user.role === "admin" ? {} : { customer_id: req.userId };
    const rows = await Invoice.findAll({
      where,
      include: [{ model: Booking, as: "booking", attributes: ["booking_number", "status"] }],
      order: [["issued_at", "DESC"]],
      limit: 100,
    });
    res.json({ success: true, data: rows });
  } catch (error) {
    next(error);
  }
};

// GET /api/invoices/:id  (full detail for in-app preview)
exports.getInvoice = async (req, res, next) => {
  try {
    const row = await loadInvoiceDetail(req.params.id);
    if (!row) return res.status(404).json({ success: false, message: "Invoice not found" });
    if (req.user.role !== "admin" && row.customer_id !== req.userId) {
      return res.status(403).json({ success: false, message: "Access denied" });
    }
    res.json({ success: true, data: row });
  } catch (error) {
    next(error);
  }
};

// GET /api/invoices/:id/pdf
exports.downloadInvoicePdf = async (req, res, next) => {
  try {
    const row = await loadInvoiceDetail(req.params.id);
    if (!row) return res.status(404).json({ success: false, message: "Invoice not found" });
    if (req.user.role !== "admin" && row.customer_id !== req.userId) {
      return res.status(403).json({ success: false, message: "Access denied" });
    }

    const booking = row.booking;
    const quote = booking?.quote || null;
    const transportRequest = quote?.transport_request || null;
    const payments = booking?.payments || [];

    const pdf = await buildInvoicePdf({
      invoice: row.toJSON ? row.toJSON() : row,
      customer: row.customer,
      booking,
      quote,
      transportRequest,
      payments,
    });

    const filename = `${row.invoice_number || "invoice"}.pdf`.replace(/[^\w.-]+/g, "_");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Length", pdf.length);
    res.setHeader("Cache-Control", "private, no-store");
    return res.send(pdf);
  } catch (error) {
    next(error);
  }
};
