const express = require("express");
const { authenticateUser, authorizeRoles } = require("../middleware/auth");
const { cacheGet } = require("../middleware/cache");
const { syncLatestFuelPrices, listFuelPrices } = require("../controllers/fuelController");

const router = express.Router();
router.get("/", authenticateUser, cacheGet(120), listFuelPrices);
router.post("/sync", authenticateUser, authorizeRoles(["admin"]), syncLatestFuelPrices);

module.exports = router;
