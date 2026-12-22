const { Transporter, TransporterMember, User } = require("../models");

exports.createTransporter = async (req, res, next) => {
  try {
    const ownerUserId = req.body.owner_user_id || req.userId;
    const type = req.body.type || "individual";
    const legal_name = req.body.legal_name;
    if (!legal_name) {
      return res.status(400).json({ success: false, message: "legal_name is required" });
    }

    const transporter = await Transporter.create({
      ...req.body,
      type,
      legal_name,
      owner_user_id: ownerUserId,
      verification_status: req.body.verification_status || "pending",
      is_active: req.body.is_active !== undefined ? req.body.is_active : true,
    });

    await TransporterMember.findOrCreate({
      where: { transporter_id: transporter.id, user_id: ownerUserId },
      defaults: {
        member_role: "owner",
        is_active: true,
      },
    });

    res.status(201).json({ success: true, data: transporter });
  } catch (error) {
    next(error);
  }
};

exports.listTransporters = async (_req, res, next) => {
  try {
    const rows = await Transporter.findAll({
      include: [
        { model: User, as: "owner", attributes: ["id", "full_name", "email", "phone", "role"] },
        { model: TransporterMember, as: "members" },
      ],
      order: [["created_at", "DESC"]],
    });
    res.json({ success: true, data: rows });
  } catch (error) {
    next(error);
  }
};

exports.addMember = async (req, res, next) => {
  try {
    const transporter = await Transporter.findByPk(req.params.id);
    if (!transporter) return res.status(404).json({ success: false, message: "Transporter not found" });
    if (!req.body.user_id) {
      return res.status(400).json({ success: false, message: "user_id is required" });
    }

    const [member] = await TransporterMember.findOrCreate({
      where: {
        transporter_id: transporter.id,
        user_id: req.body.user_id,
      },
      defaults: {
        member_role: req.body.member_role || "driver",
        is_active: true,
      },
    });

    res.status(201).json({ success: true, data: member });
  } catch (error) {
    next(error);
  }
};
