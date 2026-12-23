const express = require("express");
const { authenticateUser, requireAdmin } = require("../middleware/auth");
const { getDashboard } = require("../controllers/dashboardController");

const router = express.Router();

router.get("/", authenticateUser, requireAdmin, getDashboard);

module.exports = router;
