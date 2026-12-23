const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "collect-photos-"));

const { savePhoto } = require("../src/services/photoStore");
const { validateSchema, cleanSubmissionData } = require("../src/lib/formSchema");
const { toCsv } = require("../src/services/exporters");

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0]);

const schema = {
  sections: [{ id: "s1", title: "Plot", fields: [{ key: "plot_photo", label: "Plot photo", type: "image", max_photos: 2, required: true }] }],
};

test("photo uploads are checked by content and stored under a random name", async () => {
  const photo = await savePhoto(JPEG);
  assert.match(photo.path, /^images\/\d{4}-\d{2}\/[0-9a-f-]{36}\.jpg$/);
  assert.equal(photo.mime, "image/jpeg");
  await assert.rejects(savePhoto(Buffer.from("<script>alert(1)</script>")), /Only JPEG, PNG or WebP/);
});

test("image answers accept only uploaded photos, up to the question's limit", async () => {
  validateSchema(schema);
  assert.throws(
    () => validateSchema({ sections: [{ ...schema.sections[0], fields: [{ ...schema.sections[0].fields[0], max_photos: 0 }] }] }),
    /between 1 and 10/
  );

  const a = await savePhoto(JPEG);
  const b = await savePhoto(JPEG);
  const good = cleanSubmissionData(schema, { plot_photo: [{ ...a, captured_at: "2026-12-23T08:00:00Z" }, b] });
  assert.deepEqual(good.errors, []);
  assert.deepEqual(good.data.plot_photo[0], { path: a.path, size: a.size, captured_at: "2026-12-23T08:00:00.000Z" });

  const forged = cleanSubmissionData(schema, { plot_photo: [{ path: "images/2026-12/00000000-0000-0000-0000-000000000000.jpg" }] });
  assert.match(forged.errors[0].message, /not uploaded/);
  const traversal = cleanSubmissionData(schema, { plot_photo: [{ path: "../../.env" }] });
  assert.match(traversal.errors[0].message, /not uploaded/);
  const tooMany = cleanSubmissionData(schema, { plot_photo: [a, b, a] });
  assert.match(tooMany.errors[0].message, /at most 2 photos/);
  assert.match(cleanSubmissionData(schema, {}).errors[0].message, /required/);

  const csv = toCsv({ schema }, [{ id: "x", data: good.data }], { fileBaseUrl: "https://host/api/files/" });
  assert.ok(csv.includes(`https://host/api/files/${a.path} https://host/api/files/${b.path}`));
  assert.ok(csv.split("\r\n")[0].includes("plot_photo_count"));
});
