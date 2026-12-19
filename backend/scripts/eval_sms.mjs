// Accuracy of SMS transaction detection on the frozen, hand-labeled test set.
//
//   node backend/scripts/eval_sms.mjs                         # this checkout, current model
//   node backend/scripts/eval_sms.mjs --repo ../ee-baseline   # code at another commit
//   node backend/scripts/eval_sms.mjs --model ML/sms_model_finetuned/sms_classifier.onnx
//
// Reports three ways of deciding, each scored as NotTransaction / Debit / Credit:
//   model    the DistilBERT model alone (argmax of its 3 outputs)
//   rules    the app's pipeline with the model switched off (sender filter + regex)
//   pipeline the app's pipeline as shipped: sender filter, model + rules, amount extraction
// and, for the two pipelines, how often the extracted amount is right.
// See BENCHMARKS.md for how the test set is made.
import fs from "fs";
import path from "path";
import { THIS_REPO, parseArgs, prepareRepo, importFrom, gitCommit, sha256File, machine, quietly, readCsv } from "./lib/evalUtil.mjs";

const LABELS = ["NotTransaction", "Debit", "Credit"];

const args = parseArgs({
    test: path.join(THIS_REPO, "ML/sms_classifier/data/test.csv"),
    repo: THIS_REPO,
    model: path.join(THIS_REPO, "ML/new_model/sms_classifier.onnx"),
    vocab: path.join(THIS_REPO, "ML/sms_model_3class/vocab.txt"),
    out: "",
});

const scores = (truth, predicted) => {
    const matrix = LABELS.map(() => LABELS.map(() => 0));
    truth.forEach((t, i) => matrix[LABELS.indexOf(t)][LABELS.indexOf(predicted[i])]++);
    const prf = (tp, fp, fn) => {
        const precision = tp + fp ? tp / (tp + fp) : 0;
        const recall = tp + fn ? tp / (tp + fn) : 0;
        return { precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0, support: tp + fn };
    };
    const perClass = Object.fromEntries(LABELS.map((label, k) => {
        const tp = matrix[k][k];
        const fp = matrix.reduce((s, row, r) => s + (r === k ? 0 : row[k]), 0);
        const fn = matrix[k].reduce((s, v, c) => s + (c === k ? 0 : v), 0);
        return [label, prf(tp, fp, fn)];
    }));
    // Transaction vs not, ignoring debit/credit mix-ups.
    const isTx = (l) => l !== "NotTransaction";
    const tp = truth.filter((t, i) => isTx(t) && isTx(predicted[i])).length;
    const fp = truth.filter((t, i) => !isTx(t) && isTx(predicted[i])).length;
    const fn = truth.filter((t, i) => isTx(t) && !isTx(predicted[i])).length;
    return {
        accuracy: truth.filter((t, i) => t === predicted[i]).length / truth.length,
        macroF1: LABELS.reduce((s, l) => s + perClass[l].f1, 0) / LABELS.length,
        transactionDetection: prf(tp, fp, fn),
        perClass,
        confusionMatrix: { rows: "true", columns: "predicted", labels: LABELS, matrix },
    };
};

const amountScores = (rows, predicted, amounts) => {
    const isTx = (l) => l !== "NotTransaction";
    const found = rows.map((r, i) => i).filter((i) => isTx(rows[i].label) && isTx(predicted[i]));
    const right = found.filter((i) => Math.abs(amounts[i] - Number(rows[i].amount)) < 0.005);
    const fullyRight = rows.filter((r, i) => isTx(r.label) && predicted[i] === r.label && Math.abs(amounts[i] - Number(r.amount)) < 0.005);
    return {
        amountCorrectWhenDetected: found.length ? right.length / found.length : null,
        detectedTransactions: found.length,
        typeAndAmountCorrect: fullyRight.length / rows.filter((r) => isTx(r.label)).length,
    };
};

const runPipeline = async (sms, rows) => {
    const predicted = [], amounts = [];
    for (const r of rows) {
        const msg = { address: r.address, date: Number(r.date), body: r.body };
        const kept = sms.filterTransactionSms([msg]);
        const [tx] = kept.length ? await sms.parseTransactionSms(kept) : [];
        predicted.push(tx ? (tx.type === "credit" ? "Credit" : "Debit") : "NotTransaction");
        amounts.push(tx ? Number(tx.amount) : null);
    }
    return { predicted, amounts };
};

const main = async () => {
    const rows = readCsv(args.test);
    if (!rows.length) throw new Error(`${args.test} has no rows`);
    for (const r of rows) {
        if (!LABELS.includes(r.label)) throw new Error(`row ${r.id}: label ${JSON.stringify(r.label)} is not one of ${LABELS}`);
    }
    for (const f of [args.model, args.vocab]) if (!fs.existsSync(f)) throw new Error(`${f} not found`);

    const root = prepareRepo(args.repo);
    process.env.LLM_ENABLED = "false";
    process.env.GOOGLE_API_KEY ||= "offline-eval-not-used"; // older code builds an LLM client at import; it is never called
    process.env.SMS_ML_MODEL_PATH = path.resolve(args.model);
    process.env.SMS_VOCAB_PATH = path.resolve(args.vocab);

    process.env.SMS_ML_MODEL_ENABLED = "false";
    const rulesSms = await importFrom(root, "backend/src/services/sms.service.js", "rules");
    process.env.SMS_ML_MODEL_ENABLED = "true";
    const modelSms = await importFrom(root, "backend/src/services/sms.service.js", "model");

    const truth = rows.map((r) => r.label);
    const report = await quietly(async () => {
        const modelPred = [];
        let modelFailures = 0;
        for (const r of rows) {
            const p = (await modelSms.classifySingleMessage(r.body)).ml_probs;
            if (!p) modelFailures++;
            const probs = p ? [p.notTransaction, p.debit, p.credit] : [1, 0, 0];
            modelPred.push(LABELS[probs.indexOf(Math.max(...probs))]);
        }
        const rules = await runPipeline(rulesSms, rows);
        const pipeline = await runPipeline(modelSms, rows);
        return {
            model: { ...scores(truth, modelPred), inferenceFailures: modelFailures },
            rules: { ...scores(truth, rules.predicted), ...amountScores(rows, rules.predicted, rules.amounts) },
            pipeline: { ...scores(truth, pipeline.predicted), ...amountScores(rows, pipeline.predicted, pipeline.amounts) },
        };
    });

    const result = {
        command: `node backend/scripts/eval_sms.mjs ${process.argv.slice(2).join(" ")}`.trim(),
        code: { repo: root, commit: gitCommit(root) },
        model: { file: path.relative(THIS_REPO, path.resolve(args.model)), sha256: sha256File(args.model) },
        testSet: {
            file: path.relative(THIS_REPO, path.resolve(args.test)),
            sha256: sha256File(args.test),
            messages: rows.length,
            labels: Object.fromEntries(LABELS.map((l) => [l, truth.filter((t) => t === l).length])),
        },
        machine: machine(),
        date: new Date().toISOString(),
        results: report,
    };

    const pct = (x) => (x == null ? "n/a" : `${(100 * x).toFixed(1)}%`);
    console.log(`code ${result.code.commit} | model ${result.model.file} | test set ${result.testSet.messages} messages, sha256 ${result.testSet.sha256.slice(0, 12)}`);
    for (const [name, r] of Object.entries(report)) {
        const d = r.transactionDetection;
        console.log(`\n${name}: accuracy ${pct(r.accuracy)}, macro F1 ${r.macroF1.toFixed(3)}; transaction detection P ${pct(d.precision)} R ${pct(d.recall)} F1 ${d.f1.toFixed(3)}`);
        for (const l of LABELS) {
            const c = r.perClass[l];
            console.log(`  ${l.padEnd(15)} P ${pct(c.precision).padStart(6)}  R ${pct(c.recall).padStart(6)}  F1 ${c.f1.toFixed(3)}  n=${c.support}`);
        }
        console.log(`  confusion (rows true, columns predicted ${LABELS.join("/")}): ${JSON.stringify(r.confusionMatrix.matrix)}`);
        if ("amountCorrectWhenDetected" in r) {
            console.log(`  amount right on ${pct(r.amountCorrectWhenDetected)} of ${r.detectedTransactions} detected transactions; type and amount both right on ${pct(r.typeAndAmountCorrect)} of all transactions`);
        }
        if (r.inferenceFailures) console.log(`  model failed on ${r.inferenceFailures} messages (counted as NotTransaction)`);
    }
    if (args.out) {
        fs.writeFileSync(args.out, JSON.stringify(result, null, 2));
        console.log(`\nwrote ${args.out}`);
    }
};

main().catch((err) => {
    console.error(err.message);
    process.exit(1);
});
