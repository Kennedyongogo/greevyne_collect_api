const test = require("node:test");
const assert = require("node:assert/strict");
const { validateSchema, cleanSubmissionData } = require("../src/lib/formSchema");
const { buildLayout, toCsv } = require("../src/services/exporters");
const caf2014 = require("../src/seeds/caf2014");

test("CAF2014 questionnaire is a valid form definition", () => {
  assert.doesNotThrow(() => validateSchema(caf2014.schema));
});

test("conditions refer only to earlier questions", () => {
  const schema = {
    sections: [
      {
        id: "a",
        title: "A",
        fields: [{ key: "later", label: "Later", type: "text", relevant: { match: "all", rules: [{ field: "q2", op: "answered" }] } }],
      },
    ],
  };
  assert.throws(() => validateSchema(schema), /asked earlier/);
});

test("hidden answers are dropped and required checks follow conditions", () => {
  const { data, errors } = cleanSubmissionData(caf2014.schema, {
    a01_county: "Kiambu",
    a02_subcounty: "Gatundu",
    a04_location: { lat: -1.01, lng: 36.9, alt: "1700" },
    a12_homogeneous: "yes",
    a13_zones: "should be dropped",
    c01_pruning: "no",
    c02_pruning_type: "dropped too",
    d01_shade_present: "no",
    e01_pruned: "no",
    e11_thinned: "no",
    f01_fertilizer: "yes",
    f04_n_content: "17",
  });
  assert.deepEqual(errors, []);
  assert.equal(data.a13_zones, undefined);
  assert.equal(data.c02_pruning_type, undefined);
  assert.equal(data.f04_n_content, 17);
  assert.deepEqual(data.a04_location, { lat: -1.01, lng: 36.9, alt: 1700 });
});

test("yearly tables keep answered rows and apply row conditions", () => {
  const { data, errors } = cleanSubmissionData(caf2014.schema, {
    a01_county: "Kiambu",
    a02_subcounty: "Gatundu",
    a04_location: { lat: -1, lng: 37 },
    c01_pruning: "no",
    d01_shade_present: "no",
    e01_pruned: "no",
    e11_thinned: "no",
    f01_fertilizer: "no",
    b19_replanting: [
      { _row: "2020", replanted: "yes", replanted_count: "40" },
      { _row: "2021", replanted: "no", replanted_count: "9" },
      { _row: "2022" },
    ],
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(data.b19_replanting, [
    { _row: "2020", replanted: "yes", replanted_count: 40 },
    { _row: "2021", replanted: "no" },
  ]);
});

test("invalid answers are reported", () => {
  const { errors } = cleanSubmissionData(caf2014.schema, {
    a01_county: "",
    a04_location: { lat: 200, lng: 37 },
    c01_pruning: "maybe",
    g15_ph: "20",
  });
  const messages = errors.map((e) => e.message).join(" | ");
  assert.match(messages, /County is required|is required/);
  assert.match(messages, /latitude/);
  assert.match(messages, /not one of the choices/);
  assert.match(messages, /at most 14/);
});

test("point geometry keeps accuracy and capture time", () => {
  const schema = {
    sections: [{ id: "s1", title: "Plot", fields: [{ key: "plot_point", label: "Plot point", type: "gps", geometry: "point" }] }],
  };
  validateSchema(schema);

  const { data, errors } = cleanSubmissionData(schema, {
    plot_point: { lat: -1.2, lng: 36.8, accuracy: 4.5, captured_at: "2026-12-23T08:00:00Z" },
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(data.plot_point, { lat: -1.2, lng: 36.8, accuracy: 4.5, captured_at: "2026-12-23T08:00:00.000Z" });

  assert.throws(
    () => validateSchema({ sections: [{ ...schema.sections[0], fields: [{ ...schema.sections[0].fields[0], geometry: "polygon" }] }] }),
    /only point geometry/
  );
});

test("export layout flattens yearly tables and GPS", () => {
  const form = { title: "CAF", schema: caf2014.schema };
  const { main, tables } = buildLayout(form);
  const keys = main.map((c) => c.key);
  assert.ok(keys.includes("a04_location_latitude"));
  assert.ok(keys.includes("b19_replanting_2020_replanted_count"));
  assert.ok(keys.includes("d10_trees_per_species_count"));
  assert.ok(tables.some((t) => t.key === "k08_climate"));

  const submission = {
    id: "s1",
    created_at: "2026-01-01T00:00:00Z",
    form_version: 1,
    data: { a01_county: "Kiambu, Central", b19_replanting: [{ _row: "2020", replanted: "yes", replanted_count: 40 }] },
  };
  const csv = toCsv(form, [submission]);
  assert.match(csv, /"Kiambu, Central"/);
  const longCsv = toCsv(form, [submission], { tableKey: "b19_replanting", useLabels: true });
  assert.match(longCsv, /s1,2020,Yes,40/);
});
