// Error of next-month spending forecasts on your real monthly spending (from labeled SMS).
//
//   node backend/scripts/eval_budget.mjs --lstm-repo ../ee-baseline
//   node backend/scripts/eval_budget.mjs --lstm-repo ../ee-baseline --probe   # LSTM on made-up series only
//
// Monthly total = sum of the hand-labeled amounts of Debit messages in that calendar month
// (India time). The first and last month of the export are dropped as partial; months in
// between with no debits count as 0. For every month that has at least --min-history full
// months before it, each method forecasts it from (up to 12, as in production) earlier months:
//   ewma   backend/src/services/budgetForecast.service.js (this checkout; the budget engine)
//   lstm   backend/src/services/budgetLstm.service.js from --lstm-repo (the removed LSTM,
//          e.g. a worktree at 1ec4822); months where it fell back to EWMA are reported
//   naive  last month's total
// All methods are scored on the same months. The forecasters are not trained on this data.
import fs from "fs";
import path from "path";
import { THIS_REPO, parseArgs, prepareRepo, importFrom, gitCommit, sha256File, machine, quietly, readCsv } from "./lib/evalUtil.mjs";

const HISTORY_WINDOW = 12; // budget.service.js generateBudgetsForUser({ months = 12 })
const IST_OFFSET_MS = 5.5 * 3600 * 1000;

const args = parseArgs({
    data: path.join(THIS_REPO, "ML/sms_classifier/data/real_sms_labeled.csv"),
    lstmRepo: "",
    minHistory: "6", // the LSTM needs 6 months; with fewer it returns the EWMA fallback
    probe: false,
    out: "",
});

const monthKey = (ms) => new Date(Number(ms) + IST_OFFSET_MS).toISOString().slice(0, 7);

const monthlyTotals = (rows) => {
    const totals = new Map();
    for (const r of rows) {
        const key = monthKey(r.date);
        totals.set(key, (totals.get(key) ?? 0) + (r.label === "Debit" ? Number(r.amount) : 0));
    }
    const keys = [...totals.keys()].sort();
    if (keys.length < 3) return [];
    const series = [];
    for (let d = new Date(`${keys[1]}-01T00:00:00Z`); d.toISOString().slice(0, 7) < keys.at(-1); d.setUTCMonth(d.getUTCMonth() + 1)) {
        const key = d.toISOString().slice(0, 7);
        series.push({ ds: key, y: Math.round((totals.get(key) ?? 0) * 100) / 100 });
    }
    return series;
};

const errors = (pairs) => {
    const withActual = pairs.filter((p) => p.actual > 0);
    return {
        forecasts: pairs.length,
        mae: pairs.reduce((s, p) => s + Math.abs(p.forecast - p.actual), 0) / pairs.length,
        mape: withActual.length ? withActual.reduce((s, p) => s + Math.abs(p.forecast - p.actual) / p.actual, 0) / withActual.length : null,
        mapeExcludedZeroMonths: pairs.length - withActual.length,
    };
};

const PROBES = {
    "flat 100": Array(6).fill(100),
    "flat 3,000": Array(6).fill(3000),
    "flat 50,000": Array(6).fill(50000),
    "rising 1,000 to 6,000": [1000, 2000, 3000, 4000, 5000, 6000],
    "falling 6,000 to 1,000": [6000, 5000, 4000, 3000, 2000, 1000],
};

const main = async () => {
    process.env.BUDGET_LSTM_MODEL_PATH ||= path.join(THIS_REPO, "ML/budget-service/models/budget_lstm.onnx");
    process.env.BUDGET_LSTM_SCALERS_PATH ||= path.join(THIS_REPO, "ML/budget-service/models/scalers.json");
    const ewma = await importFrom(THIS_REPO, "backend/src/services/budgetForecast.service.js", "ewma");
    let lstm = null, lstmRoot = null;
    if (args.lstmRepo) {
        lstmRoot = prepareRepo(args.lstmRepo);
        lstm = await importFrom(lstmRoot, "backend/src/services/budgetLstm.service.js", "lstm");
    }

    const result = {
        command: `node backend/scripts/eval_budget.mjs ${process.argv.slice(2).join(" ")}`.trim(),
        code: { ewma: gitCommit(THIS_REPO), lstm: lstmRoot ? gitCommit(lstmRoot) : "not run (no --lstm-repo)" },
        machine: machine(),
        date: new Date().toISOString(),
    };

    if (lstm) {
        result.lstmProbe = await quietly(async () => {
            const out = {};
            for (const [name, values] of Object.entries(PROBES)) {
                const history = values.map((y, i) => ({ ds: `2026-0${i + 1}`, y }));
                const l = await lstm.predictBudget(history);
                out[name] = { lstm: l.predicted_spend, lstmMethod: l.method, ewma: (await ewma.predictBudget(history)).predicted_spend };
            }
            return out;
        });
        console.log("LSTM vs EWMA on made-up 6-month series:");
        for (const [name, p] of Object.entries(result.lstmProbe)) {
            console.log(`  ${name.padEnd(24)} lstm ${String(p.lstm).padStart(9)} (${p.lstmMethod})  ewma ${p.ewma}`);
        }
    }

    if (!args.probe) {
        const rows = readCsv(args.data).filter((r) => r.label);
        const series = monthlyTotals(rows);
        const minHistory = Number(args.minHistory);
        const pairs = { ewma: [], lstm: [], naive: [] };
        let lstmFallbacks = 0;
        await quietly(async () => {
            for (let t = minHistory; t < series.length; t++) {
                const history = series.slice(Math.max(0, t - HISTORY_WINDOW), t);
                const actual = series[t].y;
                pairs.ewma.push({ month: series[t].ds, actual, forecast: (await ewma.predictBudget(history)).predicted_spend });
                pairs.naive.push({ month: series[t].ds, actual, forecast: history.at(-1).y });
                if (lstm) {
                    const l = await lstm.predictBudget(history);
                    if (l.method !== "lstm") lstmFallbacks++;
                    pairs.lstm.push({ month: series[t].ds, actual, forecast: l.predicted_spend });
                }
            }
        });

        result.data = {
            file: path.relative(THIS_REPO, path.resolve(args.data)),
            sha256: sha256File(args.data),
            labeledMessages: rows.length,
            debitMessages: rows.filter((r) => r.label === "Debit").length,
            months: series.map((m) => m.ds),
        };
        result.minHistory = minHistory;
        result.results = Object.fromEntries(Object.entries(pairs).filter(([, p]) => p.length).map(([k, p]) => [k, { ...errors(p), months: p }]));
        if (lstm) result.results.lstm.fellBackToEwma = lstmFallbacks;

        console.log(`\n${series.length} full months (${series[0]?.ds ?? "-"} to ${series.at(-1)?.ds ?? "-"}), forecasting each month with >= ${minHistory} months before it`);
        if (!pairs.ewma.length) {
            console.log("not enough months to forecast anything; export a longer SMS history");
        }
        for (const [name, r] of Object.entries(result.results)) {
            const mape = r.mape == null ? "n/a" : `${(100 * r.mape).toFixed(1)}%`;
            console.log(`  ${name.padEnd(6)} MAE ${r.mae.toFixed(0).padStart(8)}  MAPE ${mape.padStart(7)}  over ${r.forecasts} months${r.fellBackToEwma ? ` (fell back to EWMA ${r.fellBackToEwma}x)` : ""}`);
        }
        if (pairs.ewma.length && pairs.ewma.length < 6) console.log("  warning: fewer than 6 forecast months; treat these numbers as anecdotal");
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
