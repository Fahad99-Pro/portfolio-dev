/**
 * Daily challenges & shareable challenge links.
 *
 * Daily challenge resolution order:
 *   1. Published doc  dailyChallenges/YYYY-MM-DD  (pinned by the admin — wins)
 *   2. Deterministic generation from a UTC-date seed over the active pool
 *      (identical for every player on that date as long as the pool is stable).
 *
 * Challenge links encode the EXACT player id list (not answers), so a friend
 * receives the same questions in the same order regardless of pool changes.
 */

import { hashString, mulberry32, seededShuffle } from "./game-engine.js";

/** UTC date string YYYY-MM-DD — the single timezone used for daily resets. */
export function utcDateStr(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** ISO week key YYYY-Www (UTC) for weekly leaderboards. */
export function utcWeekStr(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNr = (target.getUTCDay() + 6) % 7; // Monday = 0
  target.setUTCDate(target.getUTCDate() - dayNr + 3); // nearest Thursday
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const week =
    1 +
    Math.round(
      ((target - firstThursday) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7
    );
  return `${target.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** Stable seed for a given UTC date. */
export function dailySeedStr(dateStr) {
  return `gtf-daily-${dateStr}`;
}

/**
 * Deterministically choose the daily question ids for a date.
 * Everyone with the same date + same active pool gets the same sequence.
 */
export function generateDailyIds(dateStr, players, count) {
  const rng = mulberry32(hashString(dailySeedStr(dateStr)));
  const ordered = [...players].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const picked = seededShuffle(ordered, rng).slice(0, Math.max(1, count));
  return picked.map((p) => p.id);
}

/**
 * Resolve the daily challenge definition.
 * @returns {Promise<{date:string, playerIds:string[], difficulty:string, source:'published'|'generated', questionCount:number}>}
 */
export async function resolveDailyChallenge({ players, settings, fetchDoc }) {
  const date = utcDateStr();
  const cfg = settings.daily || { enabled: true, questionCount: 5, difficulty: "medium" };
  const count = Math.max(1, cfg.questionCount || 5);

  if (typeof fetchDoc === "function") {
    try {
      const doc = await fetchDoc(date);
      if (doc && Array.isArray(doc.playerIds) && doc.playerIds.length) {
        return {
          date,
          playerIds: doc.playerIds.slice(0, count),
          difficulty: doc.difficulty || cfg.difficulty || "medium",
          source: "published",
          questionCount: doc.playerIds.length
        };
      }
    } catch { /* fall through to deterministic generation */ }
  }

  return {
    date,
    playerIds: generateDailyIds(date, players, count),
    difficulty: cfg.difficulty || "medium",
    source: "generated",
    questionCount: count
  };
}

/* ------------------------------------------------------------------ */
/* Shareable challenge links                                           */
/* ------------------------------------------------------------------ */

function b64urlEncode(obj) {
  const json = JSON.stringify(obj);
  const b64 = btoa(unescape(encodeURIComponent(json)));
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(str) {
  let b64 = str.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";
  const json = decodeURIComponent(escape(atob(b64)));
  return JSON.parse(json);
}

/** Build a challenge URL for the current session (no answers inside). */
export function encodeChallenge({ modeId, difficulty, playerIds }) {
  return b64urlEncode({
    v: 1,
    m: modeId,
    d: difficulty || null,
    ids: playerIds.slice(0, 25)
  });
}

/** Parse a challenge code. Returns null when invalid. */
export function decodeChallenge(code) {
  try {
    const data = b64urlDecode(code);
    if (!data || data.v !== 1 || !Array.isArray(data.ids) || !data.ids.length) return null;
    if (typeof data.m !== "string") return null;
    return {
      modeId: data.m,
      difficulty: typeof data.d === "string" ? data.d : null,
      playerIds: data.ids.filter((x) => typeof x === "string").slice(0, 25)
    };
  } catch {
    return null;
  }
}

/** Read ?challenge=... from the current URL. */
export function readChallengeFromUrl(search = window.location.search) {
  const params = new URLSearchParams(search);
  const code = params.get("challenge");
  if (!code) return null;
  return decodeChallenge(code);
}

/** Build the full shareable URL for a challenge. */
export function challengeUrl(code) {
  const base = window.location.href.split("?")[0].split("#")[0];
  return `${base}?challenge=${encodeURIComponent(code)}`;
}
