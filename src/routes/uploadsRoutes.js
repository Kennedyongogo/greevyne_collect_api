const express = require("express");
const { authenticateUser } = require("../middleware/auth");
const { MAX_PHOTO_BYTES, savePhoto } = require("../services/photoStore");

const router = express.Router();

// Body is the raw image bytes (Content-Type image/jpeg, image/png or image/webp).
router.post(
  "/photos",
  authenticateUser,
  express.raw({ type: ["image/*", "application/octet-stream"], limit: MAX_PHOTO_BYTES }),
  async (req, res, next) => {
    try {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ success: false, message: "Send the photo as the request body" });
      }
      const photo = await savePhoto(req.body);
      return res.status(201).json({ success: true, data: photo });
    } catch (error) {
      if (error.type === "entity.too.large") {
        return res.status(413).json({ success: false, message: "Photo is too large (12 MB max)" });
      }
      return next(error);
    }
  }
);

module.exports = router;
