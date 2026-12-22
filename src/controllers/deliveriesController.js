const { advanceDelivery } = require("../services/deliveryService");
const { publicUploadPath } = require("../middleware/upload");

const ACTIONS = ["pickup", "transit", "deliver", "fail"];

// POST /api/deliveries/:id/:action   (multipart with optional "photo" field for deliver)
exports.driverDeliveryAction = async (req, res, next) => {
  try {
    const action = req.params.action;
    if (!ACTIONS.includes(action)) {
      return res.status(400).json({ success: false, message: "Unknown delivery action" });
    }

    const photoUrl = req.file ? publicUploadPath(req.file.path) : null;
    const result = await advanceDelivery({
      userId: req.userId,
      deliveryId: req.params.id,
      action,
      otp: req.body?.otp,
      recipientName: req.body?.recipient_name,
      reason: req.body?.reason,
      photoUrl,
    });

    res.json({ success: true, message: `Delivery ${result.status.replace("_", " ")}`, data: result });
  } catch (error) {
    next(error);
  }
};
