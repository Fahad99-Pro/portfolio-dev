/**
 * Leaderboard helpers (presentation + orchestration).
 * The actual Firestore queries live in firebase.js.
 * Community scores are ALWAYS rendered with an "unverified" label —
 * the app never claims client-submitted scores are verified.
 */

import {
  queryLeaderboard,
  nextLeaderboardPage,
  submitLeaderboard,
  dailyLeaderboard,
  isFirebase
} from "./firebase.js";

export const PERIODS = [
  { id: "day", label: "Daily" },
  { id: "week", label: "Weekly" },
  { id: "all", label: "All-time" }
];

export const SORTS = [
  { id: "score", label: "Highest score" },
  { id: "correct", label: "Most correct" },
  { id: "streak", label: "Longest streak" }
];

/** Returns {status:'ok'|'unavailable'|'auth'|'error', items, ...} */
export async function fetchLeaderboard({ period, sort, settings, limit = 20, cursor = null }) {
  if (!isFirebase()) return { status: "unavailable", items: [], reason: "demo" };
  if (!settings || (settings.leaderboard && settings.leaderboard.mode) !== "community") {
    return { status: "unavailable", items: [], reason: "disabled" };
  }
  const page = await queryLeaderboard({ period, sort, settings, limit, cursor });
  if (!page) return { status: "unavailable", items: [], reason: "error" };
  if (page.error) return { status: "error", items: [], message: page.error };
  return { status: "ok", ...page };
}

export async function fetchMore({ period, sort, settings, limit = 20, cursor }) {
  return nextLeaderboardPage({ period, sort, settings, limit, cursor });
}

export async function submitResult(entry, settings) {
  return submitLeaderboard(entry, settings);
}

export async function fetchDaily(dateStr) {
  if (!isFirebase()) return null;
  return dailyLeaderboard(dateStr);
}

/** Human-readable share text for a finished session. */
export function shareText({ score, correct, total, modeTitle, difficulty }) {
  const acc = total ? Math.round((correct / total) * 100) : 0;
  let text = `I just scored ${score} points in GUESS THE FOOTBALLER! 🏆\n`;
  text += `${correct}/${total} correct (${acc}%)`;
  if (modeTitle) text += ` · ${modeTitle}`;
  if (difficulty) text += ` · ${difficulty}`;
  text += `\n\nCan you beat me? Play free →`;
  return text;
}

export function whatsappUrl(text, url) {
  return `https://wa.me/?text=${encodeURIComponent(text + "\n" + url)}`;
}

export function facebookUrl(url) {
  return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
}
