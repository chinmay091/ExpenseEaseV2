// Shared helpers for the accuracy evaluation scripts (eval_sms.mjs, eval_budget.mjs).
import { execFileSync } from "child_process";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

export const THIS_REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export const parseArgs = (defaults) => {
    const args = { ...defaults };
    const argv = process.argv.slice(2);
    for (let i = 0; i < argv.length; i++) {
        const key = argv[i].replace(/^--/, "").replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        if (!(key in defaults)) throw new Error(`unknown option ${argv[i]}`);
        args[key] = typeof defaults[key] === "boolean" ? true : argv[++i];
    }
    return args;
};

// Code from another checkout (e.g. `git worktree add ../ee-baseline 1ec4822`) is run with this
// checkout's installed packages; a worktree has no node_modules of its own.
export const prepareRepo = (repo) => {
    const root = path.resolve(repo);
    const modules = path.join(root, "backend/node_modules");
    if (!fs.existsSync(modules)) {
        fs.symlinkSync(path.join(THIS_REPO, "backend/node_modules"), modules, "junction");
        console.log(`linked ${modules} -> this checkout's backend/node_modules (a junction: remove it with "rmdir" before deleting that folder)`);
    }
    return root;
};

export const importFrom = (root, file, tag) => import(`${pathToFileURL(path.join(root, file)).href}?${tag}`);

export const gitCommit = (root) => {
    const git = (...a) => execFileSync("git", ["-C", root, ...a], { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    try {
        const head = git("rev-parse", "--short", "HEAD");
        const dirty = git("status", "--porcelain", "--", "backend/src");
        return dirty ? `${head} + uncommitted changes in backend/src` : head;
    } catch {
        return "unknown (not a git checkout)";
    }
};

export const sha256File = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

export const machine = () => ({
    cpu: os.cpus()[0]?.model.trim(),
    cores: os.cpus().length,
    ramGb: Math.round(os.totalmem() / 2 ** 30),
    os: `${os.type()} ${os.release()}`,
    node: process.version,
});

// The services log every message; keep the report readable.
export const quietly = async (fn) => {
    const { log, error, warn } = console;
    console.log = console.error = console.warn = () => {};
    try {
        return await fn();
    } finally {
        Object.assign(console, { log, error, warn });
    }
};

// Minimal CSV reader (quoted fields, commas and newlines inside quotes), enough for the files
// written by ML/sms_classifier/*.py.
export const readCsv = (file) => {
    const text = fs.readFileSync(file, "utf-8").replace(/^\uFEFF/, "");
    const rows = [];
    let row = [], field = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
            else if (c === '"') quoted = false;
            else field += c;
        } else if (c === '"') quoted = true;
        else if (c === ",") { row.push(field); field = ""; }
        else if (c === "\n" || c === "\r") {
            if (c === "\r" && text[i + 1] === "\n") i++;
            row.push(field); rows.push(row); row = []; field = "";
        } else field += c;
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    const [header, ...body] = rows.filter((r) => r.length > 1 || r[0]);
    return body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""])));
};
