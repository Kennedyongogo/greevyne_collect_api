const express = require("express");
const { authenticateUser, authorizeRoles } = require("../middleware/auth");
const { cacheGet } = require("../middleware/cache");
const { createQuote, listQuotes, acceptQuote } = require("../controllers/quotesController");

const router = express.Router();
router.get("/", authenticateUser, cacheGet(30), listQuotes);
router.post("/", authenticateUser, authorizeRoles(["admin", "driver"]), createQuote);
router.patch("/:id/accept", authenticateUser, authorizeRoles(["admin", "customer"]), acceptQuote);

module.exports = router;
