const express = require("express");
const { authenticateUser, authorizeRoles } = require("../middleware/auth");
const { cacheGet } = require("../middleware/cache");
const { updateMyLocation, getMapPresence, searchPlaces } = require("../controllers/mapController");

const router = express.Router();

router.get("/search", cacheGet(90), searchPlaces);
router.get(
  "/presence",
  authenticateUser,
  authorizeRoles(["admin", "customer", "driver"]),
  cacheGet(5),
  getMapPresence
);
router.patch("/me/location", authenticateUser, authorizeRoles(["admin", "customer", "driver"]), updateMyLocation);

module.exports = router;
