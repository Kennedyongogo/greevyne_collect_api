/**
 * Form definition format (stored in forms.schema):
 *
 * {
 *   sections: [
 *     { id: "a", title: "Farm and plot identification", description?: "", fields: [Field] }
 *   ]
 * }
 *
 * Field: {
 *   key: "county",                 // variable name used in data and exports (unique per form)
 *   label: "County",
 *   type: one of FIELD_TYPES,
 *   required?: boolean,
 *   hint?: string, unit?: string,
 *   options?: [{ value, label }],  // select_one / select_multiple
 *   min?: number, max?: number,    // integer / decimal
 *   max_photos?: 1..10,            // image (default 1); answer is [{ path, size?, captured_at? }]
 *   relevant?: { match: "all" | "any", rules: [{ field, op, value }] },
 *   table?: {                      // type === "table"
 *     rows: { mode: "fixed", label: "Year", items: [{ value, label }] } | { mode: "repeat", label: "Row", min?, max? },
 *     columns: [Field]             // column fields; rules may reference sibling columns or earlier fields
 *   }
 * }
 *
 * Submission data: { [key]: value }. Table values are arrays of row objects; fixed-row tables carry `_row`.
 */

const { isStoredPhoto } = require("../services/photoStore");

const FIELD_TYPES = [
  "text",
  "textarea",
  "integer",
  "decimal",
  "date",
  "month",
  "select_one",
  "select_multiple",
  "yes_no",
  "gps",
  "image",
  "note",
  "table",
];
const MAX_PHOTOS = 10;
const COLUMN_TYPES = ["text", "textarea", "integer", "decimal", "date", "month", "select_one", "select_multiple", "yes_no"];
const RULE_OPS = ["equals", "not_equals", "in", "not_in", "contains", "answered", "not_answered", "gt", "gte", "lt", "lte"];
const KEY_PATTERN = /^[a-z][a-z0-9_]{0,62}$/;
const MAX_TEXT = 5000;
const MAX_REPEAT_ROWS = 500;
const YES_NO_OPTIONS = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

class SchemaError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

function isBlank(value) {
  if (value === undefined || value === null) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

function optionsFor(field) {
  return field.type === "yes_no" ? YES_NO_OPTIONS : field.options || [];
}

/* ------------------------------------------------------------------ */
/* Schema validation                                                   */
/* ------------------------------------------------------------------ */

function checkOptions(field, where) {
  if (!Array.isArray(field.options) || field.options.length === 0) {
    throw new SchemaError(`${where}: add at least one option`);
  }
  const seen = new Set();
  for (const option of field.options) {
    const value = String(option?.value ?? "").trim();
    if (!value) throw new SchemaError(`${where}: every option needs a value`);
    if (seen.has(value)) throw new SchemaError(`${where}: duplicate option value "${value}"`);
    seen.add(value);
  }
}

function checkRules(field, where, knownKeys) {
  if (!field.relevant) return;
  const rules = field.relevant.rules;
  if (!Array.isArray(rules) || rules.length === 0) {
    throw new SchemaError(`${where}: a display condition needs at least one rule`);
  }
  for (const rule of rules) {
    if (!RULE_OPS.includes(rule?.op)) throw new SchemaError(`${where}: unknown condition operator "${rule?.op}"`);
    if (!knownKeys.has(rule.field)) {
      throw new SchemaError(`${where}: condition refers to "${rule.field}", which must be a question asked earlier`);
    }
  }
}

function checkField(field, where, knownKeys, { allowedTypes = FIELD_TYPES } = {}) {
  if (!field || typeof field !== "object") throw new SchemaError(`${where}: invalid question`);
  if (!KEY_PATTERN.test(field.key || "")) {
    throw new SchemaError(
      `${where}: variable name "${field.key || ""}" must start with a letter and use only lowercase letters, numbers and _`
    );
  }
  if (!String(field.label || "").trim()) throw new SchemaError(`${where}: question text is required`);
  if (!allowedTypes.includes(field.type)) throw new SchemaError(`${where}: type "${field.type}" is not allowed here`);
  if (["select_one", "select_multiple"].includes(field.type)) checkOptions(field, where);
  if (field.type === "gps" && field.geometry != null && field.geometry !== "point") {
    throw new SchemaError(`${where}: only point geometry is supported`);
  }
  if (field.type === "image" && field.max_photos != null) {
    const max = Number(field.max_photos);
    if (!Number.isInteger(max) || max < 1 || max > MAX_PHOTOS) {
      throw new SchemaError(`${where}: number of photos must be between 1 and ${MAX_PHOTOS}`);
    }
  }
  if (field.min != null && field.max != null && Number(field.min) > Number(field.max)) {
    throw new SchemaError(`${where}: minimum is greater than maximum`);
  }
  checkRules(field, where, knownKeys);
}

/** Throws SchemaError with a readable message when the definition is invalid. */
function validateSchema(schema) {
  if (!schema || !Array.isArray(schema.sections)) throw new SchemaError("Form must have a sections list");
  const sectionIds = new Set();
  const formKeys = new Set();

  schema.sections.forEach((section, sIdx) => {
    const sWhere = `Section ${sIdx + 1}`;
    if (!String(section?.title || "").trim()) throw new SchemaError(`${sWhere}: title is required`);
    if (!section.id || sectionIds.has(section.id)) throw new SchemaError(`${sWhere}: section id must be unique`);
    sectionIds.add(section.id);
    if (!Array.isArray(section.fields)) throw new SchemaError(`${sWhere}: questions list is missing`);

    section.fields.forEach((field, fIdx) => {
      const where = `${section.title} › question ${fIdx + 1}${field?.label ? ` (${field.label})` : ""}`;
      checkField(field, where, formKeys);
      if (formKeys.has(field.key)) throw new SchemaError(`${where}: variable name "${field.key}" is already used`);

      if (field.type === "table") {
        const table = field.table;
        if (!table || !table.rows || !Array.isArray(table.columns) || table.columns.length === 0) {
          throw new SchemaError(`${where}: a table needs rows and at least one column`);
        }
        if (table.rows.mode === "fixed") {
          const items = table.rows.items;
          if (!Array.isArray(items) || items.length === 0) throw new SchemaError(`${where}: add at least one row`);
          const rowValues = new Set();
          for (const item of items) {
            const value = String(item?.value ?? "").trim();
            if (!value || rowValues.has(value)) throw new SchemaError(`${where}: row values must be unique and not empty`);
            rowValues.add(value);
          }
        } else if (table.rows.mode !== "repeat") {
          throw new SchemaError(`${where}: rows must be "fixed" or "repeat"`);
        }

        const columnKeys = new Set();
        table.columns.forEach((column, cIdx) => {
          const cWhere = `${where} › column ${cIdx + 1}${column?.label ? ` (${column.label})` : ""}`;
          const scope = new Set([...formKeys, ...columnKeys]);
          checkField(column, cWhere, scope, { allowedTypes: COLUMN_TYPES });
          if (columnKeys.has(column.key) || column.key === "_row") {
            throw new SchemaError(`${cWhere}: column variable name "${column.key}" is already used`);
          }
          columnKeys.add(column.key);
        });
      }

      formKeys.add(field.key);
    });
  });
}

/* ------------------------------------------------------------------ */
/* Display conditions                                                  */
/* ------------------------------------------------------------------ */

function compareNumber(a, b, op) {
  const x = Number(a);
  const y = Number(b);
  if (Number.isNaN(x) || Number.isNaN(y)) return false;
  if (op === "gt") return x > y;
  if (op === "gte") return x >= y;
  if (op === "lt") return x < y;
  return x <= y;
}

function ruleMatches(rule, values) {
  const actual = values[rule.field];
  const expected = rule.value;
  const list = Array.isArray(expected) ? expected.map(String) : [String(expected ?? "")];
  switch (rule.op) {
    case "answered":
      return !isBlank(actual);
    case "not_answered":
      return isBlank(actual);
    case "equals":
      return !isBlank(actual) && String(actual) === String(expected);
    case "not_equals":
      return isBlank(actual) || String(actual) !== String(expected);
    case "in":
      return !isBlank(actual) && list.includes(String(actual));
    case "not_in":
      return isBlank(actual) || !list.includes(String(actual));
    case "contains":
      return Array.isArray(actual) && actual.map(String).includes(String(expected));
    case "gt":
    case "gte":
    case "lt":
    case "lte":
      return !isBlank(actual) && compareNumber(actual, expected, rule.op);
    default:
      return false;
  }
}

/** True when the field should be shown/answered given the answers in `values`. */
function isRelevant(field, values) {
  const relevant = field.relevant;
  if (!relevant || !Array.isArray(relevant.rules) || relevant.rules.length === 0) return true;
  const results = relevant.rules.map((rule) => ruleMatches(rule, values));
  return relevant.match === "any" ? results.some(Boolean) : results.every(Boolean);
}

/* ------------------------------------------------------------------ */
/* Answer validation                                                   */
/* ------------------------------------------------------------------ */

function coerceValue(field, raw) {
  switch (field.type) {
    case "text":
    case "textarea": {
      const value = String(raw).trim();
      if (value.length > MAX_TEXT) return { error: `must be ${MAX_TEXT} characters or fewer` };
      return { value };
    }
    case "integer":
    case "decimal": {
      const value = Number(raw);
      if (!Number.isFinite(value)) return { error: "must be a number" };
      if (field.type === "integer" && !Number.isInteger(value)) return { error: "must be a whole number" };
      if (field.min != null && value < Number(field.min)) return { error: `must be at least ${field.min}` };
      if (field.max != null && value > Number(field.max)) return { error: `must be at most ${field.max}` };
      return { value };
    }
    case "date": {
      const value = String(raw).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) return { error: "must be a date (YYYY-MM-DD)" };
      return { value };
    }
    case "month": {
      const value = String(raw).slice(0, 7);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return { error: "must be a month (YYYY-MM)" };
      return { value };
    }
    case "select_one":
    case "yes_no": {
      const value = String(raw);
      if (!optionsFor(field).some((o) => String(o.value) === value)) return { error: "is not one of the choices" };
      return { value };
    }
    case "select_multiple": {
      const list = Array.isArray(raw) ? raw.map(String) : String(raw).split(/\s+/).filter(Boolean);
      const allowed = new Set(optionsFor(field).map((o) => String(o.value)));
      if (list.some((v) => !allowed.has(v))) return { error: "contains an unknown choice" };
      return { value: [...new Set(list)] };
    }
    case "gps": {
      const lat = Number(raw?.lat);
      const lng = Number(raw?.lng);
      if (!Number.isFinite(lat) || lat < -90 || lat > 90) return { error: "latitude must be between -90 and 90" };
      if (!Number.isFinite(lng) || lng < -180 || lng > 180) return { error: "longitude must be between -180 and 180" };
      const value = { lat, lng };
      if (raw.alt != null && raw.alt !== "" && Number.isFinite(Number(raw.alt))) value.alt = Number(raw.alt);
      if (raw.accuracy != null && raw.accuracy !== "" && Number.isFinite(Number(raw.accuracy))) {
        value.accuracy = Number(raw.accuracy);
      }
      if (raw.captured_at && !Number.isNaN(new Date(raw.captured_at).getTime())) {
        value.captured_at = new Date(raw.captured_at).toISOString();
      }
      return { value };
    }
    case "image": {
      const list = Array.isArray(raw) ? raw : [raw];
      const max = Number(field.max_photos) || 1;
      if (list.length > max) return { error: `allows at most ${max} photo${max === 1 ? "" : "s"}` };
      const value = [];
      for (const item of list) {
        if (!isStoredPhoto(item?.path)) return { error: "has a photo that was not uploaded" };
        const photo = { path: item.path };
        if (Number.isFinite(Number(item.size)) && item.size !== "") photo.size = Number(item.size);
        if (item.captured_at && !Number.isNaN(new Date(item.captured_at).getTime())) {
          photo.captured_at = new Date(item.captured_at).toISOString();
        }
        value.push(photo);
      }
      return { value };
    }
    default:
      return { value: raw };
  }
}

function cleanRow(columns, rawRow, scope, rowLabel, fieldLabel, errors, requireCells) {
  const row = {};
  const context = { ...scope };
  let answered = false;
  for (const column of columns) {
    if (!isRelevant(column, context)) continue;
    const raw = rawRow?.[column.key];
    if (isBlank(raw)) continue;
    const { value, error } = coerceValue(column, raw);
    if (error) {
      errors.push({ field: fieldLabel, message: `${rowLabel} › ${column.label} ${error}` });
      continue;
    }
    row[column.key] = value;
    context[column.key] = value;
    answered = true;
  }
  if (requireCells || answered) {
    for (const column of columns) {
      if (column.required && isRelevant(column, context) && isBlank(row[column.key])) {
        errors.push({ field: fieldLabel, message: `${rowLabel} › ${column.label} is required` });
      }
    }
  }
  return { row, answered };
}

function cleanTable(field, raw, scope, errors) {
  const { rows, columns } = field.table;
  const input = Array.isArray(raw) ? raw : [];

  if (rows.mode === "fixed") {
    const byRow = new Map(input.map((r) => [String(r?._row), r]));
    const out = [];
    for (const item of rows.items) {
      const { row, answered } = cleanRow(
        columns,
        byRow.get(String(item.value)),
        scope,
        item.label || item.value,
        field.label,
        errors,
        Boolean(field.required)
      );
      if (answered) out.push({ _row: String(item.value), ...row });
    }
    return out;
  }

  const max = Math.min(Number(rows.max) || MAX_REPEAT_ROWS, MAX_REPEAT_ROWS);
  if (input.length > max) errors.push({ field: field.label, message: `allows at most ${max} rows` });
  const out = [];
  input.slice(0, max).forEach((rawRow, idx) => {
    const { row, answered } = cleanRow(columns, rawRow, scope, `Row ${idx + 1}`, field.label, errors, false);
    if (answered) out.push(row);
  });
  if (rows.min && out.length < Number(rows.min)) {
    errors.push({ field: field.label, message: `needs at least ${rows.min} rows` });
  }
  return out;
}

/**
 * Validates answers against the form definition, dropping answers to questions hidden by conditions.
 * Returns { data, errors } where errors is [{ field, message }].
 */
function cleanSubmissionData(schema, rawData) {
  const input = rawData && typeof rawData === "object" ? rawData : {};
  const data = {};
  const errors = [];

  for (const section of schema.sections || []) {
    for (const field of section.fields || []) {
      if (field.type === "note") continue;
      if (!isRelevant(field, data)) continue;

      if (field.type === "table") {
        const rows = cleanTable(field, input[field.key], data, errors);
        if (rows.length) data[field.key] = rows;
        else if (field.required) errors.push({ field: field.label, message: "needs at least one answered row" });
        continue;
      }

      const raw = input[field.key];
      if (isBlank(raw) || (field.type === "gps" && isBlank(raw?.lat) && isBlank(raw?.lng))) {
        if (field.required) errors.push({ field: field.label, message: "is required" });
        continue;
      }
      const { value, error } = coerceValue(field, raw);
      if (error) errors.push({ field: field.label, message: `${field.label} ${error}` });
      else data[field.key] = value;
    }
  }

  return { data, errors };
}

/** All non-note fields in form order, with their section. */
function listFields(schema) {
  const out = [];
  for (const section of schema.sections || []) {
    for (const field of section.fields || []) {
      if (field.type !== "note") out.push({ section, field });
    }
  }
  return out;
}

module.exports = {
  FIELD_TYPES,
  MAX_PHOTOS,
  COLUMN_TYPES,
  RULE_OPS,
  SchemaError,
  validateSchema,
  isRelevant,
  cleanSubmissionData,
  listFields,
  optionsFor,
  isBlank,
};
