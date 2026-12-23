const ExcelJS = require("exceljs");
const { listFields, optionsFor, isBlank } = require("../lib/formSchema");

const BRAND_TEAL = "FF0F3D3E";
const BRAND_CREAM = "FFF3F7F5";

const TYPE_LABELS = {
  text: "Text",
  textarea: "Long text",
  integer: "Whole number",
  decimal: "Decimal number",
  date: "Date (YYYY-MM-DD)",
  month: "Month (YYYY-MM)",
  select_one: "Single choice",
  select_multiple: "Multiple choice",
  yes_no: "Yes / No",
  gps: "Geometry (point)",
  image: "Photo(s)",
  table: "Table",
};

const OP_TEXT = {
  equals: "=",
  not_equals: "≠",
  in: "is one of",
  not_in: "is not one of",
  contains: "includes",
  answered: "is answered",
  not_answered: "is not answered",
  gt: ">",
  gte: "≥",
  lt: "<",
  lte: "≤",
};

function conditionText(field) {
  const rules = field.relevant?.rules;
  if (!rules?.length) return "";
  const joiner = field.relevant.match === "any" ? " OR " : " AND ";
  return rules
    .map((r) => {
      const value = ["answered", "not_answered"].includes(r.op) ? "" : ` ${Array.isArray(r.value) ? r.value.join(", ") : r.value}`;
      return `${r.field} ${OP_TEXT[r.op] || r.op}${value}`;
    })
    .join(joiner);
}

function choiceLabel(field, value, useLabels) {
  if (!useLabels) return value;
  const option = optionsFor(field).find((o) => String(o.value) === String(value));
  return option ? option.label : value;
}

/** Formats a single answer for a flat cell. */
function cellValue(field, value, useLabels) {
  if (isBlank(value)) return null;
  if (field.type === "select_multiple") {
    return value.map((v) => choiceLabel(field, v, useLabels)).join(useLabels ? "; " : " ");
  }
  if (field.type === "select_one" || field.type === "yes_no") return choiceLabel(field, value, useLabels);
  return value;
}

/** Columns for a flat, one-row-per-item layout of `fields`, reading answers via `pick(item)`. */
function flatColumns(fields, { prefix = "", labelPrefix = "", section = "", pick, useLabels, fileBaseUrl = "" }) {
  const columns = [];
  for (const field of fields) {
    const key = `${prefix}${field.key}`;
    const label = `${labelPrefix}${field.label}${field.unit ? ` (${field.unit})` : ""}`;
    const read = (item) => pick(item)?.[field.key];

    if (field.type === "image") {
      const photos = (item) => (Array.isArray(read(item)) ? read(item) : []);
      columns.push({
        key,
        label: `${label} – photo links`,
        section,
        get: (item) => photos(item).map((p) => `${fileBaseUrl}${p.path}`).join(" ") || null,
      });
      columns.push({ key: `${key}_count`, label: `${label} – number of photos`, section, get: (item) => photos(item).length });
      continue;
    }

    if (field.type === "gps") {
      for (const [part, name] of [
        ["lat", "latitude"],
        ["lng", "longitude"],
        ["alt", "altitude"],
        ["accuracy", "accuracy"],
        ["captured_at", "captured_at"],
      ]) {
        columns.push({ key: `${key}_${name}`, label: `${label} – ${name}`, section, get: (item) => read(item)?.[part] ?? null });
      }
      continue;
    }

    columns.push({ key, label, section, get: (item) => cellValue(field, read(item), useLabels) });

    if (field.type === "select_multiple") {
      for (const option of optionsFor(field)) {
        columns.push({
          key: `${key}_${option.value}`,
          label: `${label} – ${option.label}`,
          section,
          get: (item) => {
            const value = read(item);
            return Array.isArray(value) ? (value.map(String).includes(String(option.value)) ? 1 : 0) : null;
          },
        });
      }
    }
  }
  return columns;
}

/** Builds the export layout: wide main columns, long sheets per table, and the codebook. */
function buildLayout(form, { useLabels = false, fileBaseUrl = "" } = {}) {
  const schema = form.schema || { sections: [] };
  const meta = [
    { key: "submission_id", label: "Submission ID", section: "Metadata", get: (s) => s.id },
    { key: "submitted_at", label: "Submitted at", section: "Metadata", get: (s) => s.created_at || s.createdAt },
    { key: "submitted_by", label: "Submitted by", section: "Metadata", get: (s) => s.submitter?.name || null },
    { key: "form_version", label: "Form version", section: "Metadata", get: (s) => s.form_version },
  ];

  const main = [...meta];
  const tables = [];
  const codebook = [];

  for (const { section, field } of listFields(schema)) {
    const sectionTitle = section.title;
    const condition = conditionText(field);

    if (field.type !== "table") {
      main.push(...flatColumns([field], { section: sectionTitle, pick: (s) => s.data, useLabels, fileBaseUrl }));
      codebook.push({ field, section: sectionTitle, variable: field.key, condition });
      continue;
    }

    const { rows, columns } = field.table;
    codebook.push({ field, section: sectionTitle, variable: field.key, condition });
    for (const column of columns) {
      codebook.push({
        field: column,
        section: sectionTitle,
        variable: `${field.key}.${column.key}`,
        condition: conditionText(column),
        tableLabel: field.label,
      });
    }

    if (rows.mode === "fixed") {
      for (const item of rows.items) {
        const rowValue = String(item.value);
        main.push(
          ...flatColumns(columns, {
            prefix: `${field.key}_${rowValue}_`,
            labelPrefix: `${field.label} [${item.label || rowValue}] – `,
            section: sectionTitle,
            pick: (s) => (s.data?.[field.key] || []).find((r) => String(r._row) === rowValue),
            useLabels,
          })
        );
      }
    } else {
      main.push({
        key: `${field.key}_count`,
        label: `${field.label} – number of rows`,
        section: sectionTitle,
        get: (s) => (Array.isArray(s.data?.[field.key]) ? s.data[field.key].length : 0),
      });
    }

    const rowHeader = rows.label || (rows.mode === "fixed" ? "Row" : "Row no.");
    tables.push({
      key: field.key,
      title: field.label,
      section: sectionTitle,
      columns: [
        { key: "submission_id", label: "Submission ID", get: (r) => r.submission.id },
        { key: "row", label: rowHeader, get: (r) => r.rowLabel },
        ...flatColumns(columns, { section: sectionTitle, pick: (r) => r.row, useLabels }),
      ],
      rowsFor: (submission) => {
        const list = Array.isArray(submission.data?.[field.key]) ? submission.data[field.key] : [];
        if (rows.mode === "fixed") {
          return rows.items
            .map((item) => ({ item, row: list.find((r) => String(r._row) === String(item.value)) }))
            .filter(({ row }) => row)
            .map(({ item, row }) => ({ submission, row, rowLabel: item.label || item.value }));
        }
        return list.map((row, idx) => ({ submission, row, rowLabel: idx + 1 }));
      },
    });
  }

  return { main, tables, codebook };
}

function formatDateCell(value) {
  if (value instanceof Date) return value.toISOString();
  return value;
}

/* ------------------------------------------------------------------ */
/* CSV                                                                 */
/* ------------------------------------------------------------------ */

function csvEscape(value) {
  if (value === null || value === undefined) return "";
  const text = String(formatDateCell(value));
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Main wide CSV, or the long CSV for one table when `tableKey` is given. Includes a UTF-8 BOM for Excel. */
function toCsv(form, submissions, { useLabels, tableKey, fileBaseUrl } = {}) {
  const layout = buildLayout(form, { useLabels, fileBaseUrl });
  let columns;
  let rows;
  if (tableKey) {
    const table = layout.tables.find((t) => t.key === tableKey);
    if (!table) {
      const error = new Error(`Table "${tableKey}" not found in this form`);
      error.status = 404;
      throw error;
    }
    columns = table.columns;
    rows = submissions.flatMap((s) => table.rowsFor(s));
  } else {
    columns = layout.main;
    rows = submissions;
  }
  const lines = [columns.map((c) => csvEscape(c.key)).join(",")];
  for (const row of rows) lines.push(columns.map((c) => csvEscape(c.get(row))).join(","));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/* ------------------------------------------------------------------ */
/* JSON / GeoJSON                                                      */
/* ------------------------------------------------------------------ */

function toJson(form, submissions) {
  return {
    form: {
      id: form.id,
      code: form.code,
      title: form.title,
      version: form.version,
      exported_at: new Date().toISOString(),
      schema: form.schema,
    },
    count: submissions.length,
    submissions: submissions.map((s) => ({
      id: s.id,
      form_version: s.form_version,
      submitted_at: s.created_at || s.createdAt,
      submitted_by: s.submitter ? { id: s.submitter.id, name: s.submitter.name, email: s.submitter.email } : null,
      started_at: s.started_at,
      completed_at: s.completed_at,
      data: s.data,
    })),
  };
}

/** Points from the first GPS question (or `gpsKey`), with the flat answers as properties. */
function toGeoJson(form, submissions, { useLabels, gpsKey, fileBaseUrl } = {}) {
  const gpsField = listFields(form.schema).find(({ field }) => field.type === "gps" && (!gpsKey || field.key === gpsKey));
  if (!gpsField) {
    const error = new Error("This form has no GPS question to map");
    error.status = 400;
    throw error;
  }
  const { main } = buildLayout(form, { useLabels, fileBaseUrl });
  const key = gpsField.field.key;
  return {
    type: "FeatureCollection",
    name: form.title,
    features: submissions
      .filter((s) => Number.isFinite(s.data?.[key]?.lat) && Number.isFinite(s.data?.[key]?.lng))
      .map((s) => {
        const point = s.data[key];
        const coordinates = [point.lng, point.lat];
        if (Number.isFinite(point.alt)) coordinates.push(point.alt);
        const properties = {};
        for (const column of main) properties[column.key] = formatDateCell(column.get(s));
        return { type: "Feature", geometry: { type: "Point", coordinates }, properties };
      }),
  };
}

/* ------------------------------------------------------------------ */
/* Excel                                                               */
/* ------------------------------------------------------------------ */

function sheetName(title, used) {
  let base = String(title).replace(/[\\/?*[\]:]/g, " ").replace(/\s+/g, " ").trim().slice(0, 28) || "Sheet";
  let name = base;
  let n = 2;
  while (used.has(name.toLowerCase())) {
    name = `${base.slice(0, 26)} ${n}`;
    n += 1;
  }
  used.add(name.toLowerCase());
  return name;
}

function styleHeaderRows(sheet, columnCount) {
  const keyRow = sheet.getRow(1);
  const labelRow = sheet.getRow(2);
  for (let c = 1; c <= columnCount; c += 1) {
    Object.assign(keyRow.getCell(c), {
      font: { bold: true, color: { argb: "FFFFFFFF" } },
      fill: { type: "pattern", pattern: "solid", fgColor: { argb: BRAND_TEAL } },
      alignment: { vertical: "middle" },
    });
    Object.assign(labelRow.getCell(c), {
      font: { italic: true, color: { argb: "FF2F6F6A" }, size: 9 },
      fill: { type: "pattern", pattern: "solid", fgColor: { argb: BRAND_CREAM } },
      alignment: { wrapText: true, vertical: "top" },
    });
  }
  keyRow.height = 20;
  labelRow.height = 42;
  sheet.views = [{ state: "frozen", xSplit: 1, ySplit: 2 }];
}

function addDataSheet(workbook, name, columns, rows) {
  const sheet = workbook.addWorksheet(name);
  sheet.columns = columns.map((c) => ({ key: c.key, width: Math.min(Math.max(c.key.length + 2, 14), 40) }));
  sheet.addRow(columns.map((c) => c.key));
  sheet.addRow(columns.map((c) => c.label));
  for (const row of rows) sheet.addRow(columns.map((c) => formatDateCell(c.get(row))));
  styleHeaderRows(sheet, columns.length);
  return sheet;
}

async function toXlsx(form, submissions, { useLabels, fileBaseUrl } = {}) {
  const layout = buildLayout(form, { useLabels, fileBaseUrl });
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Greevyne Collect";
  workbook.created = new Date();
  const used = new Set();

  const about = workbook.addWorksheet(sheetName("About", used));
  about.columns = [{ width: 26 }, { width: 80 }];
  const aboutRows = [
    ["Form", form.title],
    ["Form code", form.code || ""],
    ["Form version", form.version],
    ["Exported at", new Date().toISOString()],
    ["Submissions", submissions.length],
    ["Answer format", useLabels ? "Choice labels" : "Choice codes (see Codebook)"],
    [],
    ["How to read this file", ""],
    ["Data", "One row per submission. Row 1 has variable names, row 2 the question text. Yearly tables are spread across columns as <table>_<year>_<column>."],
    ["Table sheets", "One sheet per table in long format: one row per submission and table row (e.g. per year). Join to Data on submission_id."],
    ["Multiple choice", "The main column lists the selected codes; extra 0/1 columns show each choice separately."],
    ["GPS", "Split into _latitude, _longitude, _altitude and _accuracy columns (decimal degrees, metres)."],
    ["Codebook", "Every variable with its question, type, unit, choices and display condition."],
  ];
  aboutRows.forEach((r) => about.addRow(r));
  about.getColumn(1).font = { bold: true, color: { argb: BRAND_TEAL } };
  about.getColumn(2).alignment = { wrapText: true, vertical: "top" };
  about.getCell("A1").font = { bold: true, size: 14, color: { argb: BRAND_TEAL } };
  about.getCell("B1").font = { bold: true, size: 14 };

  addDataSheet(workbook, sheetName("Data", used), layout.main, submissions);

  for (const table of layout.tables) {
    const rows = submissions.flatMap((s) => table.rowsFor(s));
    addDataSheet(workbook, sheetName(table.title, used), table.columns, rows);
  }

  const codebook = workbook.addWorksheet(sheetName("Codebook", used));
  codebook.columns = [
    { header: "Section", key: "section", width: 30 },
    { header: "Variable", key: "variable", width: 30 },
    { header: "Question", key: "question", width: 50 },
    { header: "Type", key: "type", width: 18 },
    { header: "Unit", key: "unit", width: 12 },
    { header: "Required", key: "required", width: 10 },
    { header: "Choices (code = label)", key: "choices", width: 45 },
    { header: "Shown when", key: "condition", width: 35 },
    { header: "Table rows", key: "rows", width: 30 },
  ];
  for (const entry of layout.codebook) {
    const { field } = entry;
    codebook.addRow({
      section: entry.section,
      variable: entry.variable,
      question: entry.tableLabel ? `${entry.tableLabel} – ${field.label}` : field.label,
      type: TYPE_LABELS[field.type] || field.type,
      unit: field.unit || "",
      required: field.required ? "Yes" : "",
      choices: ["select_one", "select_multiple", "yes_no"].includes(field.type)
        ? optionsFor(field)
            .map((o) => `${o.value} = ${o.label}`)
            .join("; ")
        : "",
      condition: entry.condition,
      rows:
        field.type === "table"
          ? field.table.rows.mode === "fixed"
            ? field.table.rows.items.map((i) => i.label || i.value).join(", ")
            : "Added by enumerator"
          : "",
    });
  }
  const header = codebook.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BRAND_TEAL } };
  codebook.eachRow((row, idx) => {
    if (idx > 1) row.alignment = { wrapText: true, vertical: "top" };
  });
  codebook.views = [{ state: "frozen", ySplit: 1 }];

  return workbook.xlsx.writeBuffer();
}

module.exports = { buildLayout, toCsv, toJson, toGeoJson, toXlsx, TYPE_LABELS };
