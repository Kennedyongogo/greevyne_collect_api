const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { User } = require("../models");
const config = require("../config/config");
const { sendTemporaryPasswordEmail } = require("../services/mailService");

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

function serializeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
  };
}

exports.register = async (req, res, next) => {
  try {
    const name = String(req.body.name || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const role = "enumerator";

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "name, email, and password are required",
      });
    }

    const existing = await User.findOne({ where: { email } });
    if (existing) return res.status(409).json({ success: false, message: "Email already exists" });

    const password_hash = await bcrypt.hash(password, 10);
    const user = await User.create({
      name,
      email,
      password_hash,
      role,
    });

    return res.status(201).json({
      success: true,
      message: "Account created. You can log in now.",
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

    const user = await User.findOne({ where: { email } });
    if (!user) return res.status(401).json({ success: false, message: "Invalid credentials" });

    const ok = await bcrypt.compare(password, user.password_hash || "");
    if (!ok) return res.status(401).json({ success: false, message: "Invalid credentials" });

    const token = signUserToken(user.id);

    return res.json({
      success: true,
      token,
      user: serializeUser(user),
    });
  } catch (error) {
    return next(error);
  }
};

exports.logout = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.userId);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    return res.json({
      success: true,
      message: "Signed out",
    });
  } catch (error) {
    return next(error);
  }
};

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

    const allowedRoles = new Set(["admin", "enumerator"]);
    const user = await User.findOne({ where: { email } });
    if (!user || !allowedRoles.has(user.role)) {
      return res.json(generic);
    }

    const temporaryPassword = generateTemporaryPassword(12);
    const password_hash = await bcrypt.hash(temporaryPassword, 8);
    const previousHash = user.password_hash;
    const userId = user.id;
    const mailPayload = {
      to: user.email,
      fullName: user.name,
      temporaryPassword,
      role: user.role,
    };

    await user.update({ password_hash });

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
