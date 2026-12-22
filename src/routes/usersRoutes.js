const express = require("express");
const { authenticateUser, authorizeRoles } = require("../middleware/auth");
const {
  listUsers,
  createUser,
  getMe,
  updateMe,
  changeMyPassword,
  getUserById,
  updateUser,
  updateUserRole,
  toggleUserStatus,
  updateAccountStatus,
  deleteUser,
  uploadMyProfileImage,
  deleteMyProfileImage,
} = require("../controllers/usersController");
const { cacheGet } = require("../middleware/cache");
const { uploadProfileImage } = require("../middleware/upload");

const router = express.Router();
router.get("/me", authenticateUser, cacheGet(30), getMe);
router.put("/me", authenticateUser, updateMe);
router.put("/me/password", authenticateUser, changeMyPassword);
router.post(
  "/me/avatar",
  authenticateUser,
  uploadProfileImage.single("avatar"),
  uploadMyProfileImage
);
router.delete("/me/avatar", authenticateUser, deleteMyProfileImage);
router.get("/", authenticateUser, authorizeRoles(["admin"]), cacheGet(30), listUsers);
router.post("/", authenticateUser, authorizeRoles(["admin"]), createUser);
router.get("/:id", authenticateUser, authorizeRoles(["admin"]), getUserById);
router.put("/:id", authenticateUser, authorizeRoles(["admin"]), updateUser);
router.patch("/:id/role", authenticateUser, authorizeRoles(["admin"]), updateUserRole);
router.patch("/:id/account-status", authenticateUser, authorizeRoles(["admin"]), updateAccountStatus);
router.put("/:id/toggle-status", authenticateUser, authorizeRoles(["admin"]), toggleUserStatus);
router.delete("/:id", authenticateUser, authorizeRoles(["admin"]), deleteUser);

module.exports = router;
