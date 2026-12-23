const bcrypt = require("bcryptjs");
const { Op, fn, col } = require("sequelize");
const { User } = require("../models");

const VALID_ROLES = ["admin", "enumerator"];
const MIN_PASSWORD_LENGTH = 6;
const PUBLIC_ATTRIBUTES = { exclude: ["password_hash"] };

function publicUser(user) {
  const json = user.toJSON ? user.toJSON() : { ...user };
  delete json.password_hash;
  return json;
}

function badRequest(res, message) {
  return res.status(400).json({ success: false, message });
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 100;
}

function normalizePhone(value) {
  if (value == null) return null;
  const phone = String(value).replace(/[\s-]/g, "");
  return phone || null;
}

/** Validates name/email/phone/role from a request body; returns { values } or { error }. */
function readProfileFields(body, current = {}) {
  const name = body.name != null ? String(body.name).trim() : current.name;
  const email = body.email != null ? String(body.email).trim().toLowerCase() : current.email;
  const phone = body.phone !== undefined ? normalizePhone(body.phone) : current.phone ?? null;
  const role = body.role != null ? String(body.role).trim() : current.role;

  if (!name) return { error: "Name is required" };
  if (name.length > 120) return { error: "Name must be 120 characters or fewer" };
  if (!email || !isValidEmail(email)) return { error: "Enter a valid email address" };
  if (phone && !/^\+?\d{7,15}$/.test(phone)) {
    return { error: "Enter a valid phone number, for example +254712345678" };
  }
  if (!VALID_ROLES.includes(role)) return { error: "Role must be admin or enumerator" };

  return { values: { name, email, phone, role } };
}

async function emailTaken(email, exceptId) {
  const existing = await User.findOne({ where: { email } });
  return Boolean(existing && existing.id !== exceptId);
}

async function isLastAdmin(user) {
  if (user.role !== "admin") return false;
  return (await User.count({ where: { role: "admin" } })) <= 1;
}

async function roleCounts() {
  const rows = await User.findAll({
    attributes: ["role", [fn("COUNT", col("id")), "count"]],
    group: ["role"],
    raw: true,
  });
  const counts = { all: 0, admin: 0, enumerator: 0 };
  for (const row of rows) {
    counts[row.role] = Number(row.count);
    counts.all += Number(row.count);
  }
  return counts;
}

exports.listUsers = async (req, res, next) => {
  try {
    const role = req.query.role ? String(req.query.role).trim() : "";
    if (role && !VALID_ROLES.includes(role)) {
      return badRequest(res, "Role must be admin or enumerator");
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const search = String(req.query.search || "").trim();

    const where = {};
    if (role) where.role = role;
    if (search) {
      const like = `%${search}%`;
      where[Op.or] = [
        { name: { [Op.iLike]: like } },
        { email: { [Op.iLike]: like } },
        { phone: { [Op.iLike]: like } },
      ];
    }

    const [{ rows, count }, counts] = await Promise.all([
      User.findAndCountAll({
        where,
        attributes: PUBLIC_ATTRIBUTES,
        order: [["created_at", "DESC"]],
        limit,
        offset: (page - 1) * limit,
      }),
      roleCounts(),
    ]);

    return res.json({
      success: true,
      data: rows,
      counts,
      pagination: { total: count, page, limit, pages: Math.ceil(count / limit) || 1 },
    });
  } catch (error) {
    return next(error);
  }
};

exports.getStats = async (_req, res, next) => {
  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const [counts, newThisWeek, recent] = await Promise.all([
      roleCounts(),
      User.count({ where: { created_at: { [Op.gte]: sevenDaysAgo } } }),
      User.findAll({ attributes: PUBLIC_ATTRIBUTES, order: [["created_at", "DESC"]], limit: 5 }),
    ]);
    return res.json({ success: true, data: { counts, newThisWeek, recent } });
  } catch (error) {
    return next(error);
  }
};

exports.createUser = async (req, res, next) => {
  try {
    const { values, error } = readProfileFields({ role: "enumerator", ...req.body });
    if (error) return badRequest(res, error);

    const password = String(req.body.password || "");
    if (password.length < MIN_PASSWORD_LENGTH) {
      return badRequest(res, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
    }
    if (await emailTaken(values.email)) {
      return res.status(409).json({ success: false, message: "Email already exists" });
    }

    const user = await User.create({
      ...values,
      password_hash: await bcrypt.hash(password, 10),
    });

    return res.status(201).json({ success: true, message: "User created", data: publicUser(user) });
  } catch (error) {
    return next(error);
  }
};

exports.getUserById = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id, { attributes: PUBLIC_ATTRIBUTES });
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    return res.json({ success: true, data: user });
  } catch (error) {
    return next(error);
  }
};

exports.updateUser = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    const { values, error } = readProfileFields(req.body, user);
    if (error) return badRequest(res, error);

    if (user.id === req.userId && values.role !== user.role) {
      return badRequest(res, "You cannot change your own role");
    }
    if (values.role !== "admin" && (await isLastAdmin(user))) {
      return badRequest(res, "Cannot change the role of the last remaining admin");
    }
    if (await emailTaken(values.email, user.id)) {
      return res.status(409).json({ success: false, message: "Email already exists" });
    }

    const updates = { ...values };
    const password = req.body.password ? String(req.body.password) : "";
    if (password) {
      if (password.length < MIN_PASSWORD_LENGTH) {
        return badRequest(res, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
      }
      updates.password_hash = await bcrypt.hash(password, 10);
    }

    await user.update(updates);
    return res.json({ success: true, message: "User updated", data: publicUser(user) });
  } catch (error) {
    return next(error);
  }
};

exports.deleteUser = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    if (user.id === req.userId) return badRequest(res, "You cannot delete your own account");
    if (await isLastAdmin(user)) return badRequest(res, "Cannot delete the last remaining admin");

    await user.destroy();
    return res.json({ success: true, message: "User deleted" });
  } catch (error) {
    return next(error);
  }
};

exports.getMe = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.userId, { attributes: PUBLIC_ATTRIBUTES });
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    return res.json({ success: true, data: user });
  } catch (error) {
    return next(error);
  }
};

exports.updateMe = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.userId);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    const { role: _ignoredRole, ...body } = req.body;
    const { values, error } = readProfileFields(body, user);
    if (error) return badRequest(res, error);
    if (await emailTaken(values.email, user.id)) {
      return res.status(409).json({ success: false, message: "Email already exists" });
    }

    await user.update({ name: values.name, email: values.email, phone: values.phone });
    return res.json({ success: true, message: "Profile updated", data: publicUser(user) });
  } catch (error) {
    return next(error);
  }
};

exports.changeMyPassword = async (req, res, next) => {
  try {
    const currentPassword = String(req.body.current_password || "");
    const newPassword = String(req.body.new_password || "");

    if (!currentPassword || !newPassword) {
      return badRequest(res, "current_password and new_password are required");
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      return badRequest(res, `New password must be at least ${MIN_PASSWORD_LENGTH} characters`);
    }

    const user = await User.findByPk(req.userId);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    const ok = await bcrypt.compare(currentPassword, user.password_hash || "");
    if (!ok) return res.status(401).json({ success: false, message: "Current password is incorrect" });

    await user.update({ password_hash: await bcrypt.hash(newPassword, 10) });
    return res.json({ success: true, message: "Password updated" });
  } catch (error) {
    return next(error);
  }
};
