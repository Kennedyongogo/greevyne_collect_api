const express = require("express");
const { authenticateUser, authorizeRoles } = require("../middleware/auth");
const {
  simulatePaymentConfirm,
  mpesaCallback,
} = require("../controllers/paymentsController");

// Mounted at /api/mpesa  (Safaricom posts here; no user auth)
const mpesaRouter = express.Router();
mpesaRouter.post("/callback", mpesaCallback);

// Mounted at /api/payments
const paymentsRouter = express.Router();
paymentsRouter.post(
  "/:id/simulate-confirm",
  authenticateUser,
  authorizeRoles(["customer", "admin"]),
  simulatePaymentConfirm
);

module.exports = { mpesaRouter, paymentsRouter };
