const express = require("express");
const { authenticateUser, authorizeRoles } = require("../middleware/auth");
const { cacheGet } = require("../middleware/cache");
const { uploadVehicleFile } = require("../middleware/upload");
const {
  createVehicle,
  updateVehicle,
  listVehicles,
  listVehicleTypes,
  upsertVehicleCostProfile,
  uploadVehicleImage,
  deleteVehicleImage,
  addVehicleDocument,
} = require("../controllers/vehiclesController");
const {
  listCatalogMakes,
  listCatalogModels,
  listCatalogSpecs,
  listCatalogYears,
  listCatalogTree,
  lookupCatalogSpec,
  seedCatalog,
} = require("../controllers/vehicleCatalogController");

const router = express.Router();
router.get("/types", authenticateUser, cacheGet(120), listVehicleTypes);

// Vehicle catalog (Kenya commercial seed) — used later for driver autofill
router.get("/catalog/makes", authenticateUser, cacheGet(300), listCatalogMakes);
router.get("/catalog/models", authenticateUser, cacheGet(120), listCatalogModels);
router.get("/catalog/years", authenticateUser, cacheGet(120), listCatalogYears);
router.get("/catalog/specs", authenticateUser, cacheGet(120), listCatalogSpecs);
router.get("/catalog/tree", authenticateUser, cacheGet(300), listCatalogTree);
router.get("/catalog/lookup", authenticateUser, cacheGet(60), lookupCatalogSpec);
router.post("/catalog/seed", authenticateUser, authorizeRoles(["admin"]), seedCatalog);

router.get("/", authenticateUser, cacheGet(45), listVehicles);
router.post("/", authenticateUser, authorizeRoles(["admin", "driver"]), createVehicle);
router.patch("/:id", authenticateUser, authorizeRoles(["admin", "driver"]), updateVehicle);
router.put(
  "/:id/cost-profile",
  authenticateUser,
  authorizeRoles(["admin", "driver"]),
  upsertVehicleCostProfile
);
router.post(
  "/:id/image",
  authenticateUser,
  authorizeRoles(["admin", "driver"]),
  uploadVehicleFile.single("image"),
  uploadVehicleImage
);
router.delete(
  "/:id/image",
  authenticateUser,
  authorizeRoles(["admin", "driver"]),
  deleteVehicleImage
);
router.post(
  "/:id/documents",
  authenticateUser,
  authorizeRoles(["admin", "driver"]),
  uploadVehicleFile.single("document"),
  addVehicleDocument
);

module.exports = router;
