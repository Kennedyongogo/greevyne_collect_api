const express = require("express");
const { authenticateUser, requireAdmin } = require("../middleware/auth");
const {
  listUsers,
  getStats,
  createUser,
  getUserById,
  updateUser,
  deleteUser,
  getMe,
  updateMe,
  changeMyPassword,
} = require("../controllers/usersController");

const router = express.Router();

router.get("/me", authenticateUser, getMe);
router.put("/me", authenticateUser, updateMe);
router.put("/me/password", authenticateUser, changeMyPassword);

router.get("/stats", authenticateUser, requireAdmin, getStats);
router.get("/", authenticateUser, requireAdmin, listUsers);
router.post("/", authenticateUser, requireAdmin, createUser);
router.get("/:id", authenticateUser, requireAdmin, getUserById);
router.put("/:id", authenticateUser, requireAdmin, updateUser);
router.delete("/:id", authenticateUser, requireAdmin, deleteUser);

module.exports = router;
