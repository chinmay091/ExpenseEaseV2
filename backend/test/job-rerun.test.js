import "./helpers/env.js";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { Queue, Worker } from "bullmq";
import IORedis from "ioredis";
import { runOnce } from "../src/jobs/runOnce.js";
import { connection, budgetQueue, ocrQueue, insightsQueue } from "../src/config/bullmq.config.js";

const redis = new IORedis(process.env.REDIS_URL, { maxRetriesPerRequest: null });

after(async () => {
    await Promise.all([budgetQueue.close(), ocrQueue.close(), insightsQueue.close()]);
    await connection.quit();
    await redis.quit();
});

const waitFor = async (check, timeoutMs = 20000) => {
    const start = Date.now();
    while (!(await check())) {
        if (Date.now() - start > timeoutMs) throw new Error("timed out");
        await new Promise((r) => setTimeout(r, 100));
    }
};

test("a job re-run after its worker dies (redeploy) does not repeat finished steps", async () => {
    const queueName = `rerun-test-${Date.now()}`;
    const queue = new Queue(queueName, { connection: redis });
    const done = [];
    let runs = 0;

    // Notifies three users. The first run "dies" after user 2, like a process killed mid-job.
    const processor = async (job) => {
        runs += 1;
        const thisRun = runs;
        for (const user of ["u1", "u2", "u3"]) {
            await runOnce(job, user, async () => done.push(user));
            if (thisRun === 1 && user === "u2") await new Promise(() => {});
        }
    };
    const fastStall = { connection: redis, lockDuration: 1000, stalledInterval: 500 };

    const oldInstance = new Worker(queueName, processor, fastStall);
    const job = await queue.add("notify", {});
    await waitFor(async () => done.length === 2);
    await oldInstance.close(true); // stops without finishing or releasing the job

    const newInstance = new Worker(queueName, processor, fastStall);
    await waitFor(async () => (await queue.getJobState(job.id)) === "completed");
    await newInstance.close();
    await queue.obliterate({ force: true });
    await queue.close();

    assert.equal(runs, 2, "BullMQ ran the job a second time");
    assert.deepEqual(done, ["u1", "u2", "u3"], "each user was notified exactly once");
});
