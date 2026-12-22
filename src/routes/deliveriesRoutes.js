const express = require("express");
const { authenticateUser, authorizeRoles } = require("../middleware/auth");
const { uploadPodPhoto } = require("../middleware/upload");
const { driverDeliveryAction } = require("../controllers/deliveriesController");

const router = express.Router();
const driverOnly = [authenticateUser, authorizeRoles(["driver"])];

// POST /api/deliveries/:id/pickup | transit | deliver | fail
// Deliver accepts an optional "photo" file, plus otp, recipient_name, reason as fields.
router.post(
  "/:id/:action",
  ...driverOnly,
  uploadPodPhoto.single("photo"),
  driverDeliveryAction
);

module.exports = router;
