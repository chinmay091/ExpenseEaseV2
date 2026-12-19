/**
 * Budget forecast - EWMA
 * Predicts next month's spending for one category from its monthly history.
 *
 * An LSTM (ML/budget-service/notebooks/train_lstm.py) was tried here earlier. It was trained on
 * 70 synthetic sequences and predicted about 2,200-3,050 whatever the input, so it was removed
 * from the budget path; see BENCHMARKS.md.
 */

const EWMA_ALPHA = 0.3;

const calculateTrend = (amounts) => {
    if (amounts.length < 2) return "stable";
    const n = amounts.length;
    const xMean = (n - 1) / 2;
    const yMean = amounts.reduce((a, b) => a + b, 0) / n;

    let num = 0, den = 0;
    for (let i = 0; i < n; i++) {
        num += (i - xMean) * (amounts[i] - yMean);
        den += (i - xMean) ** 2;
    }

    const slope = den !== 0 ? num / den : 0;
    const relSlope = yMean !== 0 ? slope / yMean : 0;

    return relSlope > 0.05 ? "up" : relSlope < -0.05 ? "down" : "stable";
};

const calculateVolatility = (amounts) => {
    if (amounts.length < 2) return 0.5;
    const mean = amounts.reduce((a, b) => a + b, 0) / amounts.length;
    if (mean === 0) return 0.5;
    const variance = amounts.reduce((sum, val) => sum + (val - mean) ** 2, 0) / amounts.length;
    return Math.min(Math.sqrt(variance) / mean, 1.0);
};

const calculateConfidence = (historyLen, volatility) => {
    const h = Math.min(historyLen / 12, 1.0);
    const v = 1 - volatility;
    return Math.round((h * 0.3 + v * 0.3 + 0.6 * 0.4) * 100) / 100;
};

export const predictBudget = async (history) => {
    const amounts = history
        .filter(h => h.y != null)
        .map(h => parseFloat(h.y));

    if (!amounts.length) {
        return { predicted_spend: 0, trend: "stable", volatility_score: 0.5, confidence: 0.15, method: "no_data" };
    }

    let ewma = amounts[0];
    for (const val of amounts.slice(1)) {
        ewma = EWMA_ALPHA * val + (1 - EWMA_ALPHA) * ewma;
    }

    const trend = calculateTrend(amounts);
    const mult = { up: 1.05, down: 0.95, stable: 1.0 }[trend];
    const vol = calculateVolatility(amounts);

    return {
        predicted_spend: Math.round(ewma * mult * 100) / 100,
        trend,
        volatility_score: Math.round(vol * 100) / 100,
        confidence: Math.round(calculateConfidence(amounts.length, vol) * 0.8 * 100) / 100,
        method: "ewma"
    };
};
