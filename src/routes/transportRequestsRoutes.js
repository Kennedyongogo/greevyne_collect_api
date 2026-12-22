const express = require("express");
const { authenticateUser, authorizeRoles } = require("../middleware/auth");
const { cacheGet } = require("../middleware/cache");
const { uploadCargoImage } = require("../middleware/upload");
const {
  createTransportRequest,
  listTransportRequests,
  getTransportRequest,
  addCargoItem,
  estimateCargo,
  previewEstimate,
  verifyWeight,
  uploadCargoImage: uploadCargoImageHandler,
  matchAndQuote,
} = require("../controllers/transportRequestsController");

const router = express.Router();
router.get("/", authenticateUser, cacheGet(15), listTransportRequests);
router.post("/", authenticateUser, authorizeRoles(["admin", "customer"]), createTransportRequest);
router.post(
  "/estimate-preview",
  authenticateUser,
  authorizeRoles(["admin", "customer"]),
  uploadCargoImage.fields([
    { name: "images", maxCount: 8 },
    { name: "image", maxCount: 1 },
  ]),
  previewEstimate
);
router.post(
  "/image-estimates/:estimateId/verify",
  authenticateUser,
  authorizeRoles(["admin", "customer", "driver"]),
  verifyWeight
);
router.get("/:id", authenticateUser, getTransportRequest);
router.post("/:id/cargo-items", authenticateUser, authorizeRoles(["admin", "customer"]), addCargoItem);
router.post(
  "/:id/match",
  authenticateUser,
  authorizeRoles(["admin", "customer"]),
  matchAndQuote
);
router.post(
  "/cargo-items/:cargoItemId/images",
  authenticateUser,
  authorizeRoles(["admin", "customer"]),
  uploadCargoImage.array("images", 8),
  uploadCargoImageHandler
);
router.post("/cargo-items/:cargoItemId/estimate", authenticateUser, estimateCargo);

module.exports = router;
