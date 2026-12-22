const { app, appInitialized } = require("./app");
const config = require("./config/config");
const { testConnections } = require("./config/database");
const { warmMailer } = require("./services/mailService");

const PORT = process.env.PORT || config.port || 4000;

async function createServer() {
  try {
    await testConnections();
    await appInitialized;
    void warmMailer();

    const server = app.listen(PORT, () => {
      console.log(`Worker ${process.pid} listening on port ${PORT}`);
      console.log(`Environment: ${process.env.NODE_ENV}`);
      console.log(
        `Database: ${config.database.direct.database}@${config.database.direct.host}:${config.database.direct.port}`
      );
      console.log(`API Base URL: http://localhost:${PORT}/api`);
    });

    process.on("SIGTERM", () => {
      server.close(() => process.exit(0));
    });
    process.on("SIGINT", () => {
      server.close(() => process.exit(0));
    });

    return server;
  } catch (error) {
    console.error("Failed to start server:", error.message);
    process.exit(1);
  }
}

module.exports = { createServer };

if (require.main === module) {
  createServer().catch((error) => {
    console.error("Failed to start server:", error.message);
    process.exit(1);
  });
}
