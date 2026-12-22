const express = require("express");
const {
  register,
  login,
  logout,
  forgotPassword,
} = require("../controllers/authController");
const { authenticateUser } = require("../middleware/auth");

const router = express.Router();
router.post("/register", register);
router.post("/login", login);
router.post("/logout", authenticateUser, logout);
router.post("/forgot", forgotPassword);

module.exports = router;
