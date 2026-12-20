/**
 * LocalStorage layer for anonymous players.
 * Everything here is safe, non-sensitive, and works fully offline.
 * Authenticated players additionally sync to Firestore (see firebase.js).
 */

const K = {
  stats: "gtf:stats:v1",
  prefs: "gtf:prefs:v1",
  profile: "gtf:profile:v1",
  dailyPrefix: "gtf:daily:v1:",
  lastResult: "gtf:lastResult:v1",
  demoOverlay: "gtf:demo:players:v1",
  demoSettings: "gtf:demo:settings:v1",
  demoLogs: "gtf:demo:logs:v1",
  demoAnnouncements: "gtf:demo:announcements:v1"
};

function safeGet(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function safeSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const EMPTY_STATS = {
  gamesPlayed: 0,
  questionsAnswered: 0,
  correct: 0,
  bestScore: 0,
  lastScore: 0,
  currentStreak: 0,
  bestStreak: 0,
  totalHints: 0,
  skipped: 0,
  dailyCompleted: 0,
  byMode: {} // { classic: { played, correct, best } }
};

export function getStats() {
  return { ...EMPTY_STATS, ...safeGet(K.stats, {}) };
}

export function saveStats(patch) {
  const next = { ...getStats(), ...patch };
  safeSet(K.stats, next);
  return next;
}

export function recordSession({ mode, score, correct, questions, streak, hints, skipped, difficulty }) {
  const s = getStats();
  s.gamesPlayed += 1;
  s.questionsAnswered += questions || 0;
  s.correct += correct || 0;
  s.lastScore = score;
  if (score > s.bestScore) s.bestScore = score;
  if ((streak || 0) > s.bestStreak) s.bestStreak = streak || 0;
  s.totalHints += hints || 0;
  s.skipped += skipped || 0;
  const m = s.byMode[mode] || { played: 0, correct: 0, best: 0 };
  m.played += 1;
  m.correct += correct || 0;
  if (score > m.best) m.best = score;
  s.byMode[mode] = m;
  return saveStats(s);
}

/** Element-wise max merge — used when syncing local stats into a cloud profile.
 *  Max-merge never inflates totals across devices (safe against score farming). */
export function mergeStatsMax(a, b) {
  const out = { ...EMPTY_STATS, ...(a || {}) };
  const o = { ...(b || {}) };
  for (const key of Object.keys(EMPTY_STATS)) {
    if (key === "byMode") continue;
    if (typeof out[key] === "number" && typeof o[key] === "number") out[key] = Math.max(out[key], o[key]);
  }
  out.byMode = out.byMode || {};
  for (const [mode, m] of Object.entries(o.byMode || {})) {
    const cur = out.byMode[mode] || { played: 0, correct: 0, best: 0 };
    out.byMode[mode] = {
      played: Math.max(cur.played, m.played || 0),
      correct: Math.max(cur.correct, m.correct || 0),
      best: Math.max(cur.best, m.best || 0)
    };
  }
  return out;
}

// ---- Preferences (sound, nav, etc.) -------------------------------------

export function getPrefs() {
  return { sound: false, ...safeGet(K.prefs, {}) };
}

export function setPrefs(patch) {
  const next = { ...getPrefs(), ...patch };
  safeSet(K.prefs, next);
  return next;
}

// ---- Profile -------------------------------------------------------------

export function getLocalProfile() {
  return safeGet(K.profile, null);
}

export function setLocalProfile(profile) {
  if (!profile) { try { localStorage.removeItem(K.profile); } catch {} return null; }
  safeSet(K.profile, profile);
  return profile;
}

// ---- Daily challenge (one attempt per UTC day, refresh-proof) ------------

export function getDailyResult(dateStr) {
  return safeGet(K.dailyPrefix + dateStr, null);
}

export function setDailyResult(dateStr, result) {
  // Never overwrite an existing completion — refreshing cannot reset a day.
  const existing = getDailyResult(dateStr);
  if (existing && existing.completed) return existing;
  safeSet(K.dailyPrefix + dateStr, { ...result, completed: true, savedAt: new Date().toISOString() });
  return getDailyResult(dateStr);
}

export function listDailyResults(limit = 30) {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length && out.length < limit; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(K.dailyPrefix)) {
        const v = safeGet(key, null);
        if (v) out.push({ date: key.slice(K.dailyPrefix.length), ...v });
      }
    }
  } catch {}
  return out.sort((a, b) => (a.date < b.date ? 1 : -1));
}

// ---- Last result (for share cards) --------------------------------------

export function setLastResult(result) { safeSet(K.lastResult, result); }
export function getLastResult() { return safeGet(K.lastResult, null); }

// ---- Demo-mode overlays (used only when Firebase is not configured) ------

export const demoStore = {
  getPlayers: () => safeGet(K.demoOverlay, null),
  setPlayers: (p) => safeSet(K.demoOverlay, p),
  getSettings: () => safeGet(K.demoSettings, null),
  setSettings: (s) => safeSet(K.demoSettings, s),
  getLogs: () => safeGet(K.demoLogs, []),
  setLogs: (l) => safeSet(K.demoLogs, l),
  getAnnouncements: () => safeGet(K.demoAnnouncements, []),
  setAnnouncements: (a) => safeSet(K.demoAnnouncements, a)
};
