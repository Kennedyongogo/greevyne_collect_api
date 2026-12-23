const express = require("express");
const cors = require("cors");
const compression = require("compression");
const { initializeModels, setupAssociations } = require("./models");
const { errorHandler } = require("./middleware/errorHandler");
const authRoutes = require("./routes/authRoutes");
const usersRoutes = require("./routes/usersRoutes");
const formsRoutes = require("./routes/formsRoutes");
const dashboardRoutes = require("./routes/dashboardRoutes");

const app = express();
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cors());
app.use(compression());

app.get("/api/health", (_req, res) => {
  res.json({ success: true, service: "collect-api" });
});

app.use("/api/auth", authRoutes);
app.use("/api/users", usersRoutes);
app.use("/api/forms", formsRoutes);
app.use("/api/dashboard", dashboardRoutes);

const appInitialized = (async () => {
  setupAssociations();
  await initializeModels();
})();

app.use((req, res, next) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ success: false, message: "Route not found" });
  }
  return next();
});

app.use(errorHandler);

module.exports = { app, appInitialized };
