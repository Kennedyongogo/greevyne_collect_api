const { Op } = require("sequelize");
const { Form, Submission, User } = require("../models");
const { cleanSubmissionData } = require("../lib/formSchema");
const { canEnumeratorUse } = require("./formsController");
const { toCsv, toJson, toGeoJson, toXlsx } = require("../services/exporters");
const { toAnalysisZip } = require("../services/analysisExport");

const SUBMITTER = { model: User, as: "submitter", attributes: ["id", "name", "email"] };
const EXPORT_FORMATS = ["csv", "xlsx", "json", "geojson", "analysis"];

function notFound(res, what = "Submission") {
  return res.status(404).json({ success: false, message: `${what} not found` });
}

function parseDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function dateRangeWhere(query) {
  const from = parseDate(query.from);
  const to = parseDate(query.to);
  if (!from && !to) return {};
  const range = {};
  if (from) range[Op.gte] = from;
  if (to) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(query.to))) to.setUTCHours(23, 59, 59, 999);
    range[Op.lte] = to;
  }
  return { created_at: range };
}

function fileSlug(form) {
  const base = String(form.code || form.title || "form")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
  return `${base || "form"}_${new Date().toISOString().slice(0, 10)}`;
}

exports.createSubmission = async (req, res, next) => {
  try {
    const form = await Form.findByPk(req.params.id);
    if (!form || form.status === "draft") return notFound(res, "Form");
    if (form.status === "closed") {
      return res.status(409).json({ success: false, message: "This form is closed to new submissions" });
    }
    if (req.user?.role !== "enumerator") {
      return res.status(403).json({ success: false, message: "Data is collected by enumerators in the mobile app" });
    }
    if (!(await canEnumeratorUse(form, req.userId))) {
      return res.status(403).json({ success: false, message: "You are not assigned to this form" });
    }

    const clientUuid = req.body.client_uuid ? String(req.body.client_uuid).slice(0, 64) : null;
    if (clientUuid) {
      const existing = await Submission.findOne({ where: { client_uuid: clientUuid } });
      if (existing) {
        return res.json({ success: true, message: "Submission already received", data: existing, duplicate: true });
      }
    }

    const { data, errors } = cleanSubmissionData(form.schema, req.body.data);
    if (errors.length) {
      return res.status(422).json({ success: false, message: "Some answers need attention", errors });
    }

    const submission = await Submission.create({
      form_id: form.id,
      form_version: form.version,
      client_uuid: clientUuid,
      submitted_by: req.userId,
      data,
      started_at: parseDate(req.body.started_at),
      completed_at: parseDate(req.body.completed_at) || new Date(),
      device_info: req.body.device_info ? String(req.body.device_info).slice(0, 255) : null,
    });

    return res.status(201).json({ success: true, message: "Submission saved", data: submission });
  } catch (error) {
    return next(error);
  }
};

exports.listSubmissions = async (req, res, next) => {
  try {
    const form = await Form.findByPk(req.params.id, { attributes: ["id"] });
    if (!form) return notFound(res, "Form");

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 20));
    const where = { form_id: form.id, ...dateRangeWhere(req.query) };
    if (req.query.submitted_by) where.submitted_by = String(req.query.submitted_by);

    const { rows, count } = await Submission.findAndCountAll({
      where,
      include: [SUBMITTER],
      order: [["created_at", "DESC"]],
      limit,
      offset: (page - 1) * limit,
    });

    return res.json({
      success: true,
      data: rows,
      pagination: { total: count, page, limit, pages: Math.ceil(count / limit) || 1 },
    });
  } catch (error) {
    return next(error);
  }
};

exports.getSubmission = async (req, res, next) => {
  try {
    const submission = await Submission.findOne({
      where: { id: req.params.submissionId, form_id: req.params.id },
      include: [SUBMITTER],
    });
    if (!submission) return notFound(res);
    return res.json({ success: true, data: submission });
  } catch (error) {
    return next(error);
  }
};

exports.updateSubmission = async (req, res, next) => {
  try {
    const submission = await Submission.findOne({ where: { id: req.params.submissionId, form_id: req.params.id } });
    if (!submission) return notFound(res);
    const form = await Form.findByPk(req.params.id);

    const { data, errors } = cleanSubmissionData(form.schema, req.body.data);
    if (errors.length) {
      return res.status(422).json({ success: false, message: "Some answers need attention", errors });
    }
    await submission.update({ data });
    await submission.reload({ include: [SUBMITTER] });
    return res.json({ success: true, message: "Submission updated", data: submission });
  } catch (error) {
    return next(error);
  }
};

exports.deleteSubmission = async (req, res, next) => {
  try {
    const deleted = await Submission.destroy({ where: { id: req.params.submissionId, form_id: req.params.id } });
    if (!deleted) return notFound(res);
    return res.json({ success: true, message: "Submission deleted" });
  } catch (error) {
    return next(error);
  }
};

exports.mySubmissions = async (req, res, next) => {
  try {
    const where = { submitted_by: req.userId };
    if (req.query.form_id) where.form_id = String(req.query.form_id);
    const rows = await Submission.findAll({
      where,
      attributes: ["id", "form_id", "form_version", "client_uuid", "created_at"],
      include: [{ model: Form, as: "form", attributes: ["id", "title"] }],
      order: [["created_at", "DESC"]],
      limit: 200,
    });
    return res.json({ success: true, data: rows });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/forms/:id/export?format=csv|xlsx|json|geojson|analysis
 *   analysis → zip of tidy CSVs, codebook and README for R and Python
 *   labels=1  → write choice labels instead of codes
 *   table=key → (csv only) export one table in long format
 *   from / to → filter by submission date
 */
exports.exportSubmissions = async (req, res, next) => {
  try {
    const format = String(req.query.format || "xlsx").toLowerCase();
    if (!EXPORT_FORMATS.includes(format)) {
      return res.status(400).json({ success: false, message: `Format must be one of: ${EXPORT_FORMATS.join(", ")}` });
    }

    const form = await Form.findByPk(req.params.id);
    if (!form) return notFound(res, "Form");

    const submissions = await Submission.findAll({
      where: { form_id: form.id, ...dateRangeWhere(req.query) },
      include: [SUBMITTER],
      order: [["created_at", "ASC"]],
    });
    const plain = submissions.map((s) => s.get({ plain: true }));
    const useLabels = ["1", "true", "yes"].includes(String(req.query.labels || "").toLowerCase());
    const publicBase = (process.env.PUBLIC_API_URL || `${req.protocol}://${req.get("host")}/api`).replace(/\/+$/, "");
    const fileBaseUrl = `${publicBase}/files/`;
    const slug = fileSlug(form);

    if (format === "csv") {
      const tableKey = req.query.table ? String(req.query.table) : undefined;
      const csv = toCsv(form, plain, { useLabels, tableKey, fileBaseUrl });
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${slug}${tableKey ? `_${tableKey}` : ""}.csv"`);
      return res.send(csv);
    }
    if (format === "json") {
      res.setHeader("Content-Disposition", `attachment; filename="${slug}.json"`);
      return res.json(toJson(form, plain));
    }
    if (format === "analysis") {
      const zip = await toAnalysisZip(form, plain, {
        fileBaseUrl,
        from: req.query.from ? String(req.query.from) : "",
        to: req.query.to ? String(req.query.to) : "",
      });
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="${slug}_analysis.zip"`);
      return res.send(zip);
    }
    if (format === "geojson") {
      const geo = toGeoJson(form, plain, { useLabels, gpsKey: req.query.gps, fileBaseUrl });
      res.setHeader("Content-Type", "application/geo+json");
      res.setHeader("Content-Disposition", `attachment; filename="${slug}.geojson"`);
      return res.send(JSON.stringify(geo));
    }

    const buffer = await toXlsx(form, plain, { useLabels, fileBaseUrl });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${slug}.xlsx"`);
    return res.send(Buffer.from(buffer));
  } catch (error) {
    return next(error);
  }
};
