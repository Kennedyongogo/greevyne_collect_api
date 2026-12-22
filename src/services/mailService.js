const nodemailer = require("nodemailer");
const { buildTemporaryPasswordEmail } = require("./mailTemplates");

let transporter = null;
let warmPromise = null;

function getTransporter() {
  if (transporter) return transporter;

  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) {
    throw new Error("SMTP is not configured. Set SMTP_HOST, SMTP_USER, and SMTP_PASS.");
  }

  transporter = nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT || 465),
    secure: String(process.env.SMTP_SECURE || "true") === "true",
    auth: { user, pass },
  });

  return transporter;
}

function warmMailer() {
  if (warmPromise) return warmPromise;
  warmPromise = (async () => {
    try {
      const mailer = getTransporter();
      await mailer.verify();
      console.log(`SMTP ready via ${process.env.SMTP_HOST}`);
    } catch (error) {
      warmPromise = null;
      console.error(`SMTP warm-up failed: ${error.message}`);
    }
  })();
  return warmPromise;
}

function fromAddress() {
  const address = process.env.MAIL_FROM_NOREPLY || process.env.SMTP_USER;
  return `"Collect" <${address}>`;
}

async function sendTemporaryPasswordEmail({ to, fullName, temporaryPassword, role }) {
  const payload = buildTemporaryPasswordEmail({ fullName, temporaryPassword, role });
  await warmMailer();
  const mailer = getTransporter();
  return mailer.sendMail({
    from: fromAddress(),
    to,
    subject: payload.subject,
    text: payload.text,
    html: payload.html,
  });
}

module.exports = {
  sendTemporaryPasswordEmail,
  warmMailer,
};
