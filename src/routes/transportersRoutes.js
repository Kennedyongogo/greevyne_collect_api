const express = require("express");
const { authenticateUser, authorizeRoles } = require("../middleware/auth");
const { cacheGet } = require("../middleware/cache");
const {
  createTransporter,
  listTransporters,
  addMember,
} = require("../controllers/transportersController");

const router = express.Router();
router.get("/", authenticateUser, cacheGet(45), listTransporters);
router.post("/", authenticateUser, authorizeRoles(["admin", "customer", "driver"]), createTransporter);
router.post("/:id/members", authenticateUser, authorizeRoles(["admin", "driver"]), addMember);

module.exports = router;
