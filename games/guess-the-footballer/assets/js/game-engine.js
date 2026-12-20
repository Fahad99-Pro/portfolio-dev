/**
 * GUESS THE FOOTBALLER — core game engine.
 *
 * Pure logic, no DOM, no Firebase. All six game modes run through this engine.
 * The engine never places the answer into the DOM; the target player id only
 * lives inside the session object held by app.js (JavaScript closure).
 * NOTE (honest limitation): a fully client-side game cannot be cheat-proof —
 * see README "Security model".
 */

import { getMode } from "./game-modes.js";
import { scoreQuestion, summarise } from "./scoring.js";
import { DEFAULT_SETTINGS } from "./defaults.js";

/* ------------------------------------------------------------------ */
/* Answer normalisation & validation                                   */
/* ------------------------------------------------------------------ */

/** Lowercase, strip accents/diacritics, remove punctuation, collapse spaces. */
export function normalizeAnswer(input) {
  if (input == null) return "";
  let s = String(input).trim().toLowerCase();
  try {
    s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); // ë → e
  } catch { /* older browsers: keep as-is */ }
  s = s
    .replace(/[\u2018\u2019\u02bc]/g, "'")   // fancy apostrophes
    .replace(/[^\p{L}\p{N}\s']/gu, " ")      // punctuation → space
    .replace(/'/g, "")                       // o'neill → oneill (joined)
    .replace(/\s+/g, " ")
    .trim();
  return s;
}

/** Aliases shorter than this are ignored (too ambiguous, e.g. "ronaldo"). */
export const MIN_ALIAS_LENGTH = 3;

/** An alias is accepted if it is long enough, or short but contains a digit (e.g. "R9", "CR7"). */
export function isUsableAlias(text) {
  const n = normalizeAnswer(text);
  if (!n) return false;
  if (/\d/.test(n)) return n.length >= 2;
  return n.length >= MIN_ALIAS_LENGTH;
}

/**
 * Build a lookup index of accepted answers → player ids.
 * An alias shared by two active players is dropped (ambiguity guard),
 * so no guess can accidentally match multiple footballers.
 */
export function buildAliasIndex(players) {
  const index = new Map(); // normalized → Set(playerId)
  const add = (text, id) => {
    if (!isUsableAlias(text)) return;
    const n = normalizeAnswer(text);
    if (!index.has(n)) index.set(n, new Set());
    index.get(n).add(id);
  };
  for (const p of players) {
    add(p.name, p.id);
    add(p.normalizedName || p.name, p.id);
    for (const a of p.aliases || []) add(a, p.id);
  }
  const clean = new Map();
  for (const [key, ids] of index) {
    if (ids.size === 1) clean.set(key, [...ids][0]);
    // size > 1 → ambiguous, intentionally dropped
  }
  return clean;
}

/**
 * Does `guess` correctly identify `player`?
 * When an alias index is supplied it is the single source of truth —
 * ambiguous aliases were already dropped from it, so they can never
 * slip back in through a per-player fallback.
 */
export function checkGuess(guess, player, aliasIndex) {
  const n = normalizeAnswer(guess);
  if (!n || !player) return false;
  if (aliasIndex) {
    return aliasIndex.get(n) === player.id;
  }
  if (n === normalizeAnswer(player.name)) return true;
  if (player.normalizedName && n === player.normalizedName) return true;
  for (const a of player.aliases || []) {
    if (n === normalizeAnswer(a)) return true;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Typeahead search (guess box)                                        */
/* ------------------------------------------------------------------ */

/** Minimum characters before the results list appears. */
export const MIN_SEARCH_LENGTH = 2;

function searchTokens(player) {
  const full = player.normalizedName || normalizeAnswer(player.name);
  const parts = full.split(" ").filter(Boolean);
  const aliasTokens = (player.aliases || []).map(normalizeAnswer).filter(Boolean);
  return { full, parts, aliasTokens };
}

/**
 * Search the roster as the player types.
 * Matches first name, last name, full name or any alias once the query has
 * at least MIN_SEARCH_LENGTH characters. Ranked results, best first.
 * The list only narrows what the player TYPED — it never hints at the answer.
 *
 * @returns {Array} matched players (max `limit`)
 */
export function searchPlayers(query, players, limit = 8) {
  const q = normalizeAnswer(query);
  if (q.length < MIN_SEARCH_LENGTH) return [];

  const results = [];
  for (const p of players) {
    const { full, parts, aliasTokens } = searchTokens(p);
    let rank = -1;
    if (full === q) rank = 0;                                   // exact full name
    else if (parts.some((t) => t.startsWith(q))) rank = 1;       // first/last name prefix
    else if (aliasTokens.some((t) => t.startsWith(q))) rank = 2; // alias prefix
    else if (full.includes(q)) rank = 3;                         // inside full name
    else if (aliasTokens.some((t) => t.includes(q))) rank = 4;   // inside alias
    if (rank >= 0) results.push({ player: p, rank });
  }

  results.sort((a, b) =>
    a.rank - b.rank || String(a.player.name).localeCompare(String(b.player.name))
  );
  return results.slice(0, limit).map((r) => r.player);
}

/* ------------------------------------------------------------------ */
/* Deterministic seeded randomness (daily challenges / shared links)    */
/* ------------------------------------------------------------------ */

/** xmur3 string hash → 32-bit seed */
export function hashString(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}

/** mulberry32 PRNG */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic shuffle (Fisher–Yates driven by the PRNG). */
export function seededShuffle(list, rng) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/* ------------------------------------------------------------------ */
/* Clue building                                                       */
/* ------------------------------------------------------------------ */

/**
 * Build the ordered clue list for a player + mode.
 * Each clue: { key, label, value }. Values never include the player's name.
 */
export function buildClues(player, mode) {
  const keys = (mode && mode.clueKeys) || getMode("classic").clueKeys;
  const clues = [];
  const push = (key, label, value) => {
    if (value !== undefined && value !== null && value !== "" && !(Array.isArray(value) && !value.length)) {
      clues.push({ key, label, value: Array.isArray(value) ? value.join(", ") : String(value) });
    }
  };

  for (const key of keys) {
    switch (key) {
      case "nationality":
        push("nationality", "Nationality", player.nationality);
        break;
      case "position":
        push("position", "Position", player.position);
        break;
      case "playingStyle":
        push("playingStyle", "Playing style", player.playingStyle);
        break;
      case "club": {
        const c = player.currentClub || (player.clubs && player.clubs[player.clubs.length - 1]);
        push("club", player.currentClub ? "Current club" : "Club", c);
        break;
      }
      case "clubJourney": {
        if (player.clubs && player.clubs.length) {
          clues.push({ key: "clubJourney", label: "Club journey", value: player.clubs.join(" → ") });
        }
        break;
      }
      case "clubJourneyStep": {
        // Expanded one step at a time by the engine (journey mode).
        if (player.clubs && player.clubs.length) {
          clues.push({ key: "clubJourneyStep", label: "Club journey", value: "", stepValue: player.clubs, revealed: 1 });
        }
        break;
      }
      case "shirtNumber":
        if (player.shirtNumber !== undefined && player.shirtNumber !== null && player.shirtNumber !== "") {
          clues.push({ key: "shirtNumber", label: "Famous shirt number", value: String(player.shirtNumber) });
        }
        break;
      case "birthYear":
        if (player.birthYear) {
          clues.push({ key: "birthYear", label: "Born", value: String(player.birthYear) });
        }
        break;
      case "preferredFoot":
        push("preferredFoot", "Preferred foot", player.preferredFoot);
        break;
      case "achievement":
        if (player.careerAchievements && player.careerAchievements.length) {
          // Reveal achievements one at a time across clue reveals.
          clues.push({
            key: "achievement",
            label: "Career achievement",
            value: player.careerAchievements[0],
            stepValue: player.careerAchievements,
            revealed: 1
          });
        }
        break;
      default:
        break;
    }
  }
  return clues;
}

/* ------------------------------------------------------------------ */
/* Session creation & control                                          */
/* ------------------------------------------------------------------ */

function pickForRound(mode, pool, usedIds, settings, roundIndex, rng) {
  if (mode.difficulty !== "ramp") {
    const fresh = pool.filter((p) => !usedIds.has(p.id));
    if (!fresh.length) return null;
    return fresh[Math.floor(rng() * fresh.length)];
  }
  // Endless ramp: easy → medium → hard with graceful fallback.
  const easyR = settings.endless?.easyRounds ?? 5;
  const medR = settings.endless?.mediumRounds ?? 5;
  const diff = roundIndex < easyR ? "easy" : roundIndex < easyR + medR ? "medium" : "hard";
  const fresh = pool.filter((p) => !usedIds.has(p.id));
  if (!fresh.length) return null;
  let bucket = fresh.filter((p) => (p.difficulty || "medium") === diff);
  if (!bucket.length) bucket = fresh; // small pool fallback
  return bucket[Math.floor(rng() * bucket.length)];
}

/**
 * Create a playable session.
 *
 * @param {object} opts
 * @param {string} opts.modeId
 * @param {Array}  opts.players        active player pool
 * @param {object} opts.settings       merged game settings
 * @param {number} [opts.questionCount]
 * @param {string} [opts.seed]         hex seed for deterministic selection
 * @param {string[]} [opts.fixedIds]   exact player ids (shared challenge links)
 * @param {string} [opts.difficulty]   easy|medium|hard|mixed (filters pool)
 * @returns session object (see README for shape)
 */
export function createSession({
  modeId = "classic",
  players = [],
  settings = DEFAULT_SETTINGS,
  questionCount,
  seed = null,
  fixedIds = null,
  difficulty = null,
  challengeCode = null
} = {}) {
  const mode = getMode(modeId);
  const rng = seed ? mulberry32(hashString(seed)) : Math.random;
  const byId = new Map(players.map((p) => [p.id, p]));

  // --- Build the question list ---------------------------------------
  let pool = players;
  if (difficulty && difficulty !== "mixed" && mode.difficulty !== "ramp") {
    const filtered = pool.filter((p) => (p.difficulty || "medium") === difficulty);
    if (filtered.length) pool = filtered;
  }

  let questions = [];
  let poolTooSmall = false;

  if (fixedIds && fixedIds.length) {
    questions = fixedIds.map((id) => byId.get(id)).filter(Boolean);
    poolTooSmall = questions.length < fixedIds.length;
  } else if (mode.endless) {
    // Endless mode: questions are drawn on demand with a difficulty ramp,
    // so the initial list stays empty (the first question is drawn below).
    questions = [];
  } else {
    const count = Number.isFinite(questionCount) && questionCount > 0
      ? questionCount
      : (Number.isFinite(mode.questionCount) ? mode.questionCount : settings.questionsPerSession);
    const shuffled = seed ? seededShuffle(pool, rng) : seededShuffle(pool, Math.random);
    if (shuffled.length < count) poolTooSmall = shuffled.length < count;
    questions = shuffled.slice(0, Math.min(count, shuffled.length || 0));
  }

  if (!questions.length && !mode.endless) {
    return { error: "NO_QUESTIONS", mode, modeId: mode.id };
  }

  const state = {
    mode,
    modeId: mode.id,
    settings,
    questions: questions.map((p) => ({ id: p.id })),
    byId,
    aliasIndex: buildAliasIndex(players),
    index: 0,
    usedIds: new Set(questions.map((p) => p.id)),
    status: "playing", // playing | finished
    challengeCode: challengeCode || null,
    seed: seed || null,
    totalQuestions: questions.length,
    poolTooSmall,
    stats: {
      score: 0,
      hintsUsed: 0,
      skipped: 0,
      streak: 0,
      bestStreak: 0,
      results: []
    },
    q: null, // current question state
    _roundIndex: 0
  };

  // Endless: draw the opening question (round 0 → easy) right away.
  if (mode.endless) {
    const first = pickForRound({ ...mode, difficulty: "ramp" }, pool, state.usedIds, settings, 0, rng);
    if (!first) return { error: "NO_QUESTIONS", mode, modeId: mode.id };
    state.usedIds.add(first.id);
    state.questions.push({ id: first.id });
    state.totalQuestions = 1;
  }

  _loadQuestion(state);
  return state;
}

function _loadQuestion(state) {
  const mode = state.mode;
  const meta = state.questions[state.index];
  const player = state.byId.get(meta.id);
  const clues = buildClues(player, mode);
  state.q = {
    playerId: player.id,
    clues,
    // The first clue is always visible so the question is never blank;
    // further clues unlock by wrong guess (auto) or the reveal button (manual).
    revealedCount: Math.min(1, clues.length),
    attempt: 0,
    maxAttempts: state.settings.modeAttempts?.[mode.attemptsKey] ?? mode.attempts ?? 4,
    hintsUsed: 0,
    status: "active", // active | correct | failed | skipped
    feedback: null,
    usedFallbackClue: false
  };

}

function _clampScore(state) {
  if (!state.settings.allowNegative) state.stats.score = Math.max(0, state.stats.score);
}

/** Currently visible clues for the mystery area. */
export function visibleClues(state) {
  if (!state.q) return [];
  return state.q.clues.slice(0, state.q.revealedCount).map((c) => {
    if (c.key === "clubJourneyStep") {
      const shown = (c.stepValue || []).slice(0, c.revealed || 0);
      return { ...c, value: shown.length ? shown.join(" → ") : "…" };
    }
    if (c.key === "achievement" && c.stepValue && (c.revealed || 0) > 1) {
      return { ...c, value: (c.stepValue || []).slice(0, c.revealed).join(" · ") };
    }
    return c;
  });
}

/** Reveal the next clue (manual modes / hint button / after a wrong guess). */
export function revealNextClue(state) {
  const q = state.q;
  if (!q || q.status !== "active") return false;
  if (q.revealedCount >= q.clues.length) return false;

  const clue = q.clues[q.revealedCount];
  // Step-type clues (club journey / achievements) expand in place first.
  if (clue.stepValue) {
    const total = clue.stepValue.length;
    const shown = clue.revealed || 0;
    if (clue.key === "clubJourneyStep") {
      if (shown < total) {
        clue.revealed = Math.min(total, shown + 1);
        if (clue.revealed >= total) q.revealedCount += 1;
        return true;
      }
    } else if (clue.key === "achievement") {
      if (shown < total) {
        clue.revealed = Math.min(total, shown + 1);
        return true;
      }
      q.revealedCount += 1;
      return true;
    }
  }
  q.revealedCount += 1;
  return true;
}

/**
 * Submit a guess.
 * @returns {{correct:boolean, gameQuestionOver:boolean, points:number, breakdown:string[], message:string}}
 */
export function submitGuess(state, guess) {
  const q = state.q;
  if (!q || state.status !== "playing" || q.status !== "active") {
    return { correct: false, gameQuestionOver: true, points: 0, breakdown: [], message: "" };
  }

  const player = state.byId.get(q.playerId);
  const correct = checkGuess(guess, player, state.aliasIndex);
  q.attempt += 1;

  // NOTE: results are recorded per QUESTION (final outcome), not per guess,
  // so totals always equal the number of questions played.

  if (correct) {
    state.stats.results.push({
      playerId: q.playerId,
      correct: true,
      attempt: q.attempt,
      hintsUsed: q.hintsUsed,
      skipped: false
    });
    const { points, breakdown } = scoreQuestion({
      attempt: q.attempt,
      hintsUsed: q.hintsUsed,
      difficulty: player.difficulty || "medium",
      applyDifficultyBonus: !!state.mode.endless,
      scoring: state.settings.scoring,
      allowNegative: state.settings.allowNegative
    });
    state.stats.score += points;
    _clampScore(state);
    state.stats.streak += 1;
    if (state.stats.streak > state.stats.bestStreak) state.stats.bestStreak = state.stats.streak;
    q.status = "correct";
    q.feedback = { type: "correct", message: "Correct!" };
    return { correct: true, gameQuestionOver: true, points, breakdown, message: `+${points}` };
  }

  // Wrong guess → auto-reveal next clue (auto modes) or small nudge (manual modes).
  if (state.mode.reveal === "auto") revealNextClue(state);

  if (q.attempt >= q.maxAttempts) {
    q.status = "failed";
    q.feedback = { type: "failed", message: "Out of attempts!" };
    state.stats.streak = 0;
    state.stats.results.push({
      playerId: q.playerId,
      correct: false,
      attempt: q.attempt,
      hintsUsed: q.hintsUsed,
      skipped: false
    });
    return { correct: false, gameQuestionOver: true, points: 0, breakdown: [], message: "Out of attempts" };
  }

  q.feedback = {
    type: "wrong",
    message: q.attempt === 1 ? "Not quite — try again." : "Wrong — one more clue unlocked."
  };
  return { correct: false, gameQuestionOver: false, points: 0, breakdown: [], message: q.feedback.message };
}

/** Spend a hint: reveals the next clue and applies the hint penalty on scoring. */
export function useHint(state) {
  const q = state.q;
  if (!q || q.status !== "active" || !state.settings.hintsEnabled) return false;
  const revealed = revealNextClue(state);
  if (revealed) q.hintsUsed += 1;
  return revealed;
}

/** Skip the current question (0 points). */
export function skipQuestion(state) {
  const q = state.q;
  if (!q || q.status !== "active" || state.settings.skipEnabled === false) return false;
  q.status = "skipped";
  state.stats.skipped += 1;
  state.stats.streak = 0;
  state.stats.results.push({
    playerId: q.playerId,
    correct: false,
    attempt: q.attempt,
    hintsUsed: q.hintsUsed,
    skipped: true
  });
  return true;
}

/** Move to the next question (or finish the session). */
export function nextQuestion(state) {
  if (state.status !== "playing") return false;

  // Endless mode appends a fresh question from the difficulty ramp.
  if (state.mode.endless) {
    const nextRound = state._roundIndex + 1;
    const next = pickForRound(
      { ...state.mode, difficulty: "ramp" },
      [...state.byId.values()],
      state.usedIds,
      state.settings,
      nextRound,
      Math.random
    );
    if (!next) {
      state.status = "finished"; // pool exhausted — a true streak survivor
      return false;
    }
    state.usedIds.add(next.id);
    state.questions.push({ id: next.id });
    state.totalQuestions += 1;
    state.index += 1;
    state._roundIndex = nextRound;
    _loadQuestion(state);
    return true;
  }

  state.index += 1;
  if (state.index >= state.totalQuestions) {
    state.status = "finished";
    return false;
  }
  _loadQuestion(state);
  return true;
}

/** The player who must be identified (held out of the DOM until reveal). */
export function currentTarget(state) {
  return state.q ? state.byId.get(state.q.playerId) : null;
}

/** End (or summarise) the session. */
export function finishSession(state) {
  state.status = "finished";
  return summarise({
    score: state.stats.score,
    results: state.stats.results,
    bestStreak: state.stats.bestStreak,
    hintsUsed: state.stats.hintsUsed,
    skipped: state.stats.skipped
  });
}

export function sessionSummary(state) {
  return summarise({
    score: state.stats.score,
    results: state.stats.results,
    bestStreak: state.stats.bestStreak,
    hintsUsed: state.stats.hintsUsed,
    skipped: state.stats.skipped
  });
}
