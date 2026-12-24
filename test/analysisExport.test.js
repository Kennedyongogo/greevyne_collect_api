const test = require("node:test");
const assert = require("node:assert/strict");
const JSZip = require("jszip");
const { toAnalysisZip } = require("../src/services/analysisExport");

const form = {
  title: "Plot survey",
  code: "PLOT",
  version: 2,
  schema: {
    sections: [
      {
        id: "s1",
        title: "Plot",
        fields: [
          { key: "county", label: "County", type: "text" },
          {
            key: "crops",
            label: "Crops",
            type: "select_multiple",
            options: [
              { value: "coffee", label: "Coffee" },
              { value: "banana", label: "Banana" },
            ],
          },
          { key: "plot_point", label: "Plot point", type: "gps", geometry: "point" },
          { key: "plot_photo", label: "Plot photo", type: "image", max_photos: 2 },
          {
            key: "yearly",
            label: "Yearly record",
            type: "table",
            table: {
              rows: { mode: "fixed", label: "Year", items: [{ value: "2024", label: "2024" }] },
              columns: [
                {
                  key: "practices",
                  label: "Practices",
                  type: "select_multiple",
                  options: [{ value: "mulch", label: "Mulching" }],
                },
                { key: "yield_kg", label: "Yield", type: "decimal", unit: "kg" },
              ],
            },
          },
        ],
      },
    ],
  },
};

const submissions = [
  {
    id: "sub-1",
    form_version: 2,
    created_at: "2026-12-23T08:00:00.000Z",
    started_at: "2026-12-23T07:40:00.000Z",
    completed_at: "2026-12-23T08:00:00.000Z",
    submitter: { name: "Enumerator One" },
    data: {
      county: "Kiambu, Central",
      crops: ["coffee", "banana"],
      plot_point: { lat: -1.2, lng: 36.8, accuracy: 4.5, captured_at: "2026-12-23T07:50:00.000Z" },
      plot_photo: [{ path: "images/2026-12/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jpg", captured_at: "2026-12-23T07:55:00.000Z" }],
      yearly: [{ _row: "2024", practices: ["mulch"], yield_kg: 120 }],
    },
  },
];

test("analysis pack is a zip of tidy files R and Python can join", async () => {
  const buffer = await toAnalysisZip(form, submissions, { fileBaseUrl: "https://host/api/files/" });
  const zip = await JSZip.loadAsync(buffer);
  const names = Object.keys(zip.files).sort();
  assert.deepEqual(names, ["README.txt", "choices.csv", "codebook.csv", "photos.csv", "submissions.csv", "table_yearly.csv"]);

  const submissionsCsv = await zip.file("submissions.csv").async("string");
  const header = submissionsCsv.split("\r\n")[0];
  assert.equal(
    header,
    "submission_id,submitted_at,submitted_by,form_version,started_at,completed_at,county,crops,plot_point_latitude,plot_point_longitude,plot_point_altitude,plot_point_accuracy_m,plot_point_captured_at,plot_photo_photo_count"
  );
  assert.match(submissionsCsv, /"Kiambu, Central"/);
  assert.match(submissionsCsv, /coffee; banana/);
  assert.match(submissionsCsv, /,-1\.2,36\.8,,4\.5,/);
  assert.ok(submissionsCsv.trim().endsWith(",1"));

  const table = await zip.file("table_yearly.csv").async("string");
  assert.equal(table.split("\r\n")[0], "submission_id,row,practices,yield_kg");
  assert.match(table, /sub-1,2024,mulch,120/);

  const choices = await zip.file("choices.csv").async("string");
  assert.match(choices, /sub-1,crops,,coffee,Coffee/);
  assert.match(choices, /sub-1,yearly\.practices,2024,mulch,Mulching/);

  const photos = await zip.file("photos.csv").async("string");
  assert.match(photos, /https:\/\/host\/api\/files\/images\/2026-12\/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee\.jpg/);

  const codebook = await zip.file("codebook.csv").async("string");
  assert.match(codebook, /crops,Crops,Multiple choice,submissions\.csv/);
  assert.match(codebook, /coffee = Coffee; banana = Banana/);
  assert.match(codebook, /yield_kg,Yearly record – Yield/);

  const readme = await zip.file("README.txt").async("string");
  assert.match(readme, /read\.csv\("submissions\.csv"/);
  assert.match(readme, /pd\.read_csv\("submissions\.csv"/);
});
