const { Op, fn, col } = require("sequelize");
const { sequelize, Form, Submission, User, FormAssignment } = require("../models");
const { validateSchema, listFields } = require("../lib/formSchema");

const CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/;
const STATUSES = ["draft", "published", "closed"];

function badRequest(res, message) {
  return res.status(400).json({ success: false, message });
}

function isAdmin(req) {
  return req.user?.role === "admin";
}

function questionCount(schema) {
  return listFields(schema || { sections: [] }).length;
}

function summarize(form, submissionCount = 0, assignedCount) {
  const json = form.toJSON ? form.toJSON() : form;
  return {
    id: json.id,
    title: json.title,
    code: json.code,
    description: json.description,
    status: json.status,
    version: json.version,
    published_at: json.published_at,
    created_at: json.created_at || json.createdAt,
    updated_at: json.updated_at || json.updatedAt,
    creator: json.creator ? { id: json.creator.id, name: json.creator.name } : null,
    section_count: (json.schema?.sections || []).length,
    question_count: questionCount(json.schema),
    submission_count: submissionCount,
    ...(assignedCount !== undefined ? { assigned_count: assignedCount } : {}),
  };
}

async function assignmentCounts(formIds) {
  if (!formIds.length) return {};
  const rows = await FormAssignment.findAll({
    attributes: ["form_id", [fn("COUNT", col("id")), "count"]],
    where: { form_id: formIds },
    group: ["form_id"],
    raw: true,
  });
  return Object.fromEntries(rows.map((r) => [r.form_id, Number(r.count)]));
}

async function assignedFormIds(userId) {
  const rows = await FormAssignment.findAll({ attributes: ["form_id"], where: { user_id: userId }, raw: true });
  return rows.map((r) => r.form_id);
}

/** Enumerators only see published forms assigned to them. */
async function canEnumeratorUse(form, userId) {
  if (!form || form.status !== "published") return false;
  return Boolean(await FormAssignment.findOne({ where: { form_id: form.id, user_id: userId } }));
}

exports.canEnumeratorUse = canEnumeratorUse;

async function submissionCounts(formIds) {
  if (!formIds.length) return {};
  const rows = await Submission.findAll({
    attributes: ["form_id", [fn("COUNT", col("id")), "count"]],
    where: { form_id: formIds },
    group: ["form_id"],
    raw: true,
  });
  return Object.fromEntries(rows.map((r) => [r.form_id, Number(r.count)]));
}

function readFormFields(body, current = {}) {
  const title = body.title != null ? String(body.title).trim() : current.title;
  const code = body.code !== undefined ? String(body.code || "").trim() || null : current.code ?? null;
  const description = body.description !== undefined ? String(body.description || "").trim() || null : current.description ?? null;
  const schema = body.schema !== undefined ? body.schema : current.schema || { sections: [] };

  if (!title) return { error: "Form title is required" };
  if (title.length > 200) return { error: "Form title must be 200 characters or fewer" };
  if (code && !CODE_PATTERN.test(code)) {
    return { error: "Form code may use letters, numbers, - and _ (max 60 characters)" };
  }
  validateSchema(schema);
  return { values: { title, code, description, schema } };
}

async function codeTaken(code, exceptId) {
  if (!code) return false;
  const existing = await Form.findOne({ where: { code } });
  return Boolean(existing && existing.id !== exceptId);
}

exports.listForms = async (req, res, next) => {
  try {
    const where = {};
    const search = String(req.query.search || "").trim();
    if (search) where.title = { [Op.iLike]: `%${search}%` };

    if (isAdmin(req)) {
      const status = String(req.query.status || "").trim();
      if (status) {
        if (!STATUSES.includes(status)) return badRequest(res, "Unknown status");
        where.status = status;
      }
    } else {
      where.status = "published";
      where.id = await assignedFormIds(req.userId);
    }

    const forms = await Form.findAll({
      where,
      include: [{ model: User, as: "creator", attributes: ["id", "name"] }],
      order: [["updated_at", "DESC"]],
    });
    const ids = forms.map((f) => f.id);
    const counts = await submissionCounts(ids);
    const assigned = isAdmin(req) ? await assignmentCounts(ids) : null;
    return res.json({
      success: true,
      data: forms.map((f) => summarize(f, counts[f.id] || 0, assigned ? assigned[f.id] || 0 : undefined)),
    });
  } catch (error) {
    return next(error);
  }
};

exports.getForm = async (req, res, next) => {
  try {
    const form = await Form.findByPk(req.params.id, {
      include: [{ model: User, as: "creator", attributes: ["id", "name"] }],
    });
    if (!form || (!isAdmin(req) && !(await canEnumeratorUse(form, req.userId)))) {
      return res.status(404).json({ success: false, message: "Form not found" });
    }
    const counts = await submissionCounts([form.id]);
    const assigned = isAdmin(req) ? (await assignmentCounts([form.id]))[form.id] || 0 : undefined;
    return res.json({ success: true, data: { ...summarize(form, counts[form.id] || 0, assigned), schema: form.schema } });
  } catch (error) {
    return next(error);
  }
};

exports.createForm = async (req, res, next) => {
  try {
    const { values, error } = readFormFields(req.body);
    if (error) return badRequest(res, error);
    if (await codeTaken(values.code)) return res.status(409).json({ success: false, message: "Form code already exists" });

    const form = await Form.create({ ...values, status: "draft", version: 1, created_by: req.userId });
    return res.status(201).json({ success: true, message: "Form created", data: { ...summarize(form), schema: form.schema } });
  } catch (error) {
    return next(error);
  }
};

exports.updateForm = async (req, res, next) => {
  try {
    const form = await Form.findByPk(req.params.id);
    if (!form) return res.status(404).json({ success: false, message: "Form not found" });

    const { values, error } = readFormFields(req.body, form);
    if (error) return badRequest(res, error);
    if (await codeTaken(values.code, form.id)) {
      return res.status(409).json({ success: false, message: "Form code already exists" });
    }

    const schemaChanged = JSON.stringify(values.schema) !== JSON.stringify(form.schema);
    const updates = { ...values };
    if (schemaChanged && form.status !== "draft") updates.version = form.version + 1;

    await form.update(updates);
    const counts = await submissionCounts([form.id]);
    return res.json({
      success: true,
      message: updates.version ? `Form saved as version ${updates.version}` : "Form saved",
      data: { ...summarize(form, counts[form.id] || 0), schema: form.schema },
    });
  } catch (error) {
    return next(error);
  }
};

exports.setStatus = async (req, res, next) => {
  try {
    const status = String(req.body.status || "");
    if (!STATUSES.includes(status)) return badRequest(res, "Status must be draft, published or closed");

    const form = await Form.findByPk(req.params.id);
    if (!form) return res.status(404).json({ success: false, message: "Form not found" });

    if (status === "published") {
      validateSchema(form.schema);
      if (questionCount(form.schema) === 0) return badRequest(res, "Add at least one question before publishing");
    }

    const updates = { status };
    if (status === "published" && !form.published_at) updates.published_at = new Date();
    await form.update(updates);

    const counts = await submissionCounts([form.id]);
    const messages = { published: "Form published", closed: "Form closed to new submissions", draft: "Form moved back to draft" };
    return res.json({ success: true, message: messages[status], data: summarize(form, counts[form.id] || 0) });
  } catch (error) {
    return next(error);
  }
};

exports.duplicateForm = async (req, res, next) => {
  try {
    const form = await Form.findByPk(req.params.id);
    if (!form) return res.status(404).json({ success: false, message: "Form not found" });

    const copy = await Form.create({
      title: `${form.title} (copy)`.slice(0, 200),
      code: null,
      description: form.description,
      schema: form.schema,
      status: "draft",
      version: 1,
      created_by: req.userId,
    });
    return res.status(201).json({ success: true, message: "Form duplicated", data: summarize(copy) });
  } catch (error) {
    return next(error);
  }
};

exports.deleteForm = async (req, res, next) => {
  try {
    const form = await Form.findByPk(req.params.id);
    if (!form) return res.status(404).json({ success: false, message: "Form not found" });

    await sequelize.transaction(async (transaction) => {
      await Submission.destroy({ where: { form_id: form.id }, transaction });
      await FormAssignment.destroy({ where: { form_id: form.id }, transaction });
      await form.destroy({ transaction });
    });
    return res.json({ success: true, message: "Form and its submissions deleted" });
  } catch (error) {
    return next(error);
  }
};

const ENUMERATOR_ATTRIBUTES = ["id", "name", "email", "phone"];

/** GET /api/forms/:id/assignments — every enumerator, with the ids currently assigned to this form. */
exports.getAssignments = async (req, res, next) => {
  try {
    const form = await Form.findByPk(req.params.id, { attributes: ["id"] });
    if (!form) return res.status(404).json({ success: false, message: "Form not found" });

    const [enumerators, assignments] = await Promise.all([
      User.findAll({ where: { role: "enumerator" }, attributes: ENUMERATOR_ATTRIBUTES, order: [["name", "ASC"]] }),
      FormAssignment.findAll({ where: { form_id: form.id }, attributes: ["user_id"], raw: true }),
    ]);
    return res.json({
      success: true,
      data: { assigned_ids: assignments.map((a) => a.user_id), enumerators },
    });
  } catch (error) {
    return next(error);
  }
};

/** PUT /api/forms/:id/assignments { user_ids: [] } — replaces the enumerators assigned to this form. */
exports.setAssignments = async (req, res, next) => {
  try {
    const form = await Form.findByPk(req.params.id, { attributes: ["id"] });
    if (!form) return res.status(404).json({ success: false, message: "Form not found" });

    if (!Array.isArray(req.body.user_ids)) return badRequest(res, "user_ids must be a list");
    const wanted = [...new Set(req.body.user_ids.map(String))];
    const users = wanted.length
      ? await User.findAll({ where: { id: wanted, role: "enumerator" }, attributes: ["id"], raw: true })
      : [];
    if (users.length !== wanted.length) return badRequest(res, "Only existing enumerator accounts can be assigned");

    await sequelize.transaction(async (transaction) => {
      const stale = wanted.length ? { form_id: form.id, user_id: { [Op.notIn]: wanted } } : { form_id: form.id };
      await FormAssignment.destroy({ where: stale, transaction });
      const existing = await FormAssignment.findAll({ where: { form_id: form.id }, attributes: ["user_id"], raw: true, transaction });
      const have = new Set(existing.map((a) => a.user_id));
      const toAdd = wanted.filter((id) => !have.has(id));
      if (toAdd.length) {
        await FormAssignment.bulkCreate(
          toAdd.map((user_id) => ({ form_id: form.id, user_id, assigned_by: req.userId })),
          { transaction }
        );
      }
    });

    return res.json({
      success: true,
      message: wanted.length ? `Assigned to ${wanted.length} enumerator${wanted.length === 1 ? "" : "s"}` : "All enumerators unassigned",
      data: { assigned_ids: wanted },
    });
  } catch (error) {
    return next(error);
  }
};
