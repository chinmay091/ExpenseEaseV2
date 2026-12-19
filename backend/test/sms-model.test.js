import "./helpers/env.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

// The ONNX models are gitignored (too large for git), so these tests skip where they are missing.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MODEL_3_CLASS = path.join(root, "ML/new_model/sms_classifier.onnx");
const MODEL_2_CLASS = path.join(root, "ML/old_model/sms_classifier.onnx");
const VOCAB = path.join(root, "ML/sms_model_3class/vocab.txt");
const missing = (file) => !fs.existsSync(file) && `${path.relative(root, file)} not present (local-only model file)`;

const AVL_BAL_DEBIT = "Rs.500.00 debited from A/c XX1234 on 12-01-26 to VPA swiggy@icici. UPI Ref 401234567890. Avl Bal Rs.10,250.00";

// sms.service reads its config when first imported; a query string gives a fresh copy per model.
const loadSmsService = (modelPath, tag) => {
    process.env.SMS_ML_MODEL_ENABLED = "true";
    process.env.SMS_ML_MODEL_PATH = modelPath;
    process.env.SMS_VOCAB_PATH = VOCAB;
    return import(`../src/services/sms.service.js?${tag}`);
};

test("with the 3-class model, a debit SMS that states the balance imports as a 500 debit", { skip: missing(MODEL_3_CLASS) }, async () => {
    const sms = await loadSmsService(MODEL_3_CLASS, "three-class");
    const [tx] = await sms.parseTransactionSms([{ address: "AD-HDFCBK", date: 1, body: AVL_BAL_DEBIT }]);
    assert.equal(tx?.type, "debit");
    assert.equal(tx?.amount, 500);
});

test("a 2-class model is rejected instead of producing NaN, and parsing falls back to rules", { skip: missing(MODEL_2_CLASS) }, async () => {
    const sms = await loadSmsService(MODEL_2_CLASS, "two-class");
    const result = await sms.classifySingleMessage(AVL_BAL_DEBIT);
    assert.equal(result.reason, "ml_inference_failed");

    const [tx] = await sms.parseTransactionSms([{ address: "AD-HDFCBK", date: 1, body: AVL_BAL_DEBIT }]);
    assert.equal(tx?.amount, 500);
});
