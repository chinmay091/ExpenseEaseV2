import fs from "fs";

let vocab = null;
let vocabMap = {};

export const loadVocab = (vocabPath) => {
    if (vocab) return true;
    try {
        const vocabText = fs.readFileSync(vocabPath, "utf-8");
        vocab = vocabText.split("\n").map(line => line.trim());
        vocab.forEach((token, idx) => { vocabMap[token] = idx; });
        console.log("[Tokenizer] Vocab loaded:", vocab.length, "tokens");
        return true;
    } catch (error) {
        console.error("[Tokenizer] Failed to load vocab:", error.message);
        return false;
    }
};

export const isVocabLoaded = () => vocab !== null;

// The tokenizer below mirrors Hugging Face's BERT tokenizer (uncased), so the model sees the
// same input ids in production as in training. test/sms-pipeline.test.js checks this against
// ids produced by the Python tokenizer.

const isWhitespace = (ch) => ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || /\p{Zs}/u.test(ch);

const isControl = (ch) => ch !== "\t" && ch !== "\n" && ch !== "\r" && /\p{C}/u.test(ch);

const isPunctuation = (ch) => {
    const cp = ch.codePointAt(0);
    if ((cp >= 33 && cp <= 47) || (cp >= 58 && cp <= 64) || (cp >= 91 && cp <= 96) || (cp >= 123 && cp <= 126)) {
        return true;
    }
    return /\p{P}/u.test(ch);
};

const isCjk = (cp) =>
    (cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x20000 && cp <= 0x2a6df) || (cp >= 0x2a700 && cp <= 0x2b73f) ||
    (cp >= 0x2b740 && cp <= 0x2b81f) || (cp >= 0x2b820 && cp <= 0x2ceaf) ||
    (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0x2f800 && cp <= 0x2fa1f);

// Clean, lowercase, strip accents, and split on whitespace and punctuation (kept as tokens).
const basicTokenize = (text) => {
    let cleaned = "";
    for (const ch of text) {
        const cp = ch.codePointAt(0);
        if (cp === 0 || cp === 0xfffd || isControl(ch)) continue;
        if (isWhitespace(ch)) cleaned += " ";
        else if (isCjk(cp)) cleaned += ` ${ch} `;
        else cleaned += ch;
    }

    const words = [];
    for (const raw of cleaned.split(" ")) {
        if (!raw) continue;
        const word = raw.toLowerCase().normalize("NFD").replace(/\p{Mn}/gu, "");
        let current = "";
        for (const ch of word) {
            if (isPunctuation(ch)) {
                if (current) words.push(current);
                words.push(ch);
                current = "";
            } else {
                current += ch;
            }
        }
        if (current) words.push(current);
    }
    return words;
};

// Greedy longest-match WordPiece; a word that cannot be fully matched becomes [UNK].
const wordPiece = (word) => {
    const chars = Array.from(word);
    if (chars.length > 100) return ["[UNK]"];

    const pieces = [];
    let start = 0;
    while (start < chars.length) {
        let end = chars.length;
        let piece = null;
        while (start < end) {
            const candidate = (start > 0 ? "##" : "") + chars.slice(start, end).join("");
            if (Object.hasOwn(vocabMap, candidate)) {
                piece = candidate;
                break;
            }
            end--;
        }
        if (piece === null) return ["[UNK]"];
        pieces.push(piece);
        start = end;
    }
    return pieces;
};

export const tokenize = (text, maxLength = 128) => {
    if (!vocab) return null;
    const pieces = basicTokenize(text).flatMap(wordPiece);
    return ["[CLS]", ...pieces.slice(0, maxLength - 2), "[SEP]"];
};

export const tokensToIds = (tokens, maxLength = 128) => {
    const inputIds = new BigInt64Array(maxLength).fill(BigInt(0));
    const attentionMask = new BigInt64Array(maxLength).fill(BigInt(0));

    for (let i = 0; i < Math.min(tokens.length, maxLength); i++) {
        const id = vocabMap[tokens[i]] ?? vocabMap["[UNK]"] ?? 100;
        inputIds[i] = BigInt(id);
        attentionMask[i] = BigInt(1);
    }

    return { inputIds, attentionMask };
};

export const softmax = (logits) => {
    const maxLogit = Math.max(...logits);
    const expScores = logits.map(l => Math.exp(l - maxLogit));
    const sumExp = expScores.reduce((a, b) => a + b, 0);
    return expScores.map(e => e / sumExp);
};
