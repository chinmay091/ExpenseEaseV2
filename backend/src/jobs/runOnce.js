import { connection } from "../config/bullmq.config.js";

const MARKER_TTL_SECONDS = 7 * 24 * 3600;

// BullMQ runs a job again if its worker dies mid-run (for example during a redeploy): the job
// is marked stalled and retried with the same id. Each step records a marker in Redis once it
// finishes, so the retry skips steps already done. A crash between finishing a step and writing
// its marker can still repeat that one step.
export const runOnce = async (job, key, fn) => {
    const marker = `job-done:${job.queueName}:${job.id}:${key}`;
    if (await connection.exists(marker)) return { skipped: true };
    const result = await fn();
    await connection.set(marker, "1", "EX", MARKER_TTL_SECONDS);
    return { skipped: false, result };
};
