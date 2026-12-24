const JSZip = require("jszip");
const { listFields, optionsFor, isBlank } = require("../lib/formSchema");
const { TYPE_LABELS } = require("./exporters");

function csvEscape(value) {
  if (value === null || value === undefined) return "";
  const text = value instanceof Date ? value.toISOString() : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv(headers, rows) {
  const lines = [headers.map(csvEscape).join(",")];
  for (const row of rows) lines.push(headers.map((h) => csvEscape(row[h])).join(","));
  return `${lines.join("\r\n")}\r\n`;
}

function iso(value) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function choiceLabel(field, code) {
  return optionsFor(field).find((o) => String(o.value) === String(code))?.label || String(code);
}

function conditionText(field) {
  const rules = field.relevant?.rules;
  if (!rules?.length) return "";
  const joiner = field.relevant.match === "any" ? " OR " : " AND ";
  return rules
    .map((r) => {
      const value = ["answered", "not_answered"].includes(r.op) ? "" : ` ${Array.isArray(r.value) ? r.value.join("|") : r.value}`;
      return `${r.field} ${r.op}${value}`;
    })
    .join(joiner);
}

function safeName(key) {
  return String(key).replace(/[^a-z0-9_]+/gi, "_");
}

/** Columns that one non-table field contributes to submissions.csv (or a table file). */
function valueColumns(field, prefix = "") {
  const key = `${prefix}${field.key}`;
  if (field.type === "gps") {
    return ["latitude", "longitude", "altitude", "accuracy_m", "captured_at"].map((part) => `${key}_${part}`);
  }
  if (field.type === "image") return [`${key}_photo_count`];
  return [key];
}

function writeValue(row, field, value, prefix = "") {
  const key = `${prefix}${field.key}`;
  if (field.type === "gps") {
    row[`${key}_latitude`] = value?.lat ?? "";
    row[`${key}_longitude`] = value?.lng ?? "";
    row[`${key}_altitude`] = value?.alt ?? "";
    row[`${key}_accuracy_m`] = value?.accuracy ?? "";
    row[`${key}_captured_at`] = value?.captured_at ?? "";
    return;
  }
  if (field.type === "image") {
    row[`${key}_photo_count`] = Array.isArray(value) ? value.length : 0;
    return;
  }
  if (field.type === "select_multiple") {
    row[key] = Array.isArray(value) ? value.map(String).join("; ") : "";
    return;
  }
  row[key] = isBlank(value) ? "" : value;
}

function collectChoices(out, submissionId, field, value, { variable, rowId = "" } = {}) {
  if (field.type !== "select_multiple" || !Array.isArray(value)) return;
  for (const code of value) {
    out.push({
      submission_id: submissionId,
      variable,
      row: rowId,
      choice_code: String(code),
      choice_label: choiceLabel(field, code),
    });
  }
}

function collectPhotos(out, submissionId, field, value, fileBaseUrl) {
  if (field.type !== "image" || !Array.isArray(value)) return;
  value.forEach((photo, index) => {
    if (!photo?.path) return;
    out.push({
      submission_id: submissionId,
      variable: field.key,
      photo_index: index + 1,
      path: photo.path,
      url: `${fileBaseUrl}${photo.path}`,
      captured_at: photo.captured_at || "",
    });
  });
}

function codebookRow(field, { variable, file, section, tableLabel = "" }) {
  return {
    variable,
    label: tableLabel ? `${tableLabel} – ${field.label}` : field.label,
    type: TYPE_LABELS[field.type] || field.type,
    file,
    section,
    unit: field.unit || "",
    min: field.min ?? "",
    max: field.max ?? "",
    required: field.required ? "yes" : "no",
    choices: ["select_one", "select_multiple", "yes_no"].includes(field.type)
      ? optionsFor(field)
          .map((o) => `${o.value} = ${o.label}`)
          .join("; ")
      : "",
    shown_when: conditionText(field),
  };
}

function readme(form, files, { from, to }) {
  const range = from || to ? `Date filter: ${from || "start"} to ${to || "today"}.` : "All submissions are included.";
  return [
    `Greevyne Collect analysis pack`,
    `Form: ${form.title}`,
    `Form code: ${form.code || ""}`,
    `Form version: ${form.version}`,
    `Exported: ${new Date().toISOString()}`,
    range,
    "",
    "Files",
    ...files.map((f) => `  ${f}`),
    "",
    "How the files fit together",
    "  submissions.csv   one row per submission. Join other files on submission_id.",
    "  table_*.csv       one row per table row (for example one year). Join on submission_id.",
    "  choices.csv       one row per selected option of a multiple-choice question.",
    "  photos.csv        one row per photo, with a link you can open or download.",
    "  codebook.csv      variable, question text, type, unit, choices and display condition.",
    "",
    "Coding rules",
    "  Choice answers are stored as codes. The matching labels are in codebook.csv and choices.csv.",
    "  Multiple-choice answers in submissions.csv and table files are codes joined with \"; \".",
    "  Use choices.csv when you need one row per selected option.",
    "  A blank cell means the question was not answered, including questions hidden by a condition.",
    "  Dates are YYYY-MM-DD. Months are YYYY-MM. Timestamps are UTC (ISO 8601).",
    "  Location points are split into latitude, longitude, altitude, accuracy_m and captured_at.",
    "  Photo questions store a count. The photo links are in photos.csv.",
    "  Files are UTF-8 with no BOM. Missing values are empty cells, not the text NA.",
    "",
    "R",
    "  submissions <- read.csv(\"submissions.csv\", stringsAsFactors = FALSE, na.strings = \"\", fileEncoding = \"UTF-8\")",
    "  codebook   <- read.csv(\"codebook.csv\", stringsAsFactors = FALSE, na.strings = \"\", fileEncoding = \"UTF-8\")",
    "  choices    <- read.csv(\"choices.csv\", stringsAsFactors = FALSE, na.strings = \"\", fileEncoding = \"UTF-8\")",
    "  # then, for each table file:",
    "  # yearly <- read.csv(\"table_<variable>.csv\", stringsAsFactors = FALSE, na.strings = \"\", fileEncoding = \"UTF-8\")",
    "  # merged <- merge(submissions, yearly, by = \"submission_id\", all.x = TRUE)",
    "",
    "Python",
    "  import pandas as pd",
    "  submissions = pd.read_csv(\"submissions.csv\", encoding=\"utf-8\")",
    "  codebook = pd.read_csv(\"codebook.csv\", encoding=\"utf-8\")",
    "  choices = pd.read_csv(\"choices.csv\", encoding=\"utf-8\")",
    "  # yearly = pd.read_csv(\"table_<variable>.csv\", encoding=\"utf-8\")",
    "  # merged = submissions.merge(yearly, on=\"submission_id\", how=\"left\")",
    "",
  ].join("\r\n");
}

/**
 * Analysis zip for R and Python: tidy CSVs, a codebook, and a short README.
 * Existing Excel/CSV exports are not used here.
 */
async function toAnalysisZip(form, submissions, { fileBaseUrl = "", from = "", to = "" } = {}) {
  const schema = form.schema || { sections: [] };
  const fields = listFields(schema);

  const submissionHeaders = [
    "submission_id",
    "submitted_at",
    "submitted_by",
    "form_version",
    "started_at",
    "completed_at",
  ];
  const submissionRows = [];
  const choices = [];
  const photos = [];
  const codebook = [
    codebookRow({ label: "Submission ID", type: "text" }, { variable: "submission_id", file: "submissions.csv", section: "Metadata" }),
    codebookRow({ label: "Submitted at (UTC)", type: "text" }, { variable: "submitted_at", file: "submissions.csv", section: "Metadata" }),
    codebookRow({ label: "Submitted by", type: "text" }, { variable: "submitted_by", file: "submissions.csv", section: "Metadata" }),
    codebookRow({ label: "Form version", type: "integer" }, { variable: "form_version", file: "submissions.csv", section: "Metadata" }),
    codebookRow({ label: "Started at (UTC)", type: "text" }, { variable: "started_at", file: "submissions.csv", section: "Metadata" }),
    codebookRow({ label: "Completed at (UTC)", type: "text" }, { variable: "completed_at", file: "submissions.csv", section: "Metadata" }),
  ];

  const tables = [];

  for (const { section, field } of fields) {
    if (field.type !== "table") {
      submissionHeaders.push(...valueColumns(field));
      if (field.type === "gps") {
        for (const [part, label] of [
          ["latitude", "latitude"],
          ["longitude", "longitude"],
          ["altitude", "altitude (m)"],
          ["accuracy_m", "accuracy (m)"],
          ["captured_at", "captured at (UTC)"],
        ]) {
          codebook.push(
            codebookRow(field, {
              variable: `${field.key}_${part}`,
              file: "submissions.csv",
              section: section.title,
            })
          );
          codebook[codebook.length - 1].label = `${field.label} – ${label}`;
          codebook[codebook.length - 1].type = part === "captured_at" ? "Timestamp" : "Decimal number";
        }
      } else if (field.type === "image") {
        codebook.push(
          codebookRow(field, { variable: `${field.key}_photo_count`, file: "submissions.csv", section: section.title })
        );
        codebook[codebook.length - 1].label = `${field.label} – number of photos`;
        codebook[codebook.length - 1].type = "Whole number";
        codebook.push(codebookRow(field, { variable: field.key, file: "photos.csv", section: section.title }));
      } else {
        codebook.push(codebookRow(field, { variable: field.key, file: "submissions.csv", section: section.title }));
        if (field.type === "select_multiple") {
          codebook.push(codebookRow(field, { variable: field.key, file: "choices.csv", section: section.title }));
          codebook[codebook.length - 1].label = `${field.label} – one row per selected choice`;
        }
      }
      continue;
    }

    const file = `table_${safeName(field.key)}.csv`;
    const columns = field.table.columns || [];
    const headers = ["submission_id", "row", ...columns.flatMap((c) => valueColumns(c))];
    tables.push({ field, file, headers, rows: [] });

    codebook.push(codebookRow(field, { variable: field.key, file, section: section.title }));
    codebook[codebook.length - 1].label = `${field.label} – table (one row per ${field.table.rows?.label || "row"})`;
    for (const column of columns) {
      if (column.type === "gps") {
        for (const part of ["latitude", "longitude", "altitude", "accuracy_m", "captured_at"]) {
          codebook.push(
            codebookRow(column, { variable: `${column.key}_${part}`, file, section: section.title, tableLabel: field.label })
          );
        }
      } else if (column.type === "image") {
        codebook.push(
          codebookRow(column, {
            variable: `${column.key}_photo_count`,
            file,
            section: section.title,
            tableLabel: field.label,
          })
        );
      } else {
        codebook.push(codebookRow(column, { variable: column.key, file, section: section.title, tableLabel: field.label }));
        if (column.type === "select_multiple") {
          codebook.push(
            codebookRow(column, {
              variable: `${field.key}.${column.key}`,
              file: "choices.csv",
              section: section.title,
              tableLabel: field.label,
            })
          );
        }
      }
    }
  }

  for (const submission of submissions) {
    const data = submission.data || {};
    const row = {
      submission_id: submission.id,
      submitted_at: iso(submission.created_at || submission.createdAt),
      submitted_by: submission.submitter?.name || "",
      form_version: submission.form_version ?? "",
      started_at: iso(submission.started_at || submission.startedAt),
      completed_at: iso(submission.completed_at || submission.completedAt),
    };

    for (const { field } of fields) {
      const value = data[field.key];
      if (field.type !== "table") {
        writeValue(row, field, value);
        collectChoices(choices, submission.id, field, value, { variable: field.key });
        collectPhotos(photos, submission.id, field, value, fileBaseUrl);
        continue;
      }

      const table = tables.find((t) => t.field.key === field.key);
      const list = Array.isArray(value) ? value : [];
      const fixed = field.table.rows?.mode === "fixed";
      list.forEach((raw, index) => {
        const rowId = fixed ? String(raw?._row ?? "") : String(index + 1);
        const tableRow = { submission_id: submission.id, row: rowId };
        for (const column of field.table.columns || []) {
          writeValue(tableRow, column, raw?.[column.key]);
          collectChoices(choices, submission.id, column, raw?.[column.key], {
            variable: `${field.key}.${column.key}`,
            rowId,
          });
        }
        table.rows.push(tableRow);
      });
    }

    submissionRows.push(row);
  }

  const files = ["README.txt", "submissions.csv", "codebook.csv", "choices.csv", "photos.csv", ...tables.map((t) => t.file)];
  const zip = new JSZip();
  zip.file("README.txt", readme(form, files, { from, to }));
  zip.file("submissions.csv", toCsv(submissionHeaders, submissionRows));
  zip.file("codebook.csv", toCsv(
    ["variable", "label", "type", "file", "section", "unit", "min", "max", "required", "choices", "shown_when"],
    codebook
  ));
  zip.file("choices.csv", toCsv(["submission_id", "variable", "row", "choice_code", "choice_label"], choices));
  zip.file("photos.csv", toCsv(["submission_id", "variable", "photo_index", "path", "url", "captured_at"], photos));
  for (const table of tables) zip.file(table.file, toCsv(table.headers, table.rows));

  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

module.exports = { toAnalysisZip };
