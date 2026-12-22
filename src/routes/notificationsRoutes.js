const express = require("express");
const { authenticateUser } = require("../middleware/auth");
const {
  listMyNotifications,
  getNotificationBadge,
  markAsRead,
  markAllRead,
} = require("../controllers/notificationsController");

const router = express.Router();

/* Badge first — lean counts for the header. No HTTP cache (must feel instant/fresh). */
router.get("/badge", authenticateUser, getNotificationBadge);
router.get("/", authenticateUser, listMyNotifications);
router.patch("/read-all", authenticateUser, markAllRead);
router.patch("/:id/read", authenticateUser, markAsRead);

module.exports = router;
