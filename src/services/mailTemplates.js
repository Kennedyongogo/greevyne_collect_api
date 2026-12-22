function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildTemporaryPasswordEmail({ fullName, temporaryPassword, role }) {
  const name = fullName || "there";
  const audience = role === "admin" ? "admin" : "enumerator";
  const subject = "Your new Collect password";

  const text = [
    `Hi ${name},`,
    "",
    `We received a request to reset your ${audience} password.`,
    "Use this temporary password to sign in:",
    temporaryPassword,
    "",
    "After you sign in, change it for security.",
  ].join("\n");

  const html = `
    <p>Hi ${escapeHtml(name)},</p>
    <p>We received a request to reset your ${escapeHtml(audience)} password. Use this temporary password to sign in:</p>
    <p><strong>${escapeHtml(temporaryPassword)}</strong></p>
    <p>After you sign in, change it for security.</p>
  `;

  return { subject, text, html, attachments: [] };
}

module.exports = {
  buildTemporaryPasswordEmail,
};
