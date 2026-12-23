const { Op, fn, col } = require("sequelize");
const { Form, Submission, User } = require("../models");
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

function summarize(form, submissionCount = 0) {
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
  };
}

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
    }

    const forms = await Form.findAll({
      where,
      include: [{ model: User, as: "creator", attributes: ["id", "name"] }],
      order: [["updated_at", "DESC"]],
    });
    const counts = await submissionCounts(forms.map((f) => f.id));
    return res.json({ success: true, data: forms.map((f) => summarize(f, counts[f.id] || 0)) });
  } catch (error) {
    return next(error);
  }
};

exports.getForm = async (req, res, next) => {
  try {
    const form = await Form.findByPk(req.params.id, {
      include: [{ model: User, as: "creator", attributes: ["id", "name"] }],
    });
    if (!form || (!isAdmin(req) && form.status !== "published")) {
      return res.status(404).json({ success: false, message: "Form not found" });
    }
    const counts = await submissionCounts([form.id]);
    return res.json({ success: true, data: { ...summarize(form, counts[form.id] || 0), schema: form.schema } });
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

    await Submission.destroy({ where: { form_id: form.id } });
    await form.destroy();
    return res.json({ success: true, message: "Form and its submissions deleted" });
  } catch (error) {
    return next(error);
  }
};
