const express = require("express");
const { authenticateUser, requireAdmin } = require("../middleware/auth");
const {
  listForms,
  getForm,
  createForm,
  updateForm,
  setStatus,
  duplicateForm,
  deleteForm,
  getAssignments,
  setAssignments,
} = require("../controllers/formsController");
const {
  createSubmission,
  listSubmissions,
  getSubmission,
  updateSubmission,
  deleteSubmission,
  mySubmissions,
  exportSubmissions,
} = require("../controllers/submissionsController");

const router = express.Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.use(authenticateUser);

for (const param of ["id", "submissionId"]) {
  router.param(param, (req, res, next, value) => {
    if (!UUID_PATTERN.test(value)) return res.status(404).json({ success: false, message: "Not found" });
    return next();
  });
}

// Enumerators (mobile app): published forms assigned to them, sending answers, and their own upload history.
router.get("/", listForms);
router.get("/submissions/mine", mySubmissions);
router.get("/:id", getForm);
router.post("/:id/submissions", createSubmission);

// Admin: building forms and managing data.
router.post("/", requireAdmin, createForm);
router.put("/:id", requireAdmin, updateForm);
router.patch("/:id/status", requireAdmin, setStatus);
router.post("/:id/duplicate", requireAdmin, duplicateForm);
router.delete("/:id", requireAdmin, deleteForm);
router.get("/:id/assignments", requireAdmin, getAssignments);
router.put("/:id/assignments", requireAdmin, setAssignments);

router.get("/:id/submissions", requireAdmin, listSubmissions);
router.get("/:id/export", requireAdmin, exportSubmissions);
router.get("/:id/submissions/:submissionId", requireAdmin, getSubmission);
router.put("/:id/submissions/:submissionId", requireAdmin, updateSubmission);
router.delete("/:id/submissions/:submissionId", requireAdmin, deleteSubmission);

module.exports = router;
