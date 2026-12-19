// Import this first in every test file. It points the app at a separate database and
// Redis database so tests never touch development data. Values from .env (DB host,
// user, password) are still loaded by src/config/database.js; dotenv does not
// override the variables set here.
process.env.NODE_ENV = "test";
process.env.DB_NAME = process.env.TEST_DB_NAME || "expenseease_test";
process.env.REDIS_URL = process.env.TEST_REDIS_URL || "redis://localhost:6379/15";
process.env.LLM_ENABLED = "false";
process.env.SMS_ML_MODEL_ENABLED = "false";

if (!process.env.DB_NAME.endsWith("_test")) {
    throw new Error(`Refusing to run tests against database "${process.env.DB_NAME}"`);
}

// Test-only signing secrets, so tests never use the real ones from .env.
process.env.JWT_ACCESS_SECRET = "test-access-secret";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret";
