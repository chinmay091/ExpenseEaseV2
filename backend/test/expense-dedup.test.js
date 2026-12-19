import "./helpers/env.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { resetDb, createUser, createCategory, closeDb } from "./helpers/db.js";
import { createExpense } from "../src/services/expense.service.js";
import { parseTransactionSms } from "../src/services/sms.service.js";
import { Expense } from "../src/models/index.js";

before(resetDb);
after(closeDb);

const BODY = "Rs.20.00 debited from A/c XX1234 on 12-01-26 to VPA chai@ybl";
const sms = (body, isoTime) => ({ address: "AD-HDFCBK", date: Date.parse(isoTime), body });

// Parse an SMS through the production parser and import it the way the mobile app does.
const importSms = async (userId, categoryId, message) => {
    const [tx] = await parseTransactionSms([message]);
    assert.ok(tx, "SMS should parse as a transaction");
    return createExpense({
        userId,
        categoryId,
        amount: tx.amount,
        description: tx.description,
        type: tx.type,
        sourceRef: tx.sourceRef,
        date: tx.occurredAt,
    });
};

test("two real identical purchases on one day are both kept", async () => {
    const user = await createUser();
    const category = await createCategory();

    await importSms(user.id, category.id, sms(BODY, "2026-01-12T09:00:00Z"));
    await importSms(user.id, category.id, sms(BODY, "2026-01-12T17:30:00Z"));

    assert.equal(await Expense.count({ where: { userId: user.id } }), 2);
});

test("the same SMS imported twice is stored once", async () => {
    const user = await createUser();
    const category = await createCategory();
    const message = sms(BODY, "2026-01-12T09:00:00Z");

    await importSms(user.id, category.id, message);
    const second = await importSms(user.id, category.id, message);

    assert.deepEqual(second, { skipped: true, reason: "duplicate" });
    assert.equal(await Expense.count({ where: { userId: user.id } }), 1);
});

test("an SMS from an earlier day re-imported later is still stored once, dated from the SMS", async () => {
    const user = await createUser();
    const category = await createCategory();
    const yesterday = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const message = sms(BODY, yesterday);

    await importSms(user.id, category.id, message);
    await importSms(user.id, category.id, message);

    const rows = await Expense.findAll({ where: { userId: user.id } });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].createdAt.toISOString(), yesterday);
});

test("concurrent imports of the same SMS create one row", async () => {
    const user = await createUser();
    const category = await createCategory();
    const message = sms(BODY, "2026-01-12T09:00:00Z");

    const results = await Promise.all([1, 2, 3].map(() => importSms(user.id, category.id, message)));

    assert.equal(results.filter((r) => r.skipped).length, 2);
    assert.equal(await Expense.count({ where: { userId: user.id } }), 1);
});

test("the same SMS for two different users is stored for each", async () => {
    const [a, b] = [await createUser(), await createUser()];
    const category = await createCategory();
    const message = sms(BODY, "2026-01-12T09:00:00Z");

    await importSms(a.id, category.id, message);
    await importSms(b.id, category.id, message);

    assert.equal(await Expense.count({ where: { userId: [a.id, b.id] } }), 2);
});

test("manual expenses without a sourceRef are never treated as duplicates", async () => {
    const user = await createUser();
    const category = await createCategory();
    const manual = { userId: user.id, categoryId: category.id, amount: 50, description: "Tea", type: "debit" };

    await createExpense(manual);
    await createExpense(manual);

    assert.equal(await Expense.count({ where: { userId: user.id } }), 2);
});
