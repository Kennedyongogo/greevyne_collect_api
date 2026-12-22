const fs = require("fs");
const path = require("path");
const multer = require("multer");

const uploadsRoot = path.join(__dirname, "../../uploads");
const vehicleUploadsDir = path.join(uploadsRoot, "vehicles");
const profileUploadsDir = path.join(uploadsRoot, "profiles");
const cargoUploadsDir = path.join(uploadsRoot, "cargo");

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

ensureDir(vehicleUploadsDir);
ensureDir(profileUploadsDir);
ensureDir(cargoUploadsDir);

const podUploadsDir = path.join(uploadsRoot, "pod");
ensureDir(podUploadsDir);

function makeStorage(destinationDir) {
  return multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureDir(destinationDir);
      cb(null, destinationDir);
    },
    filename: (_req, file, cb) => {
      const safe = String(file.originalname || "file")
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .slice(0, 80);
      cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}-${safe}`);
    },
  });
}

function fileFilter(_req, file, cb) {
  const allowed =
    /jpeg|jpg|png|webp|pdf/i.test(file.mimetype) ||
    /\.(jpe?g|png|webp|pdf)$/i.test(file.originalname || "");
  if (!allowed) {
    const err = new Error("Only JPG, PNG, WEBP or PDF files are allowed");
    err.status = 400;
    return cb(err);
  }
  return cb(null, true);
}

function imageOnlyFilter(_req, file, cb) {
  const allowed =
    /jpeg|jpg|png|webp/i.test(file.mimetype) ||
    /\.(jpe?g|png|webp)$/i.test(file.originalname || "");
  if (!allowed) {
    const err = new Error("Only JPG, PNG or WEBP images are allowed");
    err.status = 400;
    return cb(err);
  }
  return cb(null, true);
}

const uploadVehicleFile = multer({
  storage: makeStorage(vehicleUploadsDir),
  fileFilter,
  limits: { fileSize: 8 * 1024 * 1024 },
});

const uploadProfileImage = multer({
  storage: makeStorage(profileUploadsDir),
  fileFilter: imageOnlyFilter,
  limits: { fileSize: 5 * 1024 * 1024 },
});

/** Proof-of-delivery photo: image only, 8 MB max. */
const uploadPodPhoto = multer({
  storage: makeStorage(podUploadsDir),
  fileFilter: imageOnlyFilter,
  limits: { fileSize: 8 * 1024 * 1024 },
});

const uploadCargoImage = multer({
  storage: makeStorage(cargoUploadsDir),
  fileFilter: imageOnlyFilter,
  limits: { fileSize: 8 * 1024 * 1024 },
});

function publicUploadPath(absoluteOrRelative) {
  const rel = path.relative(uploadsRoot, absoluteOrRelative).replace(/\\/g, "/");
  return `/uploads/${rel}`;
}

module.exports = {
  uploadsRoot,
  uploadVehicleFile,
  uploadProfileImage,
  uploadCargoImage,
  uploadPodPhoto,
  publicUploadPath,
};
