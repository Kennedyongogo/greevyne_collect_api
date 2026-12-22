const {
  listMailboxMessages,
  getMailboxMessage,
  getMailboxThread,
  replyToInboxMessage,
} = require("../services/mailboxService");

exports.listMailboxMessages = async (req, res) => {
  try {
    const limit = Number(req.query.limit || 40);
    const folder = String(req.query.folder || "inbox");
    const force = String(req.query.refresh || req.query.force || "") === "1";
    const data = await listMailboxMessages({ limit, folder, force });
    return res.json({ success: true, data });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error("Mailbox list failed:", error.message);
    return res.status(503).json({
      success: false,
      message: "Could not reach the mailbox. Check IMAP settings and try again.",
    });
  }
};

exports.getMailboxMessage = async (req, res) => {
  try {
    const markSeen = String(req.query.markSeen || "true") !== "false";
    const folder = String(req.query.folder || "inbox");
    const data = await getMailboxMessage(req.params.uid, { markSeen, folder });
    return res.json({ success: true, data });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error("Mailbox read failed:", error.message);
    return res.status(503).json({
      success: false,
      message: "Could not open that message. Check IMAP settings and try again.",
    });
  }
};

exports.getMailboxThread = async (req, res) => {
  try {
    const markSeen = String(req.query.markSeen || "true") !== "false";
    const data = await getMailboxThread(req.params.uid, { markSeen });
    return res.json({ success: true, data });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error("Mailbox thread failed:", error.message);
    return res.status(503).json({
      success: false,
      message: "Could not open that conversation. Check IMAP settings and try again.",
    });
  }
};

exports.replyMailboxMessage = async (req, res) => {
  try {
    const body = String(req.body?.body || req.body?.message || "").trim();
    // Do not rebuild the full thread here — that IMAP walk is slow. The UI
    // applies an optimistic message (and optional data.message) instead.
    const reply = await replyToInboxMessage(req.params.uid, { body });
    return res.json({
      success: true,
      message: "Reply sent from support@",
      data: reply,
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error("Mailbox reply failed:", error.message);
    return res.status(503).json({
      success: false,
      message: "Could not send the reply. Check SMTP settings and try again.",
    });
  }
};
