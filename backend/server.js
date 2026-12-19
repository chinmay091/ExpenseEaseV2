import app from "./app.js";
import { connectDB } from "./src/config/database.js";
import { sequelize } from "./src/models/index.js";
import { startScheduledJobs, stopScheduledJobs } from "./src/jobs/scheduledJobs.js";
import { initRedis } from "./src/config/redis.js";
import ip from "ip";

// Import workers to start them
import budgetWorker from "./src/workers/budget.worker.js";
import ocrWorker from "./src/workers/ocr.worker.js";
import insightsWorker from "./src/workers/insights.worker.js";

// On redeploy the platform sends SIGTERM. Let workers finish their current job first, so it
// is not left stalled and re-run by the next instance.
const shutdown = async (signal) => {
  console.log(`[SHUTDOWN] ${signal} received, waiting for running jobs to finish`);
  await Promise.allSettled([budgetWorker.close(), ocrWorker.close(), insightsWorker.close(), stopScheduledJobs()]);
  process.exit(0);
};
process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));

const PORT = process.env.PORT || 3000;

const startServer = async () => {
  await connectDB();

  // In development, sync models to database (creates/updates tables)
  // In production, use migrations instead: npx sequelize-cli db:migrate
  if (process.env.NODE_ENV !== "production") {
    await sequelize.sync();
    console.log("🧱 All models synced (development mode)");
  } else {
    console.log("🧱 Production mode - using migrations for schema management");
  }

  try {
    await initRedis();
  } catch (error) {
    console.warn("⚠️ Redis not available, caching disabled");
  }

  // Start BullMQ scheduled jobs (replaces cron)
  try {
    await startScheduledJobs();
  } catch (error) {
    console.warn("⚠️ Scheduled jobs failed to start:", error.message);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server is running on PORT: ${PORT}`);
    console.log(`📡 Local Network: http://${ip.address()}:${PORT}`);
  });
};

startServer();
