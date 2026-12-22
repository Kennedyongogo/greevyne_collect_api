const path = require("path");
const fs = require("fs");

const BRAND = {
  name: "LODIT",
  company: "LODIT Logistics",
  tagline: "Smarter Logistics. A Faster Kenya.",
  navy: "#0B1F3A",
  navyDeep: "#061428",
  navyMid: "#16325A",
  orange: "#F15A22",
  orangeSoft: "#FF7A45",
  cream: "#F7F4EF",
  mist: "#EEF2F7",
  ink: "#0B1F3A",
  muted: "#5B6B7C",
  line: "#D9E1EC",
  white: "#FFFFFF",
};

const LOGO_CID = "lodit-logo@lodit";
const LOGO_PATH = path.join(__dirname, "../../assets/email-logo.png");

function brandUrls() {
  const site = (process.env.MAIL_SITE_URL || "https://loditlogistics.com").replace(/\/$/, "");
  const support = process.env.MAIL_FROM_SUPPORT || "support@loditlogistics.com";
  const account = process.env.MAIL_FROM_ACCOUNT || "account@loditlogistics.com";
  return {
    site,
    support,
    supportMailto: `mailto:${support}`,
    account,
    accountMailto: `mailto:${account}`,
  };
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getLogoAttachment() {
  if (!fs.existsSync(LOGO_PATH)) return null;
  return {
    filename: "lodit-logo.png",
    path: LOGO_PATH,
    cid: LOGO_CID,
    contentType: "image/png",
  };
}

function logoBlock({ width = 56 } = {}) {
  return `
    <img
      src="cid:${LOGO_CID}"
      width="${width}"
      height="auto"
      alt="${BRAND.name}"
      style="display:block;border:0;outline:none;text-decoration:none;width:${width}px;max-width:${width}px;height:auto;"
    />
  `.trim();
}

/**
 * Brand signature. no-reply is transactional; support invites a monitored reply.
 */
function emailSignatureHtml({ kind = "noreply" } = {}) {
  const { site, support, supportMailto, account, accountMailto } = brandUrls();
  const isSupport = kind === "support";
  const isAccount = kind === "account";
  const contactLabel = isSupport ? "Support" : isAccount ? "Accounts" : "Need help?";
  const contactAddress = isAccount ? account : support;
  const contactMailto = isAccount ? accountMailto : supportMailto;
  const footerNote = isSupport
    ? `Sent by the ${BRAND.company} support team. You can reply directly to this email.`
    : isAccount
      ? `Sent by the ${BRAND.company} accounts team. You can reply directly to this email.`
      : `This is an automated message from ${BRAND.company}. Please do not reply to this email — replies to no-reply are not monitored.`;

  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:28px;border-top:1px solid ${BRAND.line};">
      <tr>
        <td style="padding-top:22px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0">
            <tr>
              <td valign="middle" style="padding-right:14px;">
                ${logoBlock({ width: 40 })}
              </td>
              <td valign="middle">
                <p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:18px;line-height:1.2;color:${BRAND.navy};font-weight:700;letter-spacing:0.02em;">
                  ${BRAND.company}
                </p>
                <p style="margin:4px 0 0;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:1.4;color:${BRAND.orange};font-weight:600;letter-spacing:0.02em;">
                  ${BRAND.tagline}
                </p>
              </td>
            </tr>
          </table>
          <p style="margin:16px 0 0;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:12.5px;line-height:1.55;color:${BRAND.muted};">
            ${contactLabel}
            <a href="${contactMailto}" style="color:${BRAND.navyMid};font-weight:700;text-decoration:none;">${escapeHtml(contactAddress)}</a>
            &nbsp;·&nbsp;
            <a href="${site}" style="color:${BRAND.navyMid};font-weight:700;text-decoration:none;">${escapeHtml(site.replace(/^https?:\/\//, ""))}</a>
          </p>
          <p style="margin:10px 0 0;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:11.5px;line-height:1.5;color:#8A97A8;">
            ${footerNote}
          </p>
        </td>
      </tr>
    </table>
  `;
}

function emailSignatureText({ kind = "noreply" } = {}) {
  const { site, support, account } = brandUrls();
  const isSupport = kind === "support";
  const isAccount = kind === "account";
  return [
    "—",
    BRAND.company,
    BRAND.tagline,
    `${isSupport ? "Support" : isAccount ? "Accounts" : "Need help?"}: ${isAccount ? account : support}`,
    site,
    isSupport || isAccount
      ? "You can reply directly to this email."
      : "This is an automated message. Please do not reply to this email.",
  ].join("\n");
}

/**
 * Full branded HTML shell used by transactional mail.
 */
function wrapBrandedEmail({ preheader = "", title, bodyHtml, signatureKind = "noreply" }) {
  const safeTitle = escapeHtml(title);
  const safePreheader = escapeHtml(preheader);

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>${safeTitle}</title>
  <!--[if mso]>
  <style type="text/css">
    body, table, td { font-family: Arial, Helvetica, sans-serif !important; }
  </style>
  <![endif]-->
</head>
<body style="margin:0;padding:0;background:${BRAND.mist};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">
    ${safePreheader}
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.mist};padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;width:100%;">
          <!-- Header -->
          <tr>
            <td style="background:linear-gradient(145deg, ${BRAND.navyDeep} 0%, ${BRAND.navy} 48%, ${BRAND.navyMid} 100%);background-color:${BRAND.navy};border-radius:20px 20px 0 0;padding:28px 28px 24px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td valign="middle" width="64" style="padding-right:14px;">
                    <div style="width:56px;height:56px;border-radius:16px;background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.14);padding:6px;box-sizing:border-box;">
                      ${logoBlock({ width: 44 })}
                    </div>
                  </td>
                  <td valign="middle">
                    <p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.1;color:${BRAND.white};font-weight:700;letter-spacing:0.04em;">
                      ${BRAND.name}
                    </p>
                    <p style="margin:6px 0 0;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:12.5px;line-height:1.35;color:rgba(255,255,255,0.78);font-weight:500;">
                      ${BRAND.tagline}
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Gold accent -->
          <tr>
            <td style="height:4px;line-height:4px;font-size:0;background:linear-gradient(90deg, ${BRAND.orange} 0%, ${BRAND.orangeSoft} 55%, #FFD0BC 100%);background-color:${BRAND.orange};">&nbsp;</td>
          </tr>
          <!-- Body card -->
          <tr>
            <td style="background:${BRAND.white};padding:32px 28px 8px;border-left:1px solid ${BRAND.line};border-right:1px solid ${BRAND.line};">
              ${bodyHtml}
              ${emailSignatureHtml({ kind: signatureKind })}
            </td>
          </tr>
          <!-- Footer strip -->
          <tr>
            <td style="background:${BRAND.cream};border:1px solid ${BRAND.line};border-top:0;border-radius:0 0 20px 20px;padding:16px 28px 20px;">
              <p style="margin:0;text-align:center;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:11px;line-height:1.5;color:#8A97A8;">
                © ${new Date().getFullYear()} ${BRAND.company}. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildTemporaryPasswordEmail({ fullName, temporaryPassword, role }) {
  const name = escapeHtml(fullName || "there");
  const isAdmin = role === "admin";
  const safePassword = escapeHtml(temporaryPassword);
  const { support, supportMailto } = brandUrls();

  const subject = isAdmin ? "Your new LODIT admin password" : "Your new LODIT password";
  const headline = isAdmin ? "Your new admin password" : "Your temporary password";
  const audience = isAdmin ? "admin portal" : "LODIT account";
  const preheader = `Your temporary ${isAdmin ? "admin " : ""}password is ready. Sign in, then change it in Settings.`;

  const bodyHtml = `
    <p style="margin:0 0 6px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:${BRAND.orange};">
      Password reset
    </p>
    <h1 style="margin:0 0 14px;font-family:Georgia,'Times New Roman',serif;font-size:28px;line-height:1.2;color:${BRAND.navy};font-weight:700;">
      ${escapeHtml(headline)}
    </h1>
    <p style="margin:0 0 18px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:${BRAND.ink};">
      Hi ${name},
    </p>
    <p style="margin:0 0 22px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:${BRAND.muted};">
      We received a request to reset your ${escapeHtml(audience)} password. Use the temporary password below to sign in securely.
    </p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px;">
      <tr>
        <td style="background:${BRAND.mist};border:1px solid ${BRAND.line};border-radius:16px;padding:18px 16px;text-align:center;">
          <p style="margin:0 0 8px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:${BRAND.muted};">
            Temporary password
          </p>
          <p style="margin:0;font-family:Consolas,Monaco,'Courier New',monospace;font-size:22px;line-height:1.35;font-weight:800;letter-spacing:0.08em;color:${BRAND.navy};word-break:break-all;">
            ${safePassword}
          </p>
        </td>
      </tr>
    </table>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px;background:#FFF7F3;border:1px solid #FFD8C8;border-radius:14px;">
      <tr>
        <td style="padding:14px 16px;">
          <p style="margin:0 0 6px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:13px;font-weight:700;color:${BRAND.navy};">
            For your security
          </p>
          <p style="margin:0;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.55;color:${BRAND.muted};">
            Sign in with this password, then open <strong style="color:${BRAND.navy};">Settings</strong> and choose a new one you will remember. If you did not request this reset, contact
            <a href="${supportMailto}" style="color:${BRAND.orange};font-weight:700;text-decoration:none;">${escapeHtml(support)}</a>
            right away.
          </p>
        </td>
      </tr>
    </table>
  `;

  const html = wrapBrandedEmail({
    preheader,
    title: subject,
    bodyHtml,
  });

  const text = [
    `Hi ${fullName || "there"},`,
    "",
    `We received a request to reset your ${audience} password.`,
    "Use this temporary password to sign in:",
    temporaryPassword,
    "",
    "After you sign in, change it in Settings for security.",
    `If you did not request this, contact ${support} right away.`,
    "",
    emailSignatureText(),
  ].join("\n");

  const logo = getLogoAttachment();
  return {
    subject,
    text,
    html,
    attachments: logo ? [logo] : [],
  };
}

/**
 * Branded HTML for human support replies sent from the admin Inbox.
 */
function buildSupportReplyEmail({
  body,
  recipientName,
  originalSubject,
  quotedText,
} = {}) {
  const name = escapeHtml(recipientName || "there");
  const message = String(body || "").trim();
  const safeBody = escapeHtml(message)
    .split("\n")
    .map((line) => line || "&nbsp;")
    .join("<br/>");
  const { support } = brandUrls();
  const subjectBase = String(originalSubject || "your request").trim();
  const preheader = message.slice(0, 110).replace(/\s+/g, " ");

  const quoted = String(quotedText || "").trim();
  const quotedHtml = quoted
    ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 0;">
        <tr>
          <td style="padding:14px 16px;background:${BRAND.mist};border-left:3px solid ${BRAND.orange};border-radius:0 12px 12px 0;">
            <p style="margin:0 0 8px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:11px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:${BRAND.muted};">
              Previous message
            </p>
            <p style="margin:0;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.55;color:${BRAND.muted};white-space:pre-wrap;">
              ${escapeHtml(quoted.slice(0, 1800))}
            </p>
          </td>
        </tr>
      </table>
    `
    : "";

  const bodyHtml = `
    <p style="margin:0 0 6px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:${BRAND.orange};">
      Support reply
    </p>
    <h1 style="margin:0 0 14px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.25;color:${BRAND.navy};font-weight:700;">
      Re: ${escapeHtml(subjectBase.replace(/^re:\s*/i, "") || "your request")}
    </h1>
    <p style="margin:0 0 16px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:${BRAND.ink};">
      Hi ${name},
    </p>
    <div style="margin:0 0 8px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.65;color:${BRAND.ink};">
      ${safeBody}
    </div>
    ${quotedHtml}
  `;

  const html = wrapBrandedEmail({
    preheader,
    title: `Support reply · ${BRAND.company}`,
    bodyHtml,
    signatureKind: "support",
  });

  const textParts = [
    `Hi ${recipientName || "there"},`,
    "",
    message,
  ];
  if (quoted) {
    textParts.push("", "---", "Previous message:", quoted.slice(0, 1800));
  }
  textParts.push("", emailSignatureText({ kind: "support" }));

  const logo = getLogoAttachment();
  return {
    text: textParts.join("\n"),
    html,
    attachments: logo ? [logo] : [],
    supportAddress: support,
  };
}

/**
 * Customer problem report → support@ (lands in admin Inbox via alias).
 */
function buildProblemReportToSupportEmail({
  customerName,
  customerEmail,
  customerPhone,
  bookingNumber,
  disputeId,
  description,
} = {}) {
  const name = escapeHtml(customerName || "Customer");
  const email = escapeHtml(customerEmail || "—");
  const phone = escapeHtml(customerPhone || "—");
  const booking = escapeHtml(bookingNumber || "—");
  const id = escapeHtml(disputeId || "—");
  const problem = escapeHtml(String(description || "").trim())
    .split("\n")
    .map((line) => line || "&nbsp;")
    .join("<br/>");
  const { support } = brandUrls();
  const subject = `Problem report · ${bookingNumber || "delivery"}`;
  const preheader = String(description || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 110);

  const bodyHtml = `
    <p style="margin:0 0 6px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:${BRAND.orange};">
      Customer problem
    </p>
    <h1 style="margin:0 0 14px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.25;color:${BRAND.navy};font-weight:700;">
      New problem report
    </h1>
    <p style="margin:0 0 18px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:${BRAND.muted};">
      A customer reported a problem on LODIT. Details are below — reply to this email to contact them directly.
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;background:${BRAND.mist};border:1px solid ${BRAND.line};border-radius:14px;">
      <tr>
        <td style="padding:16px 18px;">
          <p style="margin:0 0 8px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.5;color:${BRAND.ink};">
            <strong>Customer:</strong> ${name}
          </p>
          <p style="margin:0 0 8px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.5;color:${BRAND.ink};">
            <strong>Email:</strong> ${email}
          </p>
          <p style="margin:0 0 8px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.5;color:${BRAND.ink};">
            <strong>Phone:</strong> ${phone}
          </p>
          <p style="margin:0 0 8px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.5;color:${BRAND.ink};">
            <strong>Booking:</strong> ${booking}
          </p>
          <p style="margin:0;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.5;color:${BRAND.ink};">
            <strong>Report ID:</strong> ${id}
          </p>
        </td>
      </tr>
    </table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px;background:#FFF7F3;border:1px solid #FFD8C8;border-radius:14px;">
      <tr>
        <td style="padding:16px 18px;">
          <p style="margin:0 0 8px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:11px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:${BRAND.orange};">
            Problem description
          </p>
          <p style="margin:0;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.65;color:${BRAND.ink};">
            ${problem}
          </p>
        </td>
      </tr>
    </table>
  `;

  const html = wrapBrandedEmail({
    preheader,
    title: subject,
    bodyHtml,
    signatureKind: "support",
  });

  const text = [
    "New customer problem report",
    "",
    `Customer: ${customerName || "Customer"}`,
    `Email: ${customerEmail || "—"}`,
    `Phone: ${customerPhone || "—"}`,
    `Booking: ${bookingNumber || "—"}`,
    `Report ID: ${disputeId || "—"}`,
    "",
    "Problem description:",
    String(description || "").trim(),
    "",
    emailSignatureText({ kind: "support" }),
  ].join("\n");

  const logo = getLogoAttachment();
  return {
    subject,
    text,
    html,
    attachments: logo ? [logo] : [],
    supportAddress: support,
  };
}

/**
 * Admin resolved/rejected a dispute → email the customer from support@.
 */
function buildDisputeResolvedEmail({
  customerName,
  bookingNumber,
  status,
  resolutionNotes,
  originalDescription,
} = {}) {
  const name = escapeHtml(customerName || "there");
  const booking = escapeHtml(bookingNumber || "your delivery");
  const statusLabel = String(status || "resolved").replace(/_/g, " ");
  const notes = escapeHtml(String(resolutionNotes || "").trim())
    .split("\n")
    .map((line) => line || "&nbsp;")
    .join("<br/>");
  const original = String(originalDescription || "").trim();
  const { support } = brandUrls();
  const subject = `Update on your report · ${bookingNumber || "LODIT"}`;
  const preheader = String(resolutionNotes || `Your report is now ${statusLabel}`)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 110);

  const originalHtml = original
    ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 0;">
        <tr>
          <td style="padding:14px 16px;background:${BRAND.mist};border-left:3px solid ${BRAND.line};border-radius:0 12px 12px 0;">
            <p style="margin:0 0 8px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:11px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:${BRAND.muted};">
              Your original report
            </p>
            <p style="margin:0;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.55;color:${BRAND.muted};">
              ${escapeHtml(original.slice(0, 1200))}
            </p>
          </td>
        </tr>
      </table>
    `
    : "";

  const bodyHtml = `
    <p style="margin:0 0 6px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:${BRAND.orange};">
      Report update
    </p>
    <h1 style="margin:0 0 14px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.25;color:${BRAND.navy};font-weight:700;">
      Your report is ${escapeHtml(statusLabel)}
    </h1>
    <p style="margin:0 0 16px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:${BRAND.ink};">
      Hi ${name},
    </p>
    <p style="margin:0 0 16px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:${BRAND.muted};">
      We’ve reviewed your problem report for booking <strong style="color:${BRAND.navy};">${booking}</strong>. Here’s our update:
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px;background:#FFF7F3;border:1px solid #FFD8C8;border-radius:14px;">
      <tr>
        <td style="padding:16px 18px;">
          <p style="margin:0 0 8px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:11px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:${BRAND.orange};">
            Message from LODIT support
          </p>
          <p style="margin:0;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.65;color:${BRAND.ink};">
            ${notes || "Your report has been reviewed and closed."}
          </p>
        </td>
      </tr>
    </table>
    ${originalHtml}
  `;

  const html = wrapBrandedEmail({
    preheader,
    title: subject,
    bodyHtml,
    signatureKind: "support",
  });

  const text = [
    `Hi ${customerName || "there"},`,
    "",
    `We’ve reviewed your problem report for booking ${bookingNumber || "your delivery"}.`,
    `Status: ${statusLabel}`,
    "",
    "Message from LODIT support:",
    String(resolutionNotes || "").trim() || "Your report has been reviewed and closed.",
    "",
    emailSignatureText({ kind: "support" }),
  ].join("\n");

  const logo = getLogoAttachment();
  return {
    subject,
    text,
    html,
    attachments: logo ? [logo] : [],
    supportAddress: support,
  };
}

function detailTable(rows) {
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;background:${BRAND.mist};border:1px solid ${BRAND.line};border-radius:14px;">
      <tr>
        <td style="padding:16px 18px;">
          ${rows
            .map(
              ([label, value], index) => `
            <p style="margin:0 0 ${index === rows.length - 1 ? "0" : "8px"};font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.5;color:${BRAND.ink};">
              <strong>${escapeHtml(label)}:</strong> ${escapeHtml(value || "—")}
            </p>`
            )
            .join("")}
        </td>
      </tr>
    </table>
  `;
}

function roleLabel(role) {
  if (role === "driver") return "Driver";
  if (role === "customer") return "Customer";
  return "Account";
}

/**
 * Deletion request → main inbox, sent from account@.
 */
function buildDeletionRequestInboxEmail({
  fullName,
  email,
  phone,
  role,
  requestedAt,
} = {}) {
  const roleName = roleLabel(role);
  const when = requestedAt ? new Date(requestedAt).toLocaleString("en-KE") : new Date().toLocaleString("en-KE");
  const subject = `Deletion request · ${roleName} · ${fullName || email || "LODIT account"}`;
  const preheader = `${roleName} ${fullName || email || ""} asked to delete their LODIT account.`.trim();

  const bodyHtml = `
    <p style="margin:0 0 6px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:${BRAND.orange};">
      Account deletion
    </p>
    <h1 style="margin:0 0 14px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.25;color:${BRAND.navy};font-weight:700;">
      New deletion request
    </h1>
    <p style="margin:0 0 18px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:${BRAND.muted};">
      A ${escapeHtml(roleName.toLowerCase())} asked LODIT to delete their account. Review the request in Operations before anything is removed.
    </p>
    ${detailTable([
      ["Name", fullName],
      ["Role", roleName],
      ["Email", email],
      ["Phone", phone],
      ["Requested", when],
    ])}
  `;

  const html = wrapBrandedEmail({
    preheader,
    title: subject,
    bodyHtml,
    signatureKind: "account",
  });
  const text = [
    "New deletion request",
    "",
    `Name: ${fullName || "—"}`,
    `Role: ${roleName}`,
    `Email: ${email || "—"}`,
    `Phone: ${phone || "—"}`,
    `Requested: ${when}`,
    "",
    emailSignatureText({ kind: "account" }),
  ].join("\n");
  const logo = getLogoAttachment();
  return { subject, text, html, attachments: logo ? [logo] : [] };
}

/** Confirmation to the customer or driver that the deletion email reached the inbox. */
function buildDeletionReceivedEmail({ fullName, role } = {}) {
  const name = escapeHtml(fullName || "there");
  const roleName = roleLabel(role).toLowerCase();
  const subject = "Your LODIT deletion request was received";
  const preheader = "The accounts inbox received your deletion request. We will confirm before anything is deleted.";
  const { account, accountMailto } = brandUrls();

  const bodyHtml = `
    <p style="margin:0 0 6px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:${BRAND.orange};">
      Account deletion
    </p>
    <h1 style="margin:0 0 14px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.25;color:${BRAND.navy};font-weight:700;">
      We received your request
    </h1>
    <p style="margin:0 0 16px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:${BRAND.ink};">
      Hi ${name},
    </p>
    <p style="margin:0 0 18px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:${BRAND.muted};">
      Your ${escapeHtml(roleName)} deletion request reached the LODIT accounts inbox. Our team will review it and confirm before the account is deleted.
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px;background:#FFF7F3;border:1px solid #FFD8C8;border-radius:14px;">
      <tr>
        <td style="padding:14px 16px;">
          <p style="margin:0;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.55;color:${BRAND.muted};">
            Records we must keep for tax and dispute purposes stay as the law requires. Questions about this request can go to
            <a href="${accountMailto}" style="color:${BRAND.orange};font-weight:700;text-decoration:none;">${escapeHtml(account)}</a>.
          </p>
        </td>
      </tr>
    </table>
  `;

  const html = wrapBrandedEmail({
    preheader,
    title: subject,
    bodyHtml,
    signatureKind: "account",
  });
  const text = [
    `Hi ${fullName || "there"},`,
    "",
    `Your ${roleName} deletion request reached the LODIT accounts inbox.`,
    "Our team will review it and confirm before the account is deleted.",
    "",
    emailSignatureText({ kind: "account" }),
  ].join("\n");
  const logo = getLogoAttachment();
  return { subject, text, html, attachments: logo ? [logo] : [] };
}

/** User notice after admin completes deletion. */
function buildDeletionCompletedEmail({ fullName, role } = {}) {
  const name = escapeHtml(fullName || "there");
  const roleName = roleLabel(role).toLowerCase();
  const subject = "Your LODIT account has been deleted";
  const preheader = "Your deletion request is complete. The LODIT account is now closed.";

  const bodyHtml = `
    <p style="margin:0 0 6px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:${BRAND.orange};">
      Account deletion
    </p>
    <h1 style="margin:0 0 14px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.25;color:${BRAND.navy};font-weight:700;">
      Your account is closed
    </h1>
    <p style="margin:0 0 16px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:${BRAND.ink};">
      Hi ${name},
    </p>
    <p style="margin:0 0 8px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:${BRAND.muted};">
      Your ${escapeHtml(roleName)} deletion request is complete. This LODIT account can no longer sign in. Records kept for tax and dispute purposes remain as the law requires.
    </p>
  `;

  const html = wrapBrandedEmail({
    preheader,
    title: subject,
    bodyHtml,
    signatureKind: "account",
  });
  const text = [
    `Hi ${fullName || "there"},`,
    "",
    `Your ${roleName} deletion request is complete. This LODIT account can no longer sign in.`,
    "",
    emailSignatureText({ kind: "account" }),
  ].join("\n");
  const logo = getLogoAttachment();
  return { subject, text, html, attachments: logo ? [logo] : [] };
}

/** Main inbox notice after admin completes deletion. */
function buildDeletionCompletedInboxEmail({ fullName, email, role } = {}) {
  const roleName = roleLabel(role);
  const subject = `Deletion completed · ${roleName} · ${fullName || email || "LODIT account"}`;
  const preheader = `${roleName} account deletion is complete.`;

  const bodyHtml = `
    <p style="margin:0 0 6px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:${BRAND.orange};">
      Account deletion
    </p>
    <h1 style="margin:0 0 14px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.25;color:${BRAND.navy};font-weight:700;">
      Deletion completed
    </h1>
    <p style="margin:0 0 18px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:${BRAND.muted};">
      The ${escapeHtml(roleName.toLowerCase())} account below has been closed after the deletion request was completed.
    </p>
    ${detailTable([
      ["Name", fullName],
      ["Role", roleName],
      ["Email", email],
    ])}
  `;

  const html = wrapBrandedEmail({
    preheader,
    title: subject,
    bodyHtml,
    signatureKind: "account",
  });
  const text = [
    "Deletion completed",
    "",
    `Name: ${fullName || "—"}`,
    `Role: ${roleName}`,
    `Email: ${email || "—"}`,
    "",
    emailSignatureText({ kind: "account" }),
  ].join("\n");
  const logo = getLogoAttachment();
  return { subject, text, html, attachments: logo ? [logo] : [] };
}

module.exports = {
  BRAND,
  escapeHtml,
  buildTemporaryPasswordEmail,
  buildSupportReplyEmail,
  buildProblemReportToSupportEmail,
  buildDisputeResolvedEmail,
  buildDeletionRequestInboxEmail,
  buildDeletionReceivedEmail,
  buildDeletionCompletedEmail,
  buildDeletionCompletedInboxEmail,
  emailSignatureHtml,
  emailSignatureText,
  wrapBrandedEmail,
  getLogoAttachment,
};
