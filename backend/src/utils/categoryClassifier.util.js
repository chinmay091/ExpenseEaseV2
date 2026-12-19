import { DEFAULT_CATEGORY_KEYWORDS } from "../constants/categoryMappings.js";

const normalizeText = (text) => {
    return (text || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").trim();
};

export const classifyByKeywords = (text) => {
    const normalized = normalizeText(text);

    for (const [category, keywords] of Object.entries(DEFAULT_CATEGORY_KEYWORDS)) {
        for (const keyword of keywords) {
            if (normalized.includes(keyword.toLowerCase())) {
                return {
                    category,
                    confidence: "high",
                    matchedKeyword: keyword,
                    source: "default_keywords",
                };
            }
        }
    }

    return null;
};
