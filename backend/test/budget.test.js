import "./helpers/env.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { resetDb, createUser, createCategory, closeDb } from "./helpers/db.js";
import { generateBudgetsForUser } from "../src/services/budget.service.js";
import { Budget, Expense } from "../src/models/index.js";

before(resetDb);
after(closeDb);

const monthsAgo = (n) => {
    const d = new Date();
    d.setDate(15);
    d.setMonth(d.getMonth() - n);
    return d;
};

const budgetFor = async (monthlySpend) => {
    const user = await createUser();
    const category = await createCategory();
    for (let n = 1; n <= monthlySpend.length; n++) {
        await Expense.create({
            userId: user.id, categoryId: category.id, type: "debit", description: "Spend",
            amount: monthlySpend[monthlySpend.length - n], createdAt: monthsAgo(n),
        });
    }
    await generateBudgetsForUser({ userId: user.id });
    return Number((await Budget.findOne({ where: { userId: user.id } })).monthlyLimit);
};

test("a small, steady category gets a budget close to its spending", async () => {
    // Six months at 300/month: weighted average 300 plus the 5% buffer for zero volatility.
    assert.equal(await budgetFor([300, 300, 300, 300, 300, 300]), 315);
});

test("a large, steady category gets a budget close to its spending", async () => {
    assert.equal(await budgetFor([20000, 20000, 20000, 20000, 20000, 20000]), 21000);
});
