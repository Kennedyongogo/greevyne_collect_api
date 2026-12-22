const fs = require("fs");
const path = require("path");
const bcrypt = require("bcryptjs");
const { User, DriverProfile, Transporter } = require("../models");
const { publicUploadPath, uploadsRoot } = require("../middleware/upload");
const { markDriverForReReview } = require("../services/driverVerification");
const { bustDriverPublicCaches } = require("../middleware/cache");

const VALID_ROLES = ["admin", "customer", "driver"];

function publicUser(user) {
  const json = user.toJSON ? user.toJSON() : { ...user };
  delete json.password_hash;
  return json;
}

function removeLocalUpload(fileUrl) {
  if (!fileUrl || typeof fileUrl !== "string") return;
  if (!fileUrl.startsWith("/uploads/")) return;
  const absolute = path.join(uploadsRoot, fileUrl.replace(/^\/uploads\//, ""));
  if (fs.existsSync(absolute)) {
    try {
      fs.unlinkSync(absolute);
    } catch (_err) {
      // ignore cleanup failures
    }
  }
}

exports.listUsers = async (req, res, next) => {
  try {
    const role = req.query.role ? String(req.query.role).trim() : null;
    if (role && !VALID_ROLES.includes(role)) {
      return res.status(400).json({
        success: false,
        message: "role must be one of: admin, customer, driver",
      });
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const offset = (page - 1) * limit;
    const where = role ? { role } : {};

    const include =
      role === "driver"
        ? [
            {
              model: DriverProfile,
              as: "driver_profile",
              required: false,
              include: [{ model: Transporter, as: "transporter" }],
            },
          ]
        : [];

    const { rows, count } = await User.findAndCountAll({
      where,
      attributes: { exclude: ["password_hash"] },
      include,
      order: [["created_at", "DESC"]],
      limit,
      offset,
      distinct: true,
    });

    res.json({
      success: true,
      data: rows,
      pagination: {
        total: count,
        page,
        limit,
        pages: Math.ceil(count / limit) || 1,
      },
    });
  } catch (error) {
    next(error);
  }
};

/** Admin portal: create another admin only (customers/drivers self-register). */
exports.createUser = async (req, res, next) => {
  try {
    const { email, password, full_name, phone } = req.body;
    const role = String(req.body.role || "admin").trim();

    if (!email || !password || !full_name) {
      return res.status(400).json({
        success: false,
        message: "email, password, and full_name are required",
      });
    }
    if (role !== "admin") {
      return res.status(400).json({
        success: false,
        message: "Admins can only create other admin accounts from this portal",
      });
    }
    if (String(password).length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters",
      });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const existing = await User.findOne({ where: { email: normalizedEmail } });
    if (existing) {
      return res.status(409).json({ success: false, message: "Email already exists" });
    }

    const password_hash = await bcrypt.hash(String(password), 10);
    const user = await User.create({
      email: normalizedEmail,
      password_hash,
      full_name: String(full_name).trim(),
      phone: phone ? String(phone).trim() : null,
      role: "admin",
      account_status: "active",
      is_active: true,
    });

    return res.status(201).json({
      success: true,
      message: "Admin created",
      data: publicUser(user),
    });
  } catch (error) {
    return next(error);
  }
};

exports.toggleUserStatus = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    const nextActive = user.is_active === false;
    await user.update({
      is_active: nextActive,
      account_status: nextActive ? "active" : "suspended",
      status_reason: nextActive ? null : user.status_reason,
      status_changed_at: new Date(),
    });

    return res.json({
      success: true,
      message: nextActive ? "User activated" : "User deactivated",
      data: publicUser(user),
    });
  } catch (error) {
    return next(error);
  }
};

const ACCOUNT_STATUSES = ["active", "suspended", "closed"];

exports.getUserById = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id, {
      attributes: { exclude: ["password_hash"] },
      include: [
        {
          model: DriverProfile,
          as: "driver_profile",
          include: [{ model: Transporter, as: "transporter" }],
        },
      ],
    });
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    return res.json({ success: true, data: user });
  } catch (error) {
    return next(error);
  }
};

/** Admin: update another account's name, email, and phone. */
exports.updateUser = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id, {
      attributes: { exclude: ["password_hash"] },
    });
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    const full_name =
      req.body.full_name != null ? String(req.body.full_name).trim() : user.full_name;
    const email =
      req.body.email != null ? String(req.body.email).trim().toLowerCase() : user.email;
    const phone =
      req.body.phone != null ? String(req.body.phone).trim() || null : user.phone;

    if (!full_name || !email) {
      return res.status(400).json({
        success: false,
        message: "full_name and email are required",
      });
    }
    if (full_name.length > 120) {
      return res.status(400).json({
        success: false,
        message: "Full name must be 120 characters or fewer",
      });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid email address",
      });
    }
    if (phone && phone.length > 20) {
      return res.status(400).json({
        success: false,
        message: "Phone must be 20 characters or fewer",
      });
    }

    if (email !== user.email) {
      const existing = await User.findOne({ where: { email } });
      if (existing && existing.id !== user.id) {
        return res.status(409).json({ success: false, message: "Email already exists" });
      }
    }

    await user.update({ full_name, email, phone });
    if (user.role === "driver") {
      await bustDriverPublicCaches(user.id);
    }

    return res.json({
      success: true,
      message: "User updated",
      data: publicUser(user),
    });
  } catch (error) {
    if (error?.name === "SequelizeValidationError") {
      return res.status(400).json({
        success: false,
        message: error.errors?.[0]?.message || "Could not update user",
      });
    }
    return next(error);
  }
};

/** Admin: set account_status with required reason for suspend/close; clear on activate. */
exports.updateAccountStatus = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    if (user.id === req.userId) {
      return res.status(400).json({ success: false, message: "You cannot change your own account status" });
    }

    const accountStatus = String(req.body.account_status || "").trim();
    if (!ACCOUNT_STATUSES.includes(accountStatus)) {
      return res.status(400).json({
        success: false,
        message: "account_status must be one of: active, suspended, closed",
      });
    }

    const reason = req.body.reason != null ? String(req.body.reason).trim() : "";
    if ((accountStatus === "suspended" || accountStatus === "closed") && reason.length < 3) {
      return res.status(400).json({
        success: false,
        message: "A reason of at least 3 characters is required to suspend or close an account",
      });
    }

    const updates = {
      account_status: accountStatus,
      is_active: accountStatus === "active",
      status_changed_at: new Date(),
      status_reason: accountStatus === "active" ? null : reason,
    };

    await user.update(updates);

    return res.json({
      success: true,
      message:
        accountStatus === "active"
          ? "Account reactivated"
          : accountStatus === "closed"
            ? "Account closed"
            : "Account suspended",
      data: publicUser(user),
    });
  } catch (error) {
    return next(error);
  }
};

exports.deleteUser = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    if (user.id === req.userId) {
      return res.status(400).json({ success: false, message: "You cannot delete your own account" });
    }

    if (user.role === "admin") {
      const adminCount = await User.count({ where: { role: "admin" } });
      if (adminCount <= 1) {
        return res.status(400).json({
          success: false,
          message: "Cannot delete the last remaining admin account",
        });
      }
    }

    await user.destroy();
    return res.json({
      success: true,
      message: user.role === "admin" ? "Admin deleted" : "User deleted",
    });
  } catch (error) {
    return next(error);
  }
};

exports.getMe = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.userId, {
      attributes: { exclude: ["password_hash"] },
      include: [
        {
          model: DriverProfile,
          as: "driver_profile",
          include: [{ model: Transporter, as: "transporter" }],
        },
      ],
    });
    res.json({ success: true, data: user });
  } catch (error) {
    next(error);
  }
};

/** Authenticated user updates own profile (name / email / phone). */
exports.updateMe = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.userId, {
      attributes: { exclude: ["password_hash"] },
    });
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const full_name =
      req.body.full_name != null ? String(req.body.full_name).trim() : user.full_name;
    const email =
      req.body.email != null ? String(req.body.email).trim().toLowerCase() : user.email;
    const phone =
      req.body.phone != null
        ? String(req.body.phone).trim() || null
        : user.phone;

    if (!full_name || !email) {
      return res.status(400).json({
        success: false,
        message: "full_name and email are required",
      });
    }

    if (email !== user.email) {
      const existing = await User.findOne({ where: { email } });
      if (existing && existing.id !== user.id) {
        return res.status(409).json({ success: false, message: "Email already exists" });
      }
    }

    await user.update({ full_name, email, phone });
    return res.json({
      success: true,
      message: "Profile updated",
      data: publicUser(user),
    });
  } catch (error) {
    return next(error);
  }
};

/** Authenticated user changes own password. */
exports.changeMyPassword = async (req, res, next) => {
  try {
    const current_password = String(req.body.current_password || "");
    const new_password = String(req.body.new_password || "");

    if (!current_password || !new_password) {
      return res.status(400).json({
        success: false,
        message: "current_password and new_password are required",
      });
    }
    if (new_password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "New password must be at least 8 characters",
      });
    }
    if (
      !/[A-Z]/.test(new_password) ||
      !/[a-z]/.test(new_password) ||
      !/\d/.test(new_password) ||
      !/[!@#$%^&*(),.?":{}|<>]/.test(new_password)
    ) {
      return res.status(400).json({
        success: false,
        message: "New password must include uppercase, lowercase, digit, and special character",
      });
    }

    const user = await User.findByPk(req.userId);
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const ok = await bcrypt.compare(current_password, user.password_hash || "");
    if (!ok) {
      return res.status(401).json({
        success: false,
        message: "Current password is incorrect",
      });
    }

    const password_hash = await bcrypt.hash(new_password, 10);
    await user.update({ password_hash });

    return res.json({
      success: true,
      message: "Password updated",
    });
  } catch (error) {
    return next(error);
  }
};

exports.updateUserRole = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    const role = req.body.role;
    if (!VALID_ROLES.includes(role)) {
      return res.status(400).json({
        success: false,
        message: "role must be one of: admin, customer, driver",
      });
    }

    await user.update({ role });
    return res.json({
      success: true,
      message: "Role updated",
      data: { id: user.id, role: user.role },
    });
  } catch (error) {
    return next(error);
  }
};

exports.uploadMyProfileImage = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.userId, {
      attributes: { exclude: ["password_hash"] },
    });
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    if (!req.file) {
      return res.status(400).json({ success: false, message: "Profile image file is required" });
    }

    const previous = user.profile_image_url;
    const imageUrl = publicUploadPath(req.file.path);
    await user.update({ profile_image_url: imageUrl });
    if (previous && previous !== imageUrl) removeLocalUpload(previous);

    let reviewRequired = false;
    if (user.role === "driver") {
      const result = await markDriverForReReview(req.userId);
      reviewRequired = Boolean(result.changed);
      await bustDriverPublicCaches(req.userId);
    }

    return res.json({
      success: true,
      message: reviewRequired
        ? "Profile image updated. Your account is pending admin review again before you can receive jobs."
        : "Profile image updated",
      review_required: reviewRequired,
      data: {
        id: user.id,
        profile_image_url: user.profile_image_url,
      },
    });
  } catch (error) {
    return next(error);
  }
};

exports.deleteMyProfileImage = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.userId, {
      attributes: { exclude: ["password_hash"] },
    });
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    const previous = user.profile_image_url;
    await user.update({ profile_image_url: null });
    removeLocalUpload(previous);

    let reviewRequired = false;
    if (user.role === "driver") {
      const result = await markDriverForReReview(req.userId);
      reviewRequired = Boolean(result.changed);
      await bustDriverPublicCaches(req.userId);
    }

    return res.json({
      success: true,
      message: reviewRequired
        ? "Profile image removed. Your account is pending admin review again before you can receive jobs."
        : "Profile image removed",
      review_required: reviewRequired,
      data: {
        id: user.id,
        profile_image_url: null,
      },
    });
  } catch (error) {
    return next(error);
  }
};
