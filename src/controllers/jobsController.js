const { assertDriverVerified } = require("../services/driverVerification");
const {
  listDriverJobs,
  acceptOffer,
  declineOffer,
  offerDto,
  getDriverJobRoute,
  getCustomerTracking,
} = require("../services/dispatchService");

function sendError(res, next, error) {
  if (error.status) {
    return res.status(error.status).json({
      success: false,
      message: error.message,
      code: error.code,
      verification_status: error.verification_status,
    });
  }
  return next(error);
}

exports.getDriverJobs = async (req, res, next) => {
  try {
    const { offers, active } = await listDriverJobs(req.userId);
    res.json({ success: true, data: { offers, active } });
  } catch (error) {
    next(error);
  }
};

exports.acceptJobOffer = async (req, res, next) => {
  try {
    await assertDriverVerified(req.userId);
    const result = await acceptOffer(req.userId, req.params.id);
    res.json({
      success: true,
      message: result.alreadyAccepted ? "Job already accepted" : "Job accepted",
      data: {
        offer: offerDto(result.offer),
        delivery_id: result.delivery?.id || null,
      },
    });
  } catch (error) {
    sendError(res, next, error);
  }
};

exports.declineJobOffer = async (req, res, next) => {
  try {
    const offer = await declineOffer(req.userId, req.params.id);
    res.json({ success: true, data: offerDto(offer) });
  } catch (error) {
    sendError(res, next, error);
  }
};

// GET /api/jobs/offers/:id/route?lat=&lng=  (driver's current position is optional)
exports.getJobRoute = async (req, res, next) => {
  try {
    const from = { lat: Number(req.query.lat), lng: Number(req.query.lng) };
    const route = await getDriverJobRoute(req.userId, req.params.id, from);
    res.json({ success: true, data: route });
  } catch (error) {
    sendError(res, next, error);
  }
};

// GET /api/jobs/customer/active
exports.getCustomerActiveJobs = async (req, res, next) => {
  try {
    const deliveries = await getCustomerTracking(req.userId);
    res.json({ success: true, data: deliveries });
  } catch (error) {
    next(error);
  }
};
