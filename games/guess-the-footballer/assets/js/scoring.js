/**
 * Scoring engine — pure functions, fully configurable from the admin panel.
 */

import { DEFAULT_SETTINGS } from "./defaults.js";

/**
 * Points awarded for a correct answer on a given attempt number (1-based).
 * Falls back to the last configured value when attempts exceed the table.
 */
export function attemptPoints(scoring, attemptNumber) {
  const table = (scoring && scoring.byAttempt) || DEFAULT_SETTINGS.scoring.byAttempt;
  if (!table.length) return 0;
  const idx = Math.min(Math.max(1, attemptNumber) - 1, table.length - 1);
  return table[idx];
}

/**
 * Compute the score for one answered question.
 * @param {object} opts
 * @param {number} opts.attempt     1-based attempt number on which it was correct
 * @param {number} opts.hintsUsed   hints consumed before answering
 * @param {boolean} opts.skipped
 * @param {string} opts.difficulty  easy|medium|hard (endless bonus)
 * @param {boolean} opts.applyDifficultyBonus
 * @param {object} opts.scoring     settings.scoring
 * @param {boolean} opts.allowNegative
 * @returns {{points:number, breakdown:string[]}}
 */
export function scoreQuestion({
  attempt = 1,
  hintsUsed = 0,
  skipped = false,
  difficulty = "medium",
  applyDifficultyBonus = false,
  scoring = DEFAULT_SETTINGS.scoring,
  allowNegative = false
} = {}) {
  const breakdown = [];
  if (skipped) {
    const pts = scoring.skip ?? 0;
    breakdown.push(`Skipped: ${pts >= 0 ? "+" : ""}${pts}`);
    return { points: allowNegative ? pts : Math.max(0, pts), breakdown };
  }

  let points = attemptPoints(scoring, attempt);
  breakdown.push(`Attempt ${attempt}: +${points}`);

  const hints = Math.max(0, hintsUsed | 0);
  if (hints > 0) {
    const penalty = (scoring.hintPenalty ?? DEFAULT_SETTINGS.scoring.hintPenalty) * hints;
    points -= penalty;
    breakdown.push(`Hints ×${hints}: −${penalty}`);
  }

  if (applyDifficultyBonus) {
    const bonusTable = scoring.difficultyBonus || DEFAULT_SETTINGS.scoring.difficultyBonus;
    const bonus = bonusTable[difficulty] || 0;
    if (bonus) {
      points += bonus;
      breakdown.push(`${difficulty} bonus: +${bonus}`);
    }
  }

  if (!allowNegative) points = Math.max(0, points);
  return { points, breakdown };
}

/** Session summary statistics. */
export function summarise({ score = 0, results = [], bestStreak = 0, hintsUsed = 0, skipped = 0 } = {}) {
  const total = results.length;
  const correct = results.filter((r) => r.correct).length;
  const incorrect = results.filter((r) => !r.correct && !r.skipped).length;
  const skippedCount = results.filter((r) => r.skipped).length;
  const accuracy = total ? Math.round((correct / total) * 100) : 0;
  const attemptsOnCorrect = results.filter((r) => r.correct).map((r) => r.attempt || 1);
  const avgAttempts = attemptsOnCorrect.length
    ? +(attemptsOnCorrect.reduce((a, b) => a + b, 0) / attemptsOnCorrect.length).toFixed(2)
    : 0;
  return {
    score: Math.max(0, score),
    total,
    correct,
    incorrect,
    skipped: skippedCount,
    accuracy,
    bestStreak,
    hintsUsed,
    avgAttempts
  };
}

/** Format helpers used by the UI. */
export function formatScore(n) {
  return Math.max(0, Math.round(n || 0)).toLocaleString("en-US");
}
