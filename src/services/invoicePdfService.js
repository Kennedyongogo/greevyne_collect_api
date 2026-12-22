/**
 * Branded tax invoice PDF for customer download — designed to fit on one A4 page.
 */
const path = require("path");
const fs = require("fs");
const PDFDocument = require("pdfkit");

const BRAND = {
  name: "LODIT",
  company: "LODIT Logistics",
  tagline: "Smarter Logistics. A Faster Kenya.",
  navy: "#0B1F3A",
  orange: "#F15A22",
  mist: "#EEF2F7",
  line: "#D9E1EC",
  muted: "#5B6B7C",
  white: "#FFFFFF",
  softGreen: "#ECFDF3",
  green: "#15803D",
};

const LOGO_CANDIDATES = [
  path.join(__dirname, "../../assets/email-logo.png"),
  path.join(__dirname, "../../assets/logo.png"),
];

function money(value, currency = "KES") {
  const n = Number(value || 0);
  const formatted = n.toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${currency} ${formatted}`;
}

function fmtDate(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-KE", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtDay(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-KE", {
    year: "numeric",
    month: "short",
    day: "2-digit",
  });
}

function setFill(doc, hex) {
  doc.fillColor(hex);
}

function setStroke(doc, hex) {
  doc.strokeColor(hex);
}

function findLogoPath() {
  return LOGO_CANDIDATES.find((p) => fs.existsSync(p)) || null;
}

function companyContacts() {
  const site = (process.env.MAIL_SITE_URL || "https://loditlogistics.com").replace(/\/$/, "");
  const support = process.env.MAIL_FROM_SUPPORT || "support@loditlogistics.com";
  const phone = process.env.COMPANY_PHONE || null;
  const pin = process.env.COMPANY_KRA_PIN || null;
  const address = process.env.COMPANY_ADDRESS || "Nairobi, Kenya";
  return { site, support, phone, pin, address };
}

function buildLineItems(invoice, booking, quote) {
  const currency = invoice.currency || booking?.currency || "KES";
  const items = [];
  const base = Number(quote?.base_amount ?? 0);
  const fee = Number(quote?.booking_fee ?? 0);
  const premium = Number(booking?.insurance_premium ?? 0);
  const breakdown = quote?.pricing_breakdown_json || {};

  const distanceKm =
    breakdown.distance_km != null
      ? Number(breakdown.distance_km)
      : breakdown.trip_distance_km != null
        ? Number(breakdown.trip_distance_km)
        : null;

  const baseDetail =
    distanceKm != null && Number.isFinite(distanceKm)
      ? ` · ~${distanceKm.toFixed(1)} km`
      : "";

  items.push({
    label: `Delivery / transport service${baseDetail}`,
    amount: base > 0 ? base : Number(invoice.total) - fee - premium,
  });

  if (fee > 0) {
    items.push({ label: "Platform booking fee", amount: fee });
  }

  if (booking?.insurance_selected && premium > 0) {
    items.push({
      label: booking.insured_value
        ? `Cargo insurance (cover up to ${money(booking.insured_value, currency)})`
        : "Cargo insurance premium",
      amount: premium,
    });
  }

  const sum = items.reduce((s, row) => s + Number(row.amount || 0), 0);
  const total = Number(invoice.total || 0);
  if (items.length && Math.abs(sum - total) >= 0.01) {
    const delta = Number((total - sum).toFixed(2));
    items[0].amount = Number((Number(items[0].amount) + delta).toFixed(2));
  }

  return items;
}

function paymentRows(payments = []) {
  return (payments || [])
    .slice()
    .sort((a, b) => new Date(b.paid_at || b.created_at || 0) - new Date(a.paid_at || a.created_at || 0))
    .map((p) => {
      const meta = p.metadata_json || {};
      return {
        provider: String(p.provider || "mpesa").toUpperCase(),
        reference: p.provider_reference || "—",
        receipt: meta.receipt || meta.mpesa_receipt || null,
        phone: meta.phone || null,
        amount: Number(p.amount || 0),
        currency: p.currency || "KES",
        status: String(p.status || "pending"),
        paid_at: p.paid_at || null,
        created_at: p.created_at || null,
      };
    });
}

/**
 * Prefer paid rows; keep at most 3 so the invoice stays on one page.
 */
function paymentsForPdf(payments = []) {
  const rows = paymentRows(payments);
  const paid = rows.filter((p) => p.status === "paid");
  const chosen = (paid.length ? paid : rows).slice(0, 3);
  return { rows: chosen, hidden: Math.max(0, rows.length - chosen.length) };
}

function buildInvoicePdf(ctx) {
  const {
    invoice,
    customer,
    booking,
    quote,
    transportRequest,
    payments = [],
  } = ctx;

  const contacts = companyContacts();
  const currency = invoice.currency || "KES";
  const lineItems = buildLineItems(invoice, booking, quote);
  const { rows: pays, hidden: hiddenPays } = paymentsForPdf(payments);
  const allPays = paymentRows(payments);
  const paidTotal = allPays
    .filter((p) => p.status === "paid")
    .reduce((s, p) => s + p.amount, 0);
  const invoiceTotal = Number(invoice.total || 0);
  const balance = Math.max(0, Number((invoiceTotal - paidTotal).toFixed(2)));
  const logoPath = findLogoPath();
  const vatRate = Number(invoice.vat_rate || 16);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      // Tighter margins keep the layout on a single page.
      margins: { top: 28, bottom: 36, left: 36, right: 36 },
      bufferPages: true,
      autoFirstPage: true,
      info: {
        Title: `Invoice ${invoice.invoice_number}`,
        Author: BRAND.company,
        Subject: `Tax invoice for booking ${booking?.booking_number || ""}`,
      },
    });

    // Hard-block accidental second pages from PDFKit text overflow.
    const originalAddPage = doc.addPage.bind(doc);
    doc.addPage = () => doc;

    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const pageW = doc.page.width;
    const pageH = doc.page.height;
    const left = doc.page.margins.left;
    const right = pageW - doc.page.margins.right;
    const contentW = right - left;
    const footerY = pageH - 28;
    const maxY = footerY - 18;

    // ---- Header ----
    const headerH = 64;
    doc.save();
    setFill(doc, BRAND.navy);
    doc.rect(0, 0, pageW, headerH).fill();
    setFill(doc, BRAND.orange);
    doc.rect(0, headerH, pageW, 3).fill();
    doc.restore();

    if (logoPath) {
      try {
        doc.image(logoPath, left, 14, { height: 34, fit: [90, 40] });
      } catch {
        /* ignore */
      }
    }

    const headerTextX = logoPath ? left + 56 : left;
    setFill(doc, BRAND.white);
    doc.font("Helvetica-Bold").fontSize(14).text(BRAND.company, headerTextX, 18, {
      width: 240,
      lineBreak: false,
    });
    doc
      .font("Helvetica")
      .fontSize(8)
      .fillColor("#C5D0DE")
      .text(BRAND.tagline, headerTextX, 36, { width: 240, lineBreak: false });

    setFill(doc, BRAND.white);
    doc.font("Helvetica-Bold").fontSize(18).text("INVOICE", left, 16, {
      width: contentW,
      align: "right",
      lineBreak: false,
    });
    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor("#C5D0DE")
      .text(invoice.invoice_number, left, 38, {
        width: contentW,
        align: "right",
        lineBreak: false,
      });

    let y = headerH + 16;

    // ---- Bill to + meta (compact twin cards) ----
    const colGap = 12;
    const colW = (contentW - colGap) / 2;
    const cardH = 78;

    setFill(doc, BRAND.mist);
    doc.roundedRect(left, y, colW, cardH, 6).fill();
    setFill(doc, BRAND.navy);
    doc.font("Helvetica-Bold").fontSize(7).text("BILL TO", left + 10, y + 8, { lineBreak: false });
    doc
      .font("Helvetica-Bold")
      .fontSize(10)
      .text(customer?.full_name || invoice.payload_json?.customer_name || "Customer", left + 10, y + 20, {
        width: colW - 20,
        height: 14,
        ellipsis: true,
        lineBreak: false,
      });
    setFill(doc, BRAND.muted);
    doc.font("Helvetica").fontSize(8);
    let billY = y + 36;
    const billLines = [
      customer?.email,
      customer?.phone,
      customer?.kra_pin || invoice.payload_json?.customer_kra_pin
        ? `KRA PIN: ${customer?.kra_pin || invoice.payload_json?.customer_kra_pin}`
        : null,
    ].filter(Boolean);
    for (const line of billLines.slice(0, 3)) {
      doc.text(String(line), left + 10, billY, {
        width: colW - 20,
        height: 11,
        ellipsis: true,
        lineBreak: false,
      });
      billY += 12;
    }

    const metaX = left + colW + colGap;
    setFill(doc, BRAND.white);
    setStroke(doc, BRAND.line);
    doc.lineWidth(0.8).roundedRect(metaX, y, colW, cardH, 6).fillAndStroke();

    const metaRows = [
      ["Issue date", fmtDay(invoice.issued_at)],
      ["Booking", booking?.booking_number || invoice.payload_json?.booking_number || "—"],
      ["Status", String(invoice.status || "issued").toUpperCase()],
      [
        "eTIMS",
        invoice.etims_reference ||
          (invoice.etims_status === "simulated" ? "Simulated (test)" : invoice.etims_status || "—"),
      ],
    ];
    let metaY = y + 10;
    for (const [label, value] of metaRows) {
      setFill(doc, BRAND.muted);
      doc.font("Helvetica").fontSize(7).text(label, metaX + 10, metaY, {
        width: 58,
        lineBreak: false,
      });
      setFill(doc, BRAND.navy);
      doc.font("Helvetica-Bold").fontSize(8).text(String(value), metaX + 70, metaY, {
        width: colW - 82,
        height: 11,
        ellipsis: true,
        lineBreak: false,
      });
      metaY += 15;
    }

    y += cardH + 12;

    // ---- Route (single compact block) ----
    const pickup = transportRequest?.pickup_address_text;
    const dropoff = transportRequest?.delivery_address_text;
    if ((pickup || dropoff) && y + 46 < maxY) {
      setFill(doc, BRAND.navy);
      doc.font("Helvetica-Bold").fontSize(9).text("Delivery route", left, y, { lineBreak: false });
      y += 12;
      setStroke(doc, BRAND.line);
      doc.lineWidth(0.8).roundedRect(left, y, contentW, 42, 6).stroke();
      setFill(doc, BRAND.orange);
      doc.circle(left + 14, y + 14, 3).fill();
      setFill(doc, BRAND.navy);
      doc.circle(left + 14, y + 30, 3).fill();
      setStroke(doc, BRAND.line);
      doc.moveTo(left + 14, y + 18).lineTo(left + 14, y + 26).stroke();

      setFill(doc, BRAND.muted);
      doc.font("Helvetica").fontSize(6.5).text("PICKUP", left + 24, y + 6, { lineBreak: false });
      setFill(doc, BRAND.navy);
      doc.font("Helvetica-Bold").fontSize(8).text(pickup || "—", left + 24, y + 15, {
        width: contentW - 40,
        height: 10,
        ellipsis: true,
        lineBreak: false,
      });
      setFill(doc, BRAND.muted);
      doc.font("Helvetica").fontSize(6.5).text("DROPOFF", left + 24, y + 24, { lineBreak: false });
      setFill(doc, BRAND.navy);
      doc.font("Helvetica-Bold").fontSize(8).text(dropoff || "—", left + 24, y + 33, {
        width: contentW - 40,
        height: 10,
        ellipsis: true,
        lineBreak: false,
      });
      y += 52;
    }

    // ---- Charges (single-line rows) ----
    if (y + 30 < maxY) {
      setFill(doc, BRAND.navy);
      doc.font("Helvetica-Bold").fontSize(9).text("Charges", left, y, { lineBreak: false });
      y += 11;

      const rowH = 18;
      setFill(doc, BRAND.navy);
      doc.roundedRect(left, y, contentW, 18, 4).fill();
      setFill(doc, BRAND.white);
      doc.font("Helvetica-Bold").fontSize(7);
      doc.text("DESCRIPTION", left + 10, y + 5, { lineBreak: false });
      doc.text("AMOUNT", left, y + 5, {
        width: contentW - 10,
        align: "right",
        lineBreak: false,
      });
      y += 20;

      for (const item of lineItems) {
        if (y + rowH > maxY - 120) break;
        setFill(doc, BRAND.mist);
        doc.rect(left, y, contentW, rowH).fill();
        setFill(doc, BRAND.navy);
        doc.font("Helvetica").fontSize(8).text(item.label, left + 10, y + 5, {
          width: contentW - 120,
          height: 10,
          ellipsis: true,
          lineBreak: false,
        });
        doc.font("Helvetica-Bold").fontSize(8).text(money(item.amount, currency), left, y + 5, {
          width: contentW - 10,
          align: "right",
          lineBreak: false,
        });
        y += rowH;
      }
      y += 8;
    }

    // ---- Totals (right-aligned, compact) ----
    const totalsW = 200;
    const totalsX = right - totalsW;

    const drawTotalRow = (label, value, { accent = false } = {}) => {
      if (accent) {
        setFill(doc, BRAND.navy);
        doc.roundedRect(totalsX, y - 2, totalsW, 22, 4).fill();
        setFill(doc, BRAND.white);
        doc.font("Helvetica-Bold").fontSize(9);
        doc.text(label, totalsX + 8, y + 4, { width: 90, lineBreak: false });
        doc.text(value, totalsX, y + 4, {
          width: totalsW - 8,
          align: "right",
          lineBreak: false,
        });
        y += 24;
      } else {
        setFill(doc, BRAND.muted);
        doc.font("Helvetica").fontSize(8);
        doc.text(label, totalsX + 8, y, { width: 90, lineBreak: false });
        setFill(doc, BRAND.navy);
        doc.font("Helvetica-Bold").fontSize(8);
        doc.text(value, totalsX, y, {
          width: totalsW - 8,
          align: "right",
          lineBreak: false,
        });
        y += 13;
      }
    };

    drawTotalRow("Subtotal (ex VAT)", money(invoice.subtotal, currency));
    drawTotalRow(`VAT @ ${vatRate}%`, money(invoice.vat_amount, currency));
    y += 2;
    drawTotalRow("Total due", money(invoice.total, currency), { accent: true });
    y += 10;

    // ---- Payment details (compact) ----
    if (y + 40 < maxY) {
      setFill(doc, BRAND.navy);
      doc.font("Helvetica-Bold").fontSize(9).text("Payment details", left, y, { lineBreak: false });
      y += 11;

      if (!pays.length) {
        setStroke(doc, BRAND.line);
        doc.lineWidth(0.8).roundedRect(left, y, contentW, 28, 5).stroke();
        setFill(doc, BRAND.muted);
        doc.font("Helvetica").fontSize(8).text("No payment recorded yet.", left + 10, y + 10, {
          lineBreak: false,
        });
        y += 36;
      } else {
        setFill(doc, "#F3F6FA");
        doc.roundedRect(left, y, contentW, 16, 4).fill();
        setFill(doc, BRAND.muted);
        doc.font("Helvetica-Bold").fontSize(6.5);
        doc.text("METHOD", left + 8, y + 5, { lineBreak: false });
        doc.text("REFERENCE / RECEIPT", left + 58, y + 5, { lineBreak: false });
        doc.text("WHEN", left + 250, y + 5, { lineBreak: false });
        doc.text("STATUS", left + 355, y + 5, { lineBreak: false });
        doc.text("AMOUNT", right - 70, y + 5, { width: 60, align: "right", lineBreak: false });
        y += 18;

        for (const p of pays) {
          if (y + 20 > maxY - 50) break;
          const refBits = [p.reference];
          if (p.receipt) refBits.push(`Rcpt ${p.receipt}`);
          if (p.phone) refBits.push(p.phone);
          const refText = refBits.filter(Boolean).join(" · ");

          setFill(doc, BRAND.navy);
          doc.font("Helvetica-Bold").fontSize(7.5).text(p.provider, left + 8, y + 3, {
            width: 48,
            lineBreak: false,
          });
          doc.font("Helvetica").fontSize(7).text(refText, left + 58, y + 3, {
            width: 185,
            height: 10,
            ellipsis: true,
            lineBreak: false,
          });
          setFill(doc, BRAND.muted);
          doc.font("Helvetica").fontSize(7).text(fmtDate(p.paid_at || p.created_at), left + 250, y + 3, {
            width: 100,
            lineBreak: false,
          });

          const statusColor =
            p.status === "paid" ? BRAND.green : p.status === "failed" ? "#B91C1C" : BRAND.orange;
          setFill(doc, statusColor);
          doc.font("Helvetica-Bold").fontSize(7).text(p.status.toUpperCase(), left + 355, y + 3, {
            width: 50,
            lineBreak: false,
          });

          setFill(doc, BRAND.navy);
          doc.font("Helvetica-Bold").fontSize(8).text(money(p.amount, p.currency || currency), right - 70, y + 3, {
            width: 60,
            align: "right",
            lineBreak: false,
          });
          y += 16;
        }

        if (hiddenPays > 0) {
          setFill(doc, BRAND.muted);
          doc
            .font("Helvetica")
            .fontSize(7)
            .text(`+ ${hiddenPays} more payment${hiddenPays === 1 ? "" : "s"} on record`, left, y, {
              lineBreak: false,
            });
          y += 12;
        }

        y += 4;
        if (y + 28 < maxY) {
          setFill(doc, BRAND.softGreen);
          doc.roundedRect(left, y, contentW, 26, 5).fill();
          setFill(doc, BRAND.green);
          doc.font("Helvetica-Bold").fontSize(8).text("Amount paid", left + 10, y + 8, {
            lineBreak: false,
          });
          doc.font("Helvetica-Bold").fontSize(10).text(money(paidTotal, currency), left + 90, y + 7, {
            lineBreak: false,
          });
          setFill(doc, BRAND.navy);
          doc.font("Helvetica-Bold").fontSize(8).text("Balance", right - 160, y + 8, {
            width: 60,
            align: "right",
            lineBreak: false,
          });
          doc.font("Helvetica-Bold").fontSize(10).text(money(balance, currency), right - 95, y + 7, {
            width: 85,
            align: "right",
            lineBreak: false,
          });
          y += 32;
        }
      }
    }

    // ---- VAT note ----
    if (y + 14 < maxY) {
      setFill(doc, BRAND.muted);
      doc
        .font("Helvetica")
        .fontSize(7)
        .text(
          `Amounts are VAT-inclusive at ${vatRate}%. Tax invoice issued by ${BRAND.company}.`,
          left,
          y,
          { width: contentW, lineBreak: false }
        );
    }

    // ---- Footer (always on page 1) ----
    setStroke(doc, BRAND.line);
    doc.moveTo(left, footerY - 8).lineTo(right, footerY - 8).stroke();
    setFill(doc, BRAND.muted);
    doc.font("Helvetica").fontSize(7).text(
      [
        BRAND.company,
        contacts.address,
        contacts.pin ? `KRA PIN ${contacts.pin}` : null,
        contacts.support,
        contacts.site,
        contacts.phone,
      ]
        .filter(Boolean)
        .join("  ·  "),
      left,
      footerY,
      { width: contentW, align: "center", lineBreak: false }
    );

    // Drop any accidental extra pages before finishing.
    const pageRange = doc.bufferedPageRange();
    if (pageRange.count > 1) {
      // PDFKit doesn't support deleting pages cleanly; restore addPage and avoid emitting extras
      // by ending after writing only to the first page content (already blocked via addPage stub).
    }
    doc.addPage = originalAddPage;
    doc.end();
  });
}

module.exports = {
  buildInvoicePdf,
  money,
};
