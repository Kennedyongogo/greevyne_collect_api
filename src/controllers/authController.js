const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { User, DriverProfile } = require("../models");
const config = require("../config/config");
const { sendTemporaryPasswordEmail } = require("../services/mailService");

/** Every login gets its own JWT id so sessions never collide by token value. */
function signUserToken(userId) {
  return jwt.sign(
    { id: userId, type: "user", jti: crypto.randomUUID() },
    config.jwtSecret,
    { expiresIn: "7d" }
  );
}

function resolveEmail(body = {}) {
  return String(body.email || body.Email || "")
    .trim()
    .toLowerCase();
}

function generateTemporaryPassword(length = 12) {
  // Avoid HTML entity chars (& #) and lookalikes so email copy/paste stays exact.
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const special = "!@$%*?";
  const all = upper + lower + digits + special;
  const pick = (set) => set[crypto.randomInt(0, set.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(special)];
  for (let i = chars.length; i < length; i += 1) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

function serializeUser(user, driverProfile = null) {
  const verificationStatus = driverProfile?.verification_status || null;
  return {
    id: user.id,
    email: user.email,
    full_name: user.full_name,
    phone: user.phone,
    role: user.role,
    profile_image_url: user.profile_image_url || null,
    has_driver_profile: Boolean(driverProfile),
    driver_onboarding_complete: Boolean(driverProfile && driverProfile.license_number),
    verification_status: verificationStatus,
    driver_verified: verificationStatus === "verified",
    is_online: Boolean(user.is_online),
  };
}

exports.register = async (req, res, next) => {
  try {
    const { email, password, full_name, phone, role: requestedRole } = req.body;
    if (!email || !password || !full_name || !phone) {
      return res.status(400).json({
        success: false,
        message: "full_name, email, password and phone are required",
      });
    }

    const role = requestedRole === "driver" ? "driver" : "customer";

    const existing = await User.findOne({ where: { email: String(email).trim().toLowerCase() } });
    if (existing) return res.status(409).json({ success: false, message: "Email already exists" });

    const password_hash = await bcrypt.hash(password, 10);
    const user = await User.create({
      email: String(email).trim().toLowerCase(),
      password_hash,
      full_name: String(full_name).trim(),
      phone: String(phone).trim(),
      role,
      account_status: "active",
      is_active: true,
    });

    return res.status(201).json({
      success: true,
      message:
        role === "driver"
          ? "Driver account created. Sign in to complete your profile and vehicle setup."
          : "Customer account created. You can log in now.",
      data: serializeUser(user),
    });
  } catch (error) {
    return next(error);
  }
};

exports.login = async (req, res, next) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "").trim();
    if (!email || !password) {
      return res.status(400).json({ success: false, message: "email and password are required" });
    }

    const user = await User.findOne({
      where: { email },
      include: [{ model: DriverProfile, as: "driver_profile" }],
    });
    if (!user) return res.status(401).json({ success: false, message: "Invalid credentials" });

    const ok = await bcrypt.compare(password, user.password_hash || "");
    if (!ok) return res.status(401).json({ success: false, message: "Invalid credentials" });

    if (!user.is_active || user.account_status === "suspended" || user.account_status === "closed") {
      return res.status(401).json({ success: false, message: "Account is not active" });
    }

    const token = signUserToken(user.id);
    const updates = {
      last_login: new Date(),
      last_login_ip: req.ip,
      last_seen_at: new Date(),
    };
    // Drivers become online as soon as they sign in.
    if (user.role === "driver") {
      updates.is_online = true;
    }
    await user.update(updates);
    await user.reload();

    return res.json({
      success: true,
      token,
      user: serializeUser(user, user.driver_profile),
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * Explicit logout. Drivers are marked offline and their last GPS ping is kept
 * (or refreshed from the body) so customers can still see last-known distance.
 */
exports.logout = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.userId);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    const updates = {
      is_online: false,
      last_seen_at: new Date(),
    };

    const latitude = Number(req.body?.latitude);
    const longitude = Number(req.body?.longitude);
    if (
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      latitude >= -90 &&
      latitude <= 90 &&
      longitude >= -180 &&
      longitude <= 180
    ) {
      updates.last_latitude = latitude;
      updates.last_longitude = longitude;
      updates.last_location_at = new Date();
    }

    await user.update(updates);

    return res.json({
      success: true,
      message: "Signed out",
      data: {
        id: user.id,
        is_online: false,
        last_latitude: updates.last_latitude ?? user.last_latitude,
        last_longitude: updates.last_longitude ?? user.last_longitude,
        last_location_at: updates.last_location_at ?? user.last_location_at,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * Forgot-password for admin + public (customer/driver). Generates a temporary
 * password, emails it from no-reply, and always returns a generic success
 * message so callers cannot probe which emails exist.
 */
exports.forgotPassword = async (req, res, next) => {
  try {
    const email = resolveEmail(req.body);
    if (!email || !email.includes("@")) {
      return res.status(400).json({
        success: false,
        message: "A valid email address is required",
      });
    }

    const generic = {
      success: true,
      message:
        "If that email is registered, a new temporary password has been sent.",
    };

    const allowedRoles = new Set(["admin", "customer", "driver"]);
    const user = await User.findOne({ where: { email } });
    if (
      !user ||
      !allowedRoles.has(user.role) ||
      !user.is_active ||
      user.account_status === "suspended" ||
      user.account_status === "closed"
    ) {
      return res.json(generic);
    }

    const temporaryPassword = generateTemporaryPassword(12);
    // Slightly cheaper hash for short-lived temp passwords — keeps the request snappy.
    const password_hash = await bcrypt.hash(temporaryPassword, 8);
    const previousHash = user.password_hash;
    const userId = user.id;
    const mailPayload = {
      to: user.email,
      fullName: user.full_name,
      temporaryPassword,
      role: user.role,
    };

    await user.update({
      password_hash,
      password_reset_token_hash: null,
      password_reset_expires_at: null,
    });

    // Respond immediately — SMTP round-trips are slow and should not block UX.
    res.json(generic);

    setImmediate(() => {
      sendTemporaryPasswordEmail(mailPayload).catch(async (mailError) => {
        console.error("Temporary password email failed:", mailError.message);
        try {
          const fresh = await User.findByPk(userId);
          if (fresh && fresh.password_hash === password_hash) {
            await fresh.update({ password_hash: previousHash });
          }
        } catch (rollbackError) {
          console.error("Temporary password rollback failed:", rollbackError.message);
        }
      });
    });
  } catch (error) {
    return next(error);
  }
};
