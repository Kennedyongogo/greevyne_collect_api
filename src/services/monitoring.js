/**
 * Error monitoring. Logs structured JSON for every server error.
 * If SENTRY_DSN is set and @sentry/node is installed, errors are also sent to Sentry.
 */
let sentry = null;

function initMonitoring() {
  if (sentry || !process.env.SENTRY_DSN) return;
  try {
    sentry = require("@sentry/node");
    sentry.init({
      dsn: process.env.SENTRY_DSN,
      environment: process.env.NODE_ENV || "development",
      tracesSampleRate: 0,
    });
    console.log("Error monitoring: Sentry enabled");
  } catch (_error) {
    sentry = null;
    console.warn("SENTRY_DSN is set but @sentry/node is not installed; using console logging");
  }
}

function captureException(error, context = {}) {
  initMonitoring();
  console.error(
    JSON.stringify({
      level: "error",
      time: new Date().toISOString(),
      message: error?.message,
      name: error?.name,
      stack: process.env.NODE_ENV === "production" ? undefined : error?.stack,
      ...context,
    })
  );
  if (sentry) sentry.captureException(error, { extra: context });
}

module.exports = { captureException, initMonitoring };
