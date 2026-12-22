const express = require("express");
const { authenticateUser, authorizeRoles } = require("../middleware/auth");
const {
  onboardDriver,
  getMyDriverProfile,
  getSetupBootstrap,
  updateMyDriverProfile,
  listDrivers,
  getDriverById,
  updateDriverVerification,
} = require("../controllers/driversController");
const {
  getMyPaymentAccount,
  upsertMyPaymentAccount,
  listPaymentBanks,
} = require("../controllers/driverPaymentController");
const { getDriverMyStats } = require("../controllers/portalStatsController");
const { getMyEarnings } = require("../controllers/driverEarningsController");
const { getMyCompletedJobs } = require("../controllers/driverCompletedController");

const router = express.Router();

router.post("/onboard", authenticateUser, onboardDriver);
/* No HTTP cache: verification status must reflect admin activation immediately. */
router.get("/me", authenticateUser, getMyDriverProfile);
router.get(
  "/setup-bootstrap",
  authenticateUser,
  authorizeRoles(["driver", "admin"]),
  getSetupBootstrap
);
router.get(
  "/me/stats",
  authenticateUser,
  authorizeRoles(["driver", "admin"]),
  getDriverMyStats
);
router.get(
  "/me/earnings",
  authenticateUser,
  authorizeRoles(["driver", "admin"]),
  getMyEarnings
);
router.get(
  "/me/completed-jobs",
  authenticateUser,
  authorizeRoles(["driver", "admin"]),
  getMyCompletedJobs
);
router.get(
  "/payment-banks",
  authenticateUser,
  authorizeRoles(["driver", "admin"]),
  listPaymentBanks
);
router.get(
  "/me/payment-account",
  authenticateUser,
  authorizeRoles(["driver", "admin"]),
  getMyPaymentAccount
);
router.put(
  "/me/payment-account",
  authenticateUser,
  authorizeRoles(["driver", "admin"]),
  upsertMyPaymentAccount
);
router.patch("/me", authenticateUser, updateMyDriverProfile);

router.get("/", authenticateUser, authorizeRoles(["admin"]), listDrivers);
router.get("/:id", authenticateUser, authorizeRoles(["admin"]), getDriverById);
router.patch(
  "/:id/verification",
  authenticateUser,
  authorizeRoles(["admin"]),
  updateDriverVerification
);

module.exports = router;
