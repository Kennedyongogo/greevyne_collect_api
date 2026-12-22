const http = require("http");
const { app, appInitialized } = require("./app");
const config = require("./config/config");
const { testConnections } = require("./config/database");
const { connectRedis, closeRedis } = require("./services/redisClient");
const { ensureLogisticsSchema } = require("./services/ensureSchema");
const { initRealtime } = require("./services/realtime");
const { warmMailer } = require("./services/mailService");
const { warmMailbox } = require("./services/mailboxService");

const PORT = process.env.PORT || 4000;

async function createServer() {
  try {
    await testConnections();
    await appInitialized;
    await ensureLogisticsSchema().catch((err) => {
      console.warn("Schema ensure skipped:", err.message);
    });
    await connectRedis();
    // Do not block boot on mail — warm SMTP + IMAP in the background.
    void warmMailer();
    void warmMailbox();

    const server = http.createServer(app);
    initRealtime(server);
    server.listen(PORT, () => {
      console.log(`Worker ${process.pid} listening on port ${PORT}`);
      console.log(`Environment: ${process.env.NODE_ENV}`);
      console.log(
        `Database: ${config.database.direct.database}@${config.database.direct.host}:${config.database.direct.port}`
      );
      console.log(`API Base URL: http://localhost:${PORT}/api`);
    });

    process.on("SIGTERM", async () => {
      await closeRedis().catch(() => {});
      server.close(() => process.exit(0));
    });
    process.on("SIGINT", async () => {
      await closeRedis().catch(() => {});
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
