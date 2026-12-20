/**
 * Unified data layer. Two modes:
 *
 *  • "firebase" — real Firestore + Auth (only when firebase-config.js is filled in).
 *  • "demo"     — sample player database + LocalStorage overlays.
 *                 The UI always shows a clear DEMO banner in this mode, so the
 *                 app never pretends Firebase is working when it isn't.
 *
 * The Firebase modular SDK is imported DYNAMICALLY, so the game runs fully
 * offline (and offline-first) when Firebase is not configured.
 */

import { firebaseConfig, IS_FIREBASE_CONFIGURED, FIREBASE_SDK } from "./firebase-config.js";
import { mergeSettings, DEFAULT_SETTINGS, DIFFICULTIES, POSITIONS } from "./defaults.js";
import { demoStore, getPrefs } from "./storage.js";
import { normalizeAnswer } from "./game-engine.js";
import { utcDateStr, utcWeekStr } from "./challenge.js";

export const SAMPLE_URL = new URL("../data/players.sample.json", import.meta.url).href;

let mode = "demo"; // 'demo' | 'firebase'
let initError = null;
let app = null, db = null, auth = null;
let SDK = null; // { getFirestore, ... }
let currentUser = null;
const authListeners = new Set();
let samplePlayers = null;
let demoPlayers = null; // localStorage overlay (demo admin)

/* ------------------------------------------------------------------ */
/* Initialisation                                                      */
/* ------------------------------------------------------------------ */

export async function initServices() {
  if (mode === "firebase" && db) return { mode, error: null };

  // Always load the sample database first — it powers demo mode and acts as
  // a graceful fallback so the game never gets stuck on an empty pool.
  try {
    const res = await fetch(SAMPLE_URL, { cache: "force-cache" });
    samplePlayers = await res.json();
  } catch (e) {
    samplePlayers = [];
    initError = "Could not load the sample player database.";
  }

  if (!IS_FIREBASE_CONFIGURED) {
    mode = "demo";
    demoPlayers = demoStore.getPlayers();
    return { mode, error: null };
  }

  try {
    const [fApp, fAuth, fStore] = await Promise.all([
      import(FIREBASE_SDK.app),
      import(FIREBASE_SDK.auth),
      import(FIREBASE_SDK.firestore)
    ]);
    SDK = { ...fApp, ...fAuth, ...fStore };
    app = fApp.initializeApp(firebaseConfig);
    db = fStore.getFirestore(app);
    auth = fAuth.getAuth(app);
    fAuth.onAuthStateChanged(auth, (user) => {
      currentUser = user;
      authListeners.forEach((fn) => { try { fn(user); } catch {} });
    });
    mode = "firebase";
  } catch (e) {
    mode = "demo";
    initError = "Firebase failed to initialise — running in demo mode. " + (e && e.message ? e.message : "");
    console.warn("[GTF] Firebase init failed, falling back to demo mode:", e);
  }
  return { mode, error: initError };
}

export function getDataMode() { return mode; }
export function getInitError() { return initError; }
export function isFirebase() { return mode === "firebase"; }
export function onAuthChange(fn) {
  authListeners.add(fn);
  try { fn(currentUser); } catch {}
  return () => authListeners.delete(fn);
}
export function getCurrentUser() { return currentUser; }

/* ------------------------------------------------------------------ */
/* Auth (demo mode = local profile only)                               */
/* ------------------------------------------------------------------ */

export async function signIn(email, password) {
  if (!isFirebase()) throw new Error("Authentication requires Firebase to be configured.");
  const fAuth = SDK;
  const cred = await fAuth.signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function signUp(email, password, displayName) {
  if (!isFirebase()) throw new Error("Registration requires Firebase to be configured.");
  const fAuth = SDK;
  const cred = await fAuth.createUserWithEmailAndPassword(auth, email.trim(), password);
  if (displayName) {
    try { await fAuth.updateProfile(cred.user, { displayName }); } catch {}
  }
  await ensureUserDoc(cred.user, displayName);
  return cred.user;
}

export async function signOut() {
  if (!isFirebase()) return;
  await SDK.signOut(auth);
}

async function ensureUserDoc(user, displayName) {
  if (!isFirebase()) return;
  const ref = SDK.doc(db, "users", user.uid);
  const snap = await SDK.getDoc(ref);
  if (!snap.exists()) {
    await SDK.setDoc(ref, {
      uid: user.uid,
      displayName: displayName || user.displayName || "Player",
      email: user.email || "",
      createdAt: new Date().toISOString(),
      stats: null,
      leaderboardDisabled: false,
      suspended: false,
      role: "player"
    });
  }
}

/* ------------------------------------------------------------------ */
/* Error helper                                                        */
/* ------------------------------------------------------------------ */

export function friendlyError(e) {
  const code = (e && e.code) || "";
  const map = {
    "permission-denied": "You don't have permission to do that.",
    "unavailable": "Network problem — check your connection and try again.",
    "failed-precondition": "A Firestore index is missing — check the browser console link, or contact the admin.",
    "unauthenticated": "Please sign in first.",
    "invalid-credential": "Incorrect email or password.",
    "email-already-in-use": "That email is already registered.",
    "weak-password": "Password must be at least 6 characters.",
    "invalid-email": "That email address doesn't look right."
  };
  return map[code] || (e && e.message) || "Something went wrong. Please try again.";
}

/* ------------------------------------------------------------------ */
/* Players                                                             */
/* ------------------------------------------------------------------ */

function normalisePlayer(p) {
  const name = String(p.name || "").trim();
  return {
    ...p,
    name,
    normalizedName: normalizeAnswer(name),
    nationality: String(p.nationality || "").trim(),
    position: p.position || "",
    clubs: Array.isArray(p.clubs) ? p.clubs.map(String).filter(Boolean) : [],
    currentClub: p.currentClub || "",
    birthYear: p.birthYear || null,
    shirtNumber: p.shirtNumber ?? null,
    preferredFoot: p.preferredFoot || "",
    playingStyle: p.playingStyle || "",
    careerAchievements: Array.isArray(p.careerAchievements) ? p.careerAchievements.map(String).filter(Boolean) : [],
    aliases: Array.isArray(p.aliases) ? p.aliases.map(String).filter(Boolean) : [],
    imageUrl: p.imageUrl || "",
    difficulty: DIFFICULTIES.includes(p.difficulty) ? p.difficulty : "medium",
    tags: Array.isArray(p.tags) ? p.tags.map(String).filter(Boolean) : [],
    isActive: p.isActive !== false
  };
}

function applyDemoOverlay(base) {
  const overlay = demoPlayers || demoStore.getPlayers();
  demoPlayers = overlay;
  if (!overlay) return base;
  const map = new Map(base.map((p) => [p.id, p]));
  for (const p of overlay.deleted || []) map.delete(p);
  for (const p of overlay.players || []) map.set(p.id, p);
  return [...map.values()];
}

/** Active players for gameplay. */
export async function loadActivePlayers() {
  if (mode === "firebase") {
    const q = SDK.query(
      SDK.collection(db, "players"),
      SDK.where("isActive", "==", true)
    );
    const snap = await SDK.getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }
  return applyDemoOverlay(samplePlayers || []).filter((p) => p.isActive !== false);
}

/** ALL players (admin + alias index build). */
export async function loadAllPlayers() {
  if (mode === "firebase") {
    const snap = await SDK.getDocs(SDK.collection(db, "players"));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }
  return applyDemoOverlay(samplePlayers || []);
}

/** Admin list with search/filter + cursor pagination (max 50/page). */
export async function adminListPlayers({ search = "", filters = {}, cursor = null, limit = 50 } = {}) {
  if (mode === "firebase") {
    const col = SDK.collection(db, "players");
    const clauses = [];
    for (const key of ["difficulty", "nationality", "position"]) {
      if (filters[key]) clauses.push(SDK.where(key, "==", filters[key]));
    }
    if (filters.active === true) clauses.push(SDK.where("isActive", "==", true));
    if (filters.active === false) clauses.push(SDK.where("isActive", "==", false));

    if (search) {
      // Contains-search over a bounded working set: admins need "messi" to find
      // "Lionel Messi", which a prefix query cannot do. One read, then filter.
      clauses.push(SDK.orderBy("normalizedName"), SDK.limit(500));
      const snap = await SDK.getDocs(SDK.query(col, ...clauses));
      const items = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((p) => {
          const hay = [
            p.normalizedName || normalizeAnswer(p.name),
            ...(p.aliases || []).map(normalizeAnswer),
            ...(p.clubs || []).map(normalizeAnswer)
          ];
          return hay.some((h) => h.includes(search));
        });
      return { items: items.slice(0, limit), cursor: null, hasMore: false };
    }

    clauses.push(SDK.orderBy("normalizedName"), SDK.limit(limit));
    if (cursor) clauses.splice(clauses.length - 1, 0, cursor.ref);
    const snap = await SDK.getDocs(SDK.query(col, ...clauses));
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const last = snap.docs[snap.docs.length - 1];
    return { items, cursor: last ? { ref: last } : null, hasMore: snap.docs.length === limit };
  }

  // demo — search matches anywhere in the name or aliases (admin friendliness)
  let items = applyDemoOverlay(samplePlayers || []);
  if (filters.active === true) items = items.filter((p) => p.isActive !== false);
  if (filters.active === false) items = items.filter((p) => p.isActive === false);
  for (const key of ["difficulty", "nationality", "position"]) {
    if (filters[key]) items = items.filter((p) => String(p[key] || "") === filters[key]);
  }
  if (search) {
    items = items.filter((p) => {
      const hay = [
        p.normalizedName || normalizeAnswer(p.name),
        ...(p.aliases || []).map(normalizeAnswer),
        ...(p.clubs || []).map(normalizeAnswer)
      ];
      return hay.some((h) => h.includes(search));
    });
  }
  items = [...items].sort((a, b) => String(a.normalizedName).localeCompare(String(b.normalizedName)));
  const start = cursor && typeof cursor.offset === "number" ? cursor.offset : 0;
  const page = items.slice(start, start + limit);
  return {
    items: page,
    cursor: start + limit < items.length ? { offset: start + limit } : null,
    hasMore: start + limit < items.length
  };
}

async function nextPlayerId() {
  if (mode === "firebase") {
    return SDK.doc(SDK.collection(db, "players")).id; // random unique id
  }
  return "player_" + Math.random().toString(36).slice(2, 10);
}

export async function savePlayer(data, existingId = null) {
  const p = normalisePlayer(data);
  p.updatedAt = new Date().toISOString();

  if (mode === "firebase") {
    if (existingId) {
      await SDK.updateDoc(SDK.doc(db, "players", existingId), p);
      return existingId;
    }
    p.createdAt = new Date().toISOString();
    const ref = await SDK.addDoc(SDK.collection(db, "players"), p);
    return ref.id;
  }

  // demo overlay
  const overlay = demoPlayers || demoStore.getPlayers() || { players: [], deleted: [] };
  if (!overlay.players) overlay.players = [];
  if (!overlay.deleted) overlay.deleted = [];
  if (existingId) {
    const idx = overlay.players.findIndex((x) => x.id === existingId);
    if (idx >= 0) overlay.players[idx] = { ...overlay.players[idx], ...p, id: existingId };
    else {
      const base = (samplePlayers || []).find((x) => x.id === existingId);
      if (base) overlay.players.push({ ...p, id: existingId, createdAt: base.createdAt || new Date().toISOString() });
      else overlay.players.push({ ...p, id: existingId, createdAt: new Date().toISOString() });
    }
  } else {
    p.id = p.id || await nextPlayerId();
    p.createdAt = new Date().toISOString();
    overlay.players.push(p);
  }
  demoPlayers = overlay;
  demoStore.setPlayers(overlay);
  return existingId || p.id;
}

export async function deletePlayer(id) {
  if (mode === "firebase") {
    await SDK.deleteDoc(SDK.doc(db, "players", id));
    return;
  }
  const overlay = demoPlayers || demoStore.getPlayers() || { players: [], deleted: [] };
  if (!overlay.deleted) overlay.deleted = [];
  overlay.players = (overlay.players || []).filter((p) => p.id !== id);
  if (!overlay.deleted.includes(id)) overlay.deleted.push(id);
  demoPlayers = overlay;
  demoStore.setPlayers(overlay);
}

/**
 * Bulk import with strategies: 'new' | 'update' | 'upsert' | 'skip'.
 * Firestore batched writes (max 400 per batch, we use 400-safe chunks of 400 → use 300).
 */
export async function bulkImport(records, strategy, onProgress = () => {}) {
  const results = { added: 0, updated: 0, skipped: 0, failed: 0, errors: [] };
  const existing = await loadAllPlayers();
  const byKey = new Map();
  for (const p of existing) {
    byKey.set(p.id, p);
    if (p.normalizedName) byKey.set("n:" + p.normalizedName, p);
  }

  const ops = [];
  for (const rec of records) {
    try {
      const p = normalisePlayer(rec);
      if (!p.name) throw new Error("missing name");
      const id = rec.id || p.id || null;
      const byId = id ? byKey.get(id) : null;
      const byName = byKey.get("n:" + p.normalizedName);
      const target = byId || byName || null;

      if (target) {
        if (strategy === "new" || strategy === "skip") { results.skipped++; continue; }
        ops.push({ type: "update", id: target.id, data: p });
      } else {
        if (strategy === "update") { results.skipped++; continue; }
        const newId = id || ("player_" + Math.random().toString(36).slice(2, 10));
        p.id = newId;
        ops.push({ type: "create", id: newId, data: p });
      }
    } catch (e) {
      results.failed++;
      results.errors.push(`${rec && rec.name ? rec.name : "unknown"}: ${e.message}`);
    }
  }

  if (mode === "firebase") {
    const CHUNK = 300; // under Firestore's 500 limit, leaves room for security
    for (let i = 0; i < ops.length; i += CHUNK) {
      const chunk = ops.slice(i, i + CHUNK);
      const batch = SDK.writeBatch(db);
      const now = new Date().toISOString();
      for (const op of chunk) {
        const ref = SDK.doc(db, "players", op.id);
        if (op.type === "create") batch.set(ref, { ...op.data, createdAt: now, updatedAt: now });
        else batch.update(ref, { ...op.data, updatedAt: now });
      }
      try {
        await batch.commit();
        const done = Math.min(i + CHUNK, ops.length);
        for (const op of chunk) op.type === "create" ? results.added++ : results.updated++;
        onProgress(done, ops.length);
      } catch (e) {
        results.failed += chunk.length;
        results.errors.push(friendlyError(e));
      }
    }
  } else {
    const overlay = demoPlayers || demoStore.getPlayers() || { players: [], deleted: [] };
    if (!overlay.players) overlay.players = [];
    if (!overlay.deleted) overlay.deleted = [];
    const now = new Date().toISOString();
    ops.forEach((op, i) => {
      try {
        if (op.type === "create") overlay.players.push({ ...op.data, createdAt: now, updatedAt: now });
        else {
          const idx = overlay.players.findIndex((x) => x.id === op.id);
          if (idx >= 0) overlay.players[idx] = { ...overlay.players[idx], ...op.data, updatedAt: now };
          else overlay.players.push({ ...op.data, id: op.id, createdAt: now, updatedAt: now });
        }
        op.type === "create" ? results.added++ : results.updated++;
      } catch (e) {
        results.failed++;
        results.errors.push(e.message);
      }
      if (i % 20 === 0) onProgress(i + 1, ops.length);
    });
    onProgress(ops.length, ops.length);
    demoPlayers = overlay;
    demoStore.setPlayers(overlay);
  }
  return results;
}

/** Distinct filter values for the admin UI. */
export async function playerFacets() {
  const all = await loadAllPlayers();
  const uniq = (arr) => [...new Set(arr.filter(Boolean))].sort();
  return {
    nationalities: uniq(all.map((p) => p.nationality)),
    clubs: uniq(all.flatMap((p) => [...(p.clubs || []), p.currentClub])),
    positions: uniq(all.map((p) => p.position)),
    difficulties: DIFFICULTIES,
    count: all.length
  };
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

export async function getSettings() {
  if (mode === "firebase") {
    try {
      const snap = await SDK.getDoc(SDK.doc(db, "settings", "gameConfig"));
      return mergeSettings(snap.exists() ? snap.data() : null);
    } catch (e) {
      console.warn("[GTF] settings read failed:", e);
      return mergeSettings(null);
    }
  }
  return mergeSettings(demoStore.getSettings());
}

export async function saveSettings(patch) {
  if (mode === "firebase") {
    const ref = SDK.doc(db, "settings", "gameConfig");
    const merged = { ...patch, updatedAt: new Date().toISOString() };
    await SDK.setDoc(ref, merged, { merge: true });
    return mergeSettings({ ...(await getRawSettings()), ...merged });
  }
  const current = demoStore.getSettings() || {};
  const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
  demoStore.setSettings(next);
  return mergeSettings(next);
}

async function getRawSettings() {
  try {
    const snap = await SDK.getDoc(SDK.doc(db, "settings", "gameConfig"));
    return snap.exists() ? snap.data() : {};
  } catch { return {}; }
}

/* ------------------------------------------------------------------ */
/* Daily challenges                                                    */
/* ------------------------------------------------------------------ */

export async function getDailyDoc(dateStr) {
  if (mode === "firebase") {
    try {
      const snap = await SDK.getDoc(SDK.doc(db, "dailyChallenges", dateStr));
      return snap.exists() ? { id: snap.id, ...snap.data() } : null;
    } catch { return null; }
  }
  const all = JSON.parse(localStorage.getItem("gtf:demo:daily:v1") || "{}");
  return all[dateStr] || null;
}

export async function saveDailyDoc(dateStr, data) {
  const payload = { ...data, date: dateStr, updatedAt: new Date().toISOString() };
  if (mode === "firebase") {
    await SDK.setDoc(SDK.doc(db, "dailyChallenges", dateStr), payload);
    return payload;
  }
  const all = JSON.parse(localStorage.getItem("gtf:demo:daily:v1") || "{}");
  all[dateStr] = payload;
  localStorage.setItem("gtf:demo:daily:v1", JSON.stringify(all));
  return payload;
}

export async function listDailyDocs(limit = 30) {
  if (mode === "firebase") {
    try {
      const snap = await SDK.getDocs(
        SDK.query(SDK.collection(db, "dailyChallenges"), SDK.orderBy("date", "desc"), SDK.limit(limit))
      );
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch { return []; }
  }
  const all = JSON.parse(localStorage.getItem("gtf:demo:daily:v1") || "{}");
  return Object.values(all).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, limit);
}

/** Save a daily result for the signed-in player (own subdoc only). */
export async function saveDailyResult(dateStr, result) {
  if (mode !== "firebase" || !currentUser) return false;
  try {
    const ref = SDK.doc(db, "dailyChallenges", dateStr, "results", currentUser.uid);
    await SDK.setDoc(ref, {
      userId: currentUser.uid,
      displayName: currentUser.displayName || "Player",
      score: result.score || 0,
      correct: result.correct || 0,
      total: result.total || 0,
      accuracy: result.accuracy || 0,
      streak: result.bestStreak || 0,
      savedAt: new Date().toISOString()
    });
    return true;
  } catch { return false; }
}

export async function dailyLeaderboard(dateStr, limit = 50) {
  if (mode !== "firebase") return null;
  try {
    const snap = await SDK.getDocs(
      SDK.query(
        SDK.collection(db, "dailyChallenges", dateStr, "results"),
        SDK.orderBy("score", "desc"),
        SDK.limit(limit)
      )
    );
    return snap.docs.map((d) => d.data());
  } catch { return null; }
}

/* ------------------------------------------------------------------ */
/* Sessions (signed-in players only — powers dashboard stats)          */
/* ------------------------------------------------------------------ */

export async function recordSession(session) {
  if (mode !== "firebase" || !currentUser) return false;
  try {
    await SDK.addDoc(SDK.collection(db, "gameSessions"), {
      userId: currentUser.uid,
      mode: session.mode || "classic",
      score: session.score || 0,
      correct: session.correct || 0,
      total: session.total || 0,
      streak: session.bestStreak || 0,
      difficulty: session.difficulty || null,
      at: new Date().toISOString()
    });
    return true;
  } catch { return false; }
}

/* ------------------------------------------------------------------ */
/* Leaderboard                                                         */
/* ------------------------------------------------------------------ */

/**
 * Submit a leaderboard entry. Only meaningful in "community" mode and only
 * for signed-in players. Entries are immutable afterwards (enforced by rules).
 * The UI always labels community scores as unverified.
 */
export async function submitLeaderboard(entry, settings) {
  if (mode !== "firebase") return { ok: false, reason: "unavailable" };
  if (!currentUser) return { ok: false, reason: "auth" };
  if ((settings.leaderboard && settings.leaderboard.mode) !== "community") {
    return { ok: false, reason: "disabled" };
  }
  try {
    await SDK.addDoc(SDK.collection(db, "leaderboardSubmissions"), {
      userId: currentUser.uid,
      displayName: currentUser.displayName || "Player",
      mode: entry.mode || "classic",
      difficulty: entry.difficulty || null,
      score: Math.max(0, Math.round(entry.score || 0)),
      correct: Math.max(0, Math.round(entry.correct || 0)),
      total: Math.max(0, Math.round(entry.total || 0)),
      accuracy: Math.max(0, Math.min(100, Math.round(entry.accuracy || 0))),
      streak: Math.max(0, Math.round(entry.bestStreak || 0)),
      dayKey: utcDateStr(),
      weekKey: utcWeekStr(),
      createdAt: new Date().toISOString()
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: "error", error: friendlyError(e) };
  }
}

/** Query a leaderboard page. Returns null when unavailable. */
export async function queryLeaderboard({ period = "all", sort = "score", limit = 20, cursor = null, settings }) {
  if (mode !== "firebase") return null;
  if (!settings || (settings.leaderboard && settings.leaderboard.mode) !== "community") return null;
  try {
    const col = SDK.collection(db, "leaderboardSubmissions");
    const sortField = sort === "correct" ? "correct" : sort === "streak" ? "streak" : "score";
    const clauses = [];
    if (period === "day") clauses.push(SDK.where("dayKey", "==", utcDateStr()));
    else if (period === "week") clauses.push(SDK.where("weekKey", "==", utcWeekStr()));
    clauses.push(SDK.orderBy(sortField, "desc"), SDK.limit(limit));
    const snap = await SDK.getDocs(SDK.query(col, ...clauses));
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const last = snap.docs[snap.docs.length - 1];
    return { items, cursor: last || null, hasMore: snap.docs.length === limit };
  } catch (e) {
    console.warn("[GTF] leaderboard query failed:", friendlyError(e));
    return { items: [], cursor: null, hasMore: false, error: friendlyError(e) };
  }
}

export async function nextLeaderboardPage({ period, sort, limit = 20, cursor, settings }) {
  if (mode !== "firebase" || !cursor) return null;
  try {
    const col = SDK.collection(db, "leaderboardSubmissions");
    const sortField = sort === "correct" ? "correct" : sort === "streak" ? "streak" : "score";
    const clauses = [];
    if (period === "day") clauses.push(SDK.where("dayKey", "==", utcDateStr()));
    else if (period === "week") clauses.push(SDK.where("weekKey", "==", utcWeekStr()));
    clauses.push(SDK.orderBy(sortField, "desc"), SDK.startAfter(cursor), SDK.limit(limit));
    const snap = await SDK.getDocs(SDK.query(col, ...clauses));
    return {
      items: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
      cursor: snap.docs[snap.docs.length - 1] || null,
      hasMore: snap.docs.length === limit
    };
  } catch { return null; }
}

export async function deleteLeaderboardEntry(id) {
  if (mode !== "firebase") return;
  await SDK.deleteDoc(SDK.doc(db, "leaderboardSubmissions", id));
}

/* ------------------------------------------------------------------ */
/* Announcements                                                       */
/* ------------------------------------------------------------------ */

export async function listAnnouncements(activeOnly = true) {
  if (mode === "firebase") {
    try {
      const col = SDK.collection(db, "announcements");
      const snap = await SDK.getDocs(activeOnly
        ? SDK.query(col, SDK.where("active", "==", true), SDK.orderBy("createdAt", "desc"), SDK.limit(5))
        : SDK.query(col, SDK.orderBy("createdAt", "desc"), SDK.limit(50)));
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch { return []; }
  }
  const all = demoStore.getAnnouncements() || [];
  return activeOnly ? all.filter((a) => a.active).slice(0, 5) : all;
}

export async function saveAnnouncement(data, id = null) {
  const payload = { ...data, updatedAt: new Date().toISOString() };
  if (mode === "firebase") {
    if (id) {
      await SDK.updateDoc(SDK.doc(db, "announcements", id), payload);
      return id;
    }
    payload.createdAt = new Date().toISOString();
    const ref = await SDK.addDoc(SDK.collection(db, "announcements"), payload);
    return ref.id;
  }
  const all = demoStore.getAnnouncements() || [];
  if (id) {
    const i = all.findIndex((a) => a.id === id);
    if (i >= 0) all[i] = { ...all[i], ...payload };
  } else {
    payload.id = "ann_" + Math.random().toString(36).slice(2, 9);
    payload.createdAt = new Date().toISOString();
    all.unshift(payload);
  }
  demoStore.setAnnouncements(all);
  return id || payload.id;
}

export async function deleteAnnouncement(id) {
  if (mode === "firebase") { await SDK.deleteDoc(SDK.doc(db, "announcements", id)); return; }
  demoStore.setAnnouncements((demoStore.getAnnouncements() || []).filter((a) => a.id !== id));
}

/* ------------------------------------------------------------------ */
/* Admin logs                                                          */
/* ------------------------------------------------------------------ */

export async function appendLog(action, targetId = null, meta = null) {
  const entry = {
    action,
    targetId,
    meta,
    at: new Date().toISOString(),
    actorUid: currentUser ? currentUser.uid : "demo"
  };
  if (mode === "firebase" && currentUser) {
    try {
      await SDK.addDoc(SDK.collection(db, "adminLogs"), entry);
    } catch { /* logging must never break the operation */ }
    return;
  }
  const logs = demoStore.getLogs() || [];
  logs.unshift(entry);
  demoStore.setLogs(logs.slice(0, 300));
}

export async function listLogs(limit = 100) {
  if (mode === "firebase") {
    try {
      const snap = await SDK.getDocs(
        SDK.query(SDK.collection(db, "adminLogs"), SDK.orderBy("at", "desc"), SDK.limit(limit))
      );
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch { return []; }
  }
  return demoStore.getLogs() || [];
}

/* ------------------------------------------------------------------ */
/* Users (admin)                                                       */
/* ------------------------------------------------------------------ */

export async function listUsers({ cursor = null, limit = 50 } = {}) {
  if (mode !== "firebase") return { items: [], cursor: null, hasMore: false };
  try {
    const col = SDK.collection(db, "users");
    const clauses = [SDK.orderBy("createdAt", "desc"), SDK.limit(limit)];
    if (cursor) clauses.push(SDK.startAfter(cursor));
    const snap = await SDK.getDocs(SDK.query(col, ...clauses));
    return {
      items: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
      cursor: snap.docs[snap.docs.length - 1] || null,
      hasMore: snap.docs.length === limit
    };
  } catch (e) {
    return { items: [], cursor: null, hasMore: false, error: friendlyError(e) };
  }
}

export async function updateUserModeration(uid, patch) {
  if (mode !== "firebase") throw new Error("Requires Firebase.");
  await SDK.updateDoc(SDK.doc(db, "users", uid), { ...patch, updatedAt: new Date().toISOString() });
}

/* ------------------------------------------------------------------ */
/* Admin allowlist                                                     */
/* ------------------------------------------------------------------ */

/** Reads admins/config → { uids: [...] }. Returns null if missing. */
export async function fetchAdminUids() {
  if (mode !== "firebase" || !currentUser) return null;
  try {
    const snap = await SDK.getDoc(SDK.doc(db, "admins", "config"));
    if (!snap.exists()) return null;
    const data = snap.data();
    return Array.isArray(data.uids) ? data.uids : [];
  } catch {
    return null; // permission denied or missing — treated as "not admin"
  }
}

export async function isCurrentUserAdmin() {
  const uids = await fetchAdminUids();
  return !!(uids && currentUser && uids.includes(currentUser.uid));
}

/* ------------------------------------------------------------------ */
/* Dashboard aggregates                                                */
/* ------------------------------------------------------------------ */

export async function getDashboardStats() {
  if (mode !== "firebase") {
    const all = applyDemoOverlay(samplePlayers || []);
    const logs = demoStore.getLogs() || [];
    return {
      demo: true,
      playersTotal: all.length,
      playersActive: all.filter((p) => p.isActive !== false).length,
      playersInactive: all.filter((p) => p.isActive === false).length,
      byDifficulty: DIFFICULTIES.reduce((acc, d) => {
        acc[d] = all.filter((p) => (p.difficulty || "medium") === d).length;
        return acc;
      }, {}),
      sessionsTotal: null,
      usersTotal: null,
      submissionsTotal: null,
      dailyToday: null,
      logsCount: logs.length
    };
  }

  const g = SDK.getCountFromServer;
  const count = async (fn) => { try { return (await fn()).data().count; } catch { return null; } };

  const [playersTotal, playersActive, sessionsTotal, usersTotal, submissionsTotal, dailyToday] =
    await Promise.all([
      count(() => g(SDK.collection(db, "players"))),
      count(() => g(SDK.query(SDK.collection(db, "players"), SDK.where("isActive", "==", true)))),
      count(() => g(SDK.collection(db, "gameSessions"))),
      count(() => g(SDK.collection(db, "users"))),
      count(() => g(SDK.collection(db, "leaderboardSubmissions"))),
      count(() => g(SDK.collection(db, "dailyChallenges", utcDateStr(), "results")))
    ]);

  const all = await loadAllPlayers();
  return {
    demo: false,
    playersTotal,
    playersActive,
    playersInactive: playersTotal !== null && playersActive !== null ? playersTotal - playersActive : null,
    byDifficulty: DIFFICULTIES.reduce((acc, d) => {
      acc[d] = all.filter((p) => (p.difficulty || "medium") === d).length;
      return acc;
    }, {}),
    sessionsTotal,
    usersTotal,
    submissionsTotal,
    dailyToday
  };
}

export { DEFAULT_SETTINGS, POSITIONS, DIFFICULTIES };
