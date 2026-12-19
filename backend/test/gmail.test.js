import "./helpers/env.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { parseTransactionEmails } from "../src/services/gmail.service.js";
import { initRedis, getRedisClient, setCache, CACHE_KEYS } from "../src/config/redis.js";

const email = (id, text) => ({
    id,
    internalDate: String(Date.parse("2026-01-12T09:00:00Z")),
    payload: {
        headers: [
            { name: "Subject", value: "Your payment receipt" },
            { name: "From", value: "shop@example.test" },
        ],
        body: { data: Buffer.from(text).toString("base64") },
    },
});

before(async () => {
    await initRedis();
    await getRedisClient().flushdb();
});
after(async () => {
    await getRedisClient().flushdb();
    await getRedisClient().quit();
});

test("gmail transactions carry a per-message sourceRef and the email's date", async () => {
    const [a] = await parseTransactionEmails([email("msg-1", "Payment of Rs. 450 at Example Store")], "user-a");
    const [again] = await parseTransactionEmails([email("msg-1", "Payment of Rs. 450 at Example Store")], "user-a");
    const [other] = await parseTransactionEmails([email("msg-2", "Payment of Rs. 450 at Example Store")], "user-a");

    assert.match(a.sourceRef, /^[a-f0-9]{64}$/);
    assert.equal(a.sourceRef, again.sourceRef);
    assert.notEqual(a.sourceRef, other.sourceRef);
    assert.equal(a.occurredAt, "2026-01-12T09:00:00.000Z");
});

test("a cached parse for one user is never served to another user", async () => {
    const message = email("msg-3", "Payment of Rs. 450 at Example Store");
    await setCache(CACHE_KEYS.EMAIL_PARSE, "user-a:msg-3", { isTransaction: true, amount: 999, type: "debit" }, 60);

    const [forA] = await parseTransactionEmails([message], "user-a");
    const [forB] = await parseTransactionEmails([message], "user-b");

    assert.equal(forA.amount, 999);
    assert.equal(forB.amount, 450);
});
