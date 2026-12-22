const express = require("express");
const rateLimit = require("express-rate-limit");
const { authenticateUser, authorizeRoles } = require("../middleware/auth");
const { cacheGet } = require("../middleware/cache");
const {
  getMyConversation,
  getUpdates,
  sendMessage,
  requireGuestToken,
  getGuestConversation,
  getGuestUpdates,
  sendGuestMessage,
  listConversations,
  getConversationForAdmin,
  takeOver,
  agentReply,
  resolveConversation,
  returnToBot,
} = require("../controllers/chatController");

const router = express.Router();

// Guest (before login) limits: per IP, so one visitor cannot flood the bot.
const guestReadLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, message: "Too many requests. Please wait a moment." },
});
const guestSendLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, message: "You're sending messages too quickly. Please wait a moment." },
});

// Guest (before login) assistant
router.get("/guest/conversation", guestReadLimit, requireGuestToken, cacheGet(5), getGuestConversation);
router.get("/guest/conversation/updates", guestReadLimit, requireGuestToken, getGuestUpdates);
router.post("/guest/conversation/messages", guestSendLimit, requireGuestToken, sendGuestMessage);

// Signed-in customer and driver assistant
router.get(
  "/conversation",
  authenticateUser,
  authorizeRoles(["customer", "driver"]),
  cacheGet(5),
  getMyConversation
);
router.get("/conversation/updates", authenticateUser, authorizeRoles(["customer", "driver"]), getUpdates);
router.post("/conversation/messages", authenticateUser, authorizeRoles(["customer", "driver"]), sendMessage);

// Admin support inbox (authorizeRoles([]) = admin only)
router.get("/admin/conversations", authenticateUser, authorizeRoles([]), listConversations);
router.get("/admin/conversations/:id", authenticateUser, authorizeRoles([]), getConversationForAdmin);
router.post("/admin/conversations/:id/takeover", authenticateUser, authorizeRoles([]), takeOver);
router.post("/admin/conversations/:id/messages", authenticateUser, authorizeRoles([]), agentReply);
router.post("/admin/conversations/:id/resolve", authenticateUser, authorizeRoles([]), resolveConversation);
router.post("/admin/conversations/:id/return-to-bot", authenticateUser, authorizeRoles([]), returnToBot);

module.exports = router;
