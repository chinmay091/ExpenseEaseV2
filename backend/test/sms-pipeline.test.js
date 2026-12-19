import "./helpers/env.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { loadVocab, tokenize, tokensToIds } from "../src/utils/tokenizer.util.js";
import { finalDecision, pickTransactionType } from "../src/utils/smsDecision.util.js";
import { parseTransactionSms, filterTransactionSms } from "../src/services/sms.service.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const VOCAB = path.join(here, "../../ML/sms_model_3class/vocab.txt");
const FIXTURE = path.join(here, "fixtures/hf_tokenizer_ids.json");

const AVL_BAL_DEBIT = "Rs.500.00 debited from A/c XX1234 on 12-01-26 to VPA swiggy@icici. UPI Ref 401234567890. Avl Bal Rs.10,250.00";
const AVL_BAL_CREDIT = "Your A/c XX5678 is credited with Rs.25,000.00 on 01-01-26 by NEFT from ACME PVT LTD. Avl Bal: Rs.40,120.55";

test("JS tokenizer produces the same ids as the Hugging Face tokenizer used in training", () => {
    assert.ok(loadVocab(VOCAB));
    for (const { text, input_ids: expected } of JSON.parse(fs.readFileSync(FIXTURE, "utf-8"))) {
        const { inputIds, attentionMask } = tokensToIds(tokenize(text, 128), 128);
        const length = attentionMask.reduce((n, m) => n + Number(m), 0);
        const actual = Array.from(inputIds.slice(0, length), Number);
        assert.deepEqual(actual, expected, `token ids differ for: ${JSON.stringify(text.slice(0, 60))}`);
    }
});

test("a debit SMS that mentions the available balance is still a transaction", () => {
    assert.equal(finalDecision(0.99, AVL_BAL_DEBIT).is_transactional, true);
    assert.equal(finalDecision(0.99, AVL_BAL_CREDIT).is_transactional, true);
});

test("balance-only alerts and OTPs are still rejected, even when the model is confident", () => {
    for (const text of [
        "Avl Bal in A/c XX1234 is Rs 5,000.00 as on 12-01-26",
        "Balance in your account is Rs. 12000",
        "Your OTP for login is 482910. Valid for 5 mins. Do not share.",
    ]) {
        assert.equal(finalDecision(0.99, text).is_transactional, false, text);
    }
});

test("debit/credit comes from the model only when the model made the decision", () => {
    const sent = "Sent Rs.120.00 from Kotak Bank AC X1234 to chai@ybl on 12-01-26. UPI Ref 412345678901";
    assert.equal(pickTransactionType({ reason: "strong_positive_rescue" }, "credit", sent), "debit");
    assert.equal(pickTransactionType({ reason: "regex_fallback" }, "credit", sent), "debit");
    assert.equal(pickTransactionType({ reason: "high_confidence_ml" }, "credit", sent), "credit");
});

test("rule-based parsing takes the transaction amount, not the balance that follows it", async () => {
    const [debit] = await parseTransactionSms([{ address: "AD-HDFCBK", date: 1, body: AVL_BAL_DEBIT }]);
    assert.equal(debit.amount, 500);
    assert.equal(debit.type, "debit");

    const [credit] = await parseTransactionSms([{ address: "AD-HDFCBK", date: 2, body: AVL_BAL_CREDIT }]);
    assert.equal(credit.amount, 25000);
    assert.equal(credit.type, "credit");
});

test("bank SMS from any operator/circle prefix pass the sender filter", () => {
    const msg = (address) => ({ address, body: "Rs.500 debited from A/c XX1234" });
    const kept = filterTransactionSms(["AD-HDFCBK", "JK-HDFCBK", "VM-ICICIB-S", "BZ-SBIUPI", "AD-AMAZON"].map(msg));
    assert.deepEqual(kept.map((m) => m.address), ["AD-HDFCBK", "JK-HDFCBK", "VM-ICICIB-S", "BZ-SBIUPI"]);
});
