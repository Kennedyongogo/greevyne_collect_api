/**
 * Invoices with VAT and KRA eTIMS submission.
 * eTIMS runs in simulated mode unless ETIMS_BASE_URL and ETIMS_TOKEN are set.
 * The live submission path is not implemented yet, so configured-but-unbuilt
 * calls are recorded as "failed" rather than reported as submitted.
 */
const crypto = require("crypto");
const { Invoice, User } = require("../models");
const { splitVat } = require("./policy");

function invoiceNumber() {
  const year = new Date().getFullYear();
  return `LI-${year}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

function etimsConfigured() {
  return Boolean(process.env.ETIMS_BASE_URL && process.env.ETIMS_TOKEN);
}

async function submitToEtims(invoice, customer) {
  if (!etimsConfigured()) {
    return {
      etims_status: "simulated",
      etims_reference: `SIM-${invoice.invoice_number}`,
    };
  }
  console.warn("eTIMS live submission is not implemented yet; invoice recorded as failed");
  return { etims_status: "failed", etims_reference: null, customer_pin: customer?.kra_pin || null };
}

/** Creates the invoice for a paid booking. Idempotent per booking. */
async function issueInvoice(booking, { transaction } = {}) {
  const existing = await Invoice.findOne({ where: { booking_id: booking.id }, transaction });
  if (existing) return existing;

  const split = splitVat(booking.total_amount);
  const customer = await User.findByPk(booking.customer_id, {
    attributes: ["id", "full_name", "kra_pin"],
    transaction,
  });

  const draft = await Invoice.create(
    {
      booking_id: booking.id,
      customer_id: booking.customer_id,
      invoice_number: invoiceNumber(),
      subtotal: split.subtotal,
      vat_rate: split.vat_rate,
      vat_amount: split.vat_amount,
      total: split.total,
      currency: booking.currency || "KES",
      status: "issued",
      issued_at: new Date(),
      payload_json: {
        customer_name: customer?.full_name || null,
        customer_kra_pin: customer?.kra_pin || null,
        booking_number: booking.booking_number,
      },
    },
    { transaction }
  );

  const etims = await submitToEtims(draft, customer);
  const qrPayload = Buffer.from(
    JSON.stringify({
      inv: draft.invoice_number,
      total: split.total,
      vat: split.vat_amount,
      date: new Date().toISOString().slice(0, 10),
    })
  ).toString("base64");

  await draft.update(
    {
      etims_status: etims.etims_status,
      etims_reference: etims.etims_reference,
      etims_qr_payload: qrPayload,
    },
    { transaction }
  );
  return draft;
}

module.exports = { issueInvoice, etimsConfigured };
