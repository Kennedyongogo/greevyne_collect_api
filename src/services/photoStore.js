const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

/** Root folder for uploaded files; served read-only at /api/files. */
const UPLOAD_ROOT = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, "..", "..", "uploads"));
const MAX_PHOTO_BYTES = 12 * 1024 * 1024;

/** Stored photo paths look like images/2026-12/<uuid>.jpg (unguessable, so safe to serve by URL). */
const PHOTO_PATH = /^images\/\d{4}-\d{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

/** Identifies the image by its first bytes rather than trusting the client's content type. */
function sniffImage(buffer) {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { ext: "png", mime: "image/png" };
  }
  if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
    return { ext: "webp", mime: "image/webp" };
  }
  return null;
}

async function savePhoto(buffer) {
  const kind = sniffImage(buffer);
  if (!kind) {
    const error = new Error("Only JPEG, PNG or WebP photos can be uploaded");
    error.status = 415;
    throw error;
  }
  const month = new Date().toISOString().slice(0, 7);
  const relative = `images/${month}/${crypto.randomUUID()}.${kind.ext}`;
  const absolute = path.join(UPLOAD_ROOT, relative);
  await fs.promises.mkdir(path.dirname(absolute), { recursive: true });
  await fs.promises.writeFile(absolute, buffer, { flag: "wx" });
  return { path: relative, mime: kind.mime, size: buffer.length };
}

function isStoredPhoto(relative) {
  return typeof relative === "string" && PHOTO_PATH.test(relative) && fs.existsSync(path.join(UPLOAD_ROOT, relative));
}

module.exports = { UPLOAD_ROOT, MAX_PHOTO_BYTES, PHOTO_PATH, savePhoto, isStoredPhoto, sniffImage };
