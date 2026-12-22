const express = require("express");
const { authenticateUser, authorizeRoles } = require("../middleware/auth");
const { cacheGet } = require("../middleware/cache");
const {
  listInvoices,
  getInvoice,
  downloadInvoicePdf,
} = require("../controllers/invoicesController");
const { createDispute, listDisputes, updateDispute } = require("../controllers/disputesController");
const { createReview } = require("../controllers/reviewsController");
const { exportMyData, recordConsent, requestDeletion } = require("../controllers/privacyController");
const { handleUssd } = require("../controllers/ussdController");

// /api/invoices
const invoicesRouter = express.Router();
invoicesRouter.get("/", authenticateUser, authorizeRoles(["customer", "admin"]), cacheGet(15), listInvoices);
invoicesRouter.get(
  "/:id/pdf",
  authenticateUser,
  authorizeRoles(["customer", "admin"]),
  downloadInvoicePdf
);
invoicesRouter.get("/:id", authenticateUser, authorizeRoles(["customer", "admin"]), cacheGet(30), getInvoice);

// /api/disputes
const disputesRouter = express.Router();
disputesRouter.get("/", authenticateUser, authorizeRoles(["customer", "admin"]), cacheGet(20), listDisputes);
disputesRouter.post("/", authenticateUser, authorizeRoles(["customer"]), createDispute);
disputesRouter.patch("/:id", authenticateUser, authorizeRoles([]), updateDispute);

// /api/reviews
const reviewsRouter = express.Router();
reviewsRouter.post("/", authenticateUser, authorizeRoles(["customer"]), createReview);

// /api/privacy
const privacyRouter = express.Router();
privacyRouter.get("/me/export", authenticateUser, exportMyData);
privacyRouter.post("/consent", authenticateUser, recordConsent);
privacyRouter.post("/delete-request", authenticateUser, requestDeletion);

// /api/ussd  (public callback from the USSD gateway)
const ussdRouter = express.Router();
ussdRouter.post("/", handleUssd);

module.exports = { invoicesRouter, disputesRouter, reviewsRouter, privacyRouter, ussdRouter };
