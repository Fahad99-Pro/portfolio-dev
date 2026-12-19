// Shared helpers: normalization, deterministic picks, stats, sharing, validation.

export const CREATOR = 'Fahmid Islam Fahad';
export const GAME_NAME = 'Guess The Footballer';
export const TAGLINE = 'One player. Five clues. Can you name him?';

/** Lowercase, strip accents/punctuation, collapse spaces. */
export function normalize(str) {
  if (!str) return '';
  return String(str)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** FNV-1a hash -> unsigned 32-bit int. */
export function hashString(str) {
  let h = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic pick: same seed always selects the same item. */
export function pickDeterministic(seedStr, items) {
  if (!items || items.length === 0) return null;
  const sorted = [...items].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return sorted[hashString(seedStr) % sorted.length];
}

export function todayUTC() {
  return new Date().toISOString().slice(0, 10);
}

export function yesterdayUTC(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export function msUntilNextUTCMidnight() {
  const now = new Date();
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return next - now;
}

export function formatCountdown(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = String(Math.floor(s / 3600)).padStart(2, '0');
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const sec = String(s % 60).padStart(2, '0');
  return `${h}:${m}:${sec}`;
}

export function uid() {
  return 'p_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function initials(name) {
  return String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export function download(filename, content, type = 'application/json') {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Minimal CSV parser (handles quoted fields). */
export function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const s = String(text || '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuotes) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0].trim() !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.length > 1 || row[0].trim() !== '') rows.push(row);
  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = (r[i] || '').trim(); });
    return obj;
  });
}

export function toCSV(rows, headers) {
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = [headers.join(',')];
  rows.forEach((r) => lines.push(headers.map((h) => esc(r[h])).join(',')));
  return lines.join('\n');
}

/** All normalized accepted answers for a player. */
export function playerAnswers(p) {
  const set = new Set();
  [p.name, p.shortName, ...(p.aliases || []), ...(p.acceptedAnswers || [])].forEach((a) => {
    const n = normalize(a);
    if (n) set.add(n);
  });
  return [...set];
}

/**
 * Returns 'correct' | 'wrong' | 'ambiguous' | 'empty'.
 * Ambiguous = the guess matches accepted answers of more than one footballer.
 */
export function matchGuess(guess, target, allPlayers) {
  const g = normalize(guess);
  if (!g) return 'empty';
  const pool = allPlayers && allPlayers.length ? allPlayers : [target];
  const matches = pool.filter((p) => playerAnswers(p).includes(g));
  if (matches.length > 1) return 'ambiguous';
  if (playerAnswers(target).includes(g)) return 'correct';
  return 'wrong';
}

/** Validate a player record before saving. Returns { errors, warnings }. */
export function validatePlayer(p) {
  const errors = [];
  const warnings = [];
  if (!p || !String(p.name || '').trim()) errors.push('Full name is required.');
  if (!String(p.nationality || '').trim()) errors.push('Nationality is required.');
  if (!String(p.position || '').trim()) errors.push('Position is required.');
  if (!['easy', 'medium', 'hard', 'expert'].includes(p.difficulty)) errors.push('Difficulty must be easy, medium, hard or expert.');
  const enabledClues = (p.clues || []).filter((c) => c.enabled !== false && String(c.text || '').trim());
  if (enabledClues.length < 5) warnings.push(`Only ${enabledClues.length} usable clue(s) — a round needs 5.`);
  const texts = enabledClues.map((c) => normalize(c.text));
  if (new Set(texts).size !== texts.length) warnings.push('Two clues appear to reveal identical information.');
  if (!playerAnswers(p).length) errors.push('At least one accepted answer is required.');
  if (p.imageUrl && !/^https?:\/\//i.test(p.imageUrl)) warnings.push('Image URL does not look like a valid http(s) URL.');
  return { errors, warnings };
}

/** Compact shareable result text. Never includes the answer for active challenges. */
export function buildShareText({ solved, cluesUsed, score, maxScore, link, isChallenge }) {
  const total = maxScore || 100;
  const squares = solved
    ? '🟩'.repeat(cluesUsed) + '⬜'.repeat(Math.max(0, 5 - cluesUsed))
    : '🟥'.repeat(5);
  const lines = [
    'GUESS THE FOOTBALLER ⚽',
    '',
    squares,
    '',
    solved ? `Solved in ${cluesUsed} clue${cluesUsed === 1 ? '' : 's'}!` : 'I failed to guess the footballer!',
    `Score: ${score}/${total}`,
    '',
    'Can you beat me?',
    link ? `Play here: ${link}` : '',
    '',
    `— ${CREATOR}`,
  ].filter((l, i, arr) => !(l === '' && arr[i + 1] === ''));
  return lines.join('\n').trim();
}

// ---------------------------------------------------------------------------
// Local stats (personal records, streaks, daily history)
// ---------------------------------------------------------------------------
const STATS_KEY = 'gtf_stats_v1';

export function defaultStats() {
  return {
    games: 0,
    correct: 0,
    totalScore: 0,
    bestScore: 0,
    practiceBest: 0,
    streak: 0,
    longestStreak: 0,
    lastDailyDate: null,
    dailyHistory: {},
    totalCluesUsed: 0,
  };
}

export function loadStats() {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) return defaultStats();
    return { ...defaultStats(), ...JSON.parse(raw) };
  } catch {
    return defaultStats();
  }
}

/**
 * Record a finished round. Daily results are recorded once per date.
 * Returns the updated stats object.
 */
export function recordResult({ mode, solved, cluesUsed, score, playerName, date }) {
  const s = loadStats();
  s.games += 1;
  if (solved) {
    s.correct += 1;
    s.totalScore += score;
    s.bestScore = Math.max(s.bestScore, score);
    s.totalCluesUsed += cluesUsed;
  }
  if (mode === 'practice' && solved) s.practiceBest = Math.max(s.practiceBest, score);
  if (mode === 'daily' && date && !s.dailyHistory[date]) {
    s.dailyHistory[date] = { solved, cluesUsed, score, playerName };
    if (solved) {
      if (s.lastDailyDate === yesterdayUTC(date)) s.streak += 1;
      else if (s.lastDailyDate !== date) s.streak = 1;
      s.longestStreak = Math.max(s.longestStreak, s.streak);
      s.lastDailyDate = date;
    } else {
      s.streak = 0;
      s.lastDailyDate = date;
    }
  }
  try { localStorage.setItem(STATS_KEY, JSON.stringify(s)); } catch { /* storage full/blocked */ }
  return s;
}

export function getDailyRecord(date) {
  return loadStats().dailyHistory[date] || null;
}

export function resetStats() {
  try { localStorage.removeItem(STATS_KEY); } catch { /* ignore */ }
}

export function accuracy(stats) {
  return stats.games ? Math.round((stats.correct / stats.games) * 100) : 0;
}

export function avgScore(stats) {
  return stats.games ? Math.round(stats.totalScore / stats.games) : 0;
}

export function avgClues(stats) {
  return stats.correct ? (stats.totalCluesUsed / stats.correct).toFixed(1) : '—';
}
