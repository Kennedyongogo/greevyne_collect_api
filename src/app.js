const express = require("express");
const cors = require("cors");
const compression = require("compression");
const { initializeModels, setupAssociations } = require("./models");
const { errorHandler } = require("./middleware/errorHandler");
const { uploadsRoot } = require("./middleware/upload");
const authRoutes = require("./routes/authRoutes");
const usersRoutes = require("./routes/usersRoutes");
const driversRoutes = require("./routes/driversRoutes");
const transportersRoutes = require("./routes/transportersRoutes");
const vehiclesRoutes = require("./routes/vehiclesRoutes");
const transportRequestsRoutes = require("./routes/transportRequestsRoutes");
const quotesRoutes = require("./routes/quotesRoutes");
const bookingsRoutes = require("./routes/bookingsRoutes");
const fuelRoutes = require("./routes/fuelRoutes");
const notificationsRoutes = require("./routes/notificationsRoutes");
const mapRoutes = require("./routes/mapRoutes");
const goodsRoutes = require("./routes/goodsRoutes");
const jobsRoutes = require("./routes/jobsRoutes");
const deliveriesRoutes = require("./routes/deliveriesRoutes");
const adminRoutes = require("./routes/adminRoutes");
const chatRoutes = require("./routes/chatRoutes");
const { mpesaRouter, paymentsRouter } = require("./routes/paymentsRoutes");
const {
  invoicesRouter,
  disputesRouter,
  reviewsRouter,
  privacyRouter,
  ussdRouter,
} = require("./routes/operationsRoutes");

const app = express();
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cors());
app.use(compression());
app.use("/uploads", express.static(uploadsRoot));

app.get("/api/health", (_req, res) => {
  res.json({ success: true, service: "lodit-api" });
});

app.use("/api/auth", authRoutes);
app.use("/api/users", usersRoutes);
app.use("/api/map", mapRoutes);
app.use("/api/goods", goodsRoutes);
app.use("/api/drivers", driversRoutes);
app.use("/api/transporters", transportersRoutes);
app.use("/api/vehicles", vehiclesRoutes);
app.use("/api/transport-requests", transportRequestsRoutes);
app.use("/api/quotes", quotesRoutes);
app.use("/api/bookings", bookingsRoutes);
app.use("/api/fuel-prices", fuelRoutes);
app.use("/api/notifications", notificationsRoutes);
app.use("/api/jobs", jobsRoutes);
app.use("/api/deliveries", deliveriesRoutes);
app.use("/api/mpesa", mpesaRouter);
app.use("/api/payments", paymentsRouter);
app.use("/api/invoices", invoicesRouter);
app.use("/api/disputes", disputesRouter);
app.use("/api/reviews", reviewsRouter);
app.use("/api/privacy", privacyRouter);
app.use("/api/ussd", ussdRouter);
app.use("/api/admin", adminRoutes);
app.use("/api/chat", chatRoutes);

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
