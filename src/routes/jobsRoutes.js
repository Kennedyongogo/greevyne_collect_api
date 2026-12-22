const express = require("express");
const { authenticateUser, authorizeRoles } = require("../middleware/auth");
const { cacheGet } = require("../middleware/cache");
const {
  getDriverJobs,
  acceptJobOffer,
  declineJobOffer,
  getJobRoute,
  getCustomerActiveJobs,
} = require("../controllers/jobsController");

const router = express.Router();
const driverOnly = [authenticateUser, authorizeRoles(["driver"])];
const customerOnly = [authenticateUser, authorizeRoles(["customer"])];

router.get("/driver", ...driverOnly, cacheGet(5), getDriverJobs);
// Live remaining route — short cache; position changes invalidate via ~100 m key on server.
router.get("/offers/:id/route", ...driverOnly, cacheGet(3), getJobRoute);
router.post("/offers/:id/accept", ...driverOnly, acceptJobOffer);
router.post("/offers/:id/decline", ...driverOnly, declineJobOffer);
// Never cache live customer tracking — driver GPS must move on every poll.
router.get("/customer/active", ...customerOnly, getCustomerActiveJobs);

module.exports = router;
