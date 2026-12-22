const express = require("express");
const { authenticateUser, authorizeRoles } = require("../middleware/auth");
const { cacheGet } = require("../middleware/cache");
const {
  createBooking,
  listBookings,
  listMyBookings,
  updateBookingStatus,
} = require("../controllers/bookingsController");
const { payForBooking, listBookingPayments } = require("../controllers/paymentsController");
const { getCustomerMyStats } = require("../controllers/portalStatsController");

const router = express.Router();
router.get("/", authenticateUser, cacheGet(30), listBookings);
router.get("/mine", authenticateUser, authorizeRoles(["customer"]), cacheGet(15), listMyBookings);
router.get(
  "/me/stats",
  authenticateUser,
  authorizeRoles(["customer", "admin"]),
  cacheGet(30),
  getCustomerMyStats
);
router.post("/", authenticateUser, authorizeRoles(["admin", "customer"]), createBooking);
// Drivers no longer set booking status directly. They use /api/deliveries/:id/:action.
router.patch("/:id/status", authenticateUser, authorizeRoles(["admin"]), updateBookingStatus);
router.post("/:id/pay", authenticateUser, authorizeRoles(["customer", "admin"]), payForBooking);
router.get("/:id/payments", authenticateUser, authorizeRoles(["customer", "admin"]), listBookingPayments);

module.exports = router;
