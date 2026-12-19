// Data access layer.
//
// Two backends:
//   - Firebase Firestore (when a Firebase config is provided)
//   - Local demo storage (localStorage) — clearly labelled in the UI,
//     used so the game is playable before Firebase is connected.
//
// Public game code only ever reads published data. Admin writes require
// Firebase Auth + an `admins/{uid}` allowlist document (see firestore.rules).
import {
  collection, getDocs, getDoc, doc, setDoc, deleteDoc, query, where, limit,
} from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../firebase/firebase.js';
import { seedPlayers } from '../data/seed.js';
import { normalize, validatePlayer, uid } from '../utils.js';

export const backend = isFirebaseConfigured ? 'firebase' : 'local';

export const DEFAULT_SETTINGS = {
  gameName: 'Guess The Footballer',
  creatorCredit: 'Fahmid Islam Fahad', // permanent — never editable in the UI
  scoring: [100, 80, 60, 40, 20],
  maxAttempts: 5,
  cluesPerRound: 5,
  timezone: 'UTC',
  maintenanceMode: false,
  dailyChallengeEnabled: true,
  practiceModeEnabled: true,
  friendChallengeEnabled: true,
  defaultDifficulty: 'random',
};

const LS_PLAYERS = 'gtf_local_players_v1';
const LS_DAILY = 'gtf_local_daily_v1';
const LS_SETTINGS = 'gtf_local_settings_v1';
const LS_AUDIT = 'gtf_local_audit_v1';

function readLS(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeLS(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
}

function seedLocalIfEmpty() {
  const existing = readLS(LS_PLAYERS, null);
  if (!existing || !existing.length) {
    writeLS(LS_PLAYERS, seedPlayers);
    return seedPlayers;
  }
  return existing;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
export async function getSettings() {
  if (backend === 'firebase') {
    try {
      const snap = await getDoc(doc(db, 'settings', 'game'));
      if (snap.exists()) return { ...DEFAULT_SETTINGS, ...snap.data() };
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('Could not load settings from Firestore, using defaults.', err);
    }
    return { ...DEFAULT_SETTINGS };
  }
  return { ...DEFAULT_SETTINGS, ...readLS(LS_SETTINGS, {}) };
}

export async function saveSettings(settings, adminUid) {
  const clean = { ...settings, creatorCredit: 'Fahmid Islam Fahad' };
  if (backend === 'firebase') {
    await setDoc(doc(db, 'settings', 'game'), { ...clean, updatedAt: new Date().toISOString() }, { merge: true });
  } else {
    writeLS(LS_SETTINGS, clean);
  }
  await addAudit({ action: 'settings.updated', details: 'Game settings updated', adminUid });
}

// ---------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------
export async function getPublishedPlayers() {
  if (backend === 'firebase') {
    const q = query(collection(db, 'players'), where('isPublished', '==', true), limit(500));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }
  return seedLocalIfEmpty().filter((p) => p.isPublished);
}

export async function getAllPlayers() {
  if (backend === 'firebase') {
    const snap = await getDocs(query(collection(db, 'players'), limit(500)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }
  return seedLocalIfEmpty();
}

export async function getPlayer(id) {
  if (backend === 'firebase') {
    const snap = await getDoc(doc(db, 'players', id));
    return snap.exists() ? { id: snap.id, ...snap.data() } : null;
  }
  return seedLocalIfEmpty().find((p) => p.id === id) || null;
}

export async function savePlayer(player, adminUid) {
  const { errors } = validatePlayer(player);
  if (errors.length) throw new Error(errors.join(' '));
  const now = new Date().toISOString();
  const record = {
    ...player,
    createdAt: player.createdAt || now,
    updatedAt: now,
  };
  const { id, ...data } = record;
  if (backend === 'firebase') {
    await setDoc(doc(db, 'players', id), data, { merge: true });
  } else {
    const all = seedLocalIfEmpty();
    const idx = all.findIndex((p) => p.id === id);
    if (idx >= 0) all[idx] = record; else all.push(record);
    writeLS(LS_PLAYERS, all);
  }
  await addAudit({
    action: player.createdAt && player.createdAt !== now ? 'player.updated' : 'player.created',
    details: `Player "${record.name}" saved`,
    adminUid,
  });
  return record;
}

export async function deletePlayer(id, adminUid) {
  if (backend === 'firebase') {
    await deleteDoc(doc(db, 'players', id));
  } else {
    writeLS(LS_PLAYERS, seedLocalIfEmpty().filter((p) => p.id !== id));
  }
  await addAudit({ action: 'player.deleted', details: `Player "${id}" deleted`, adminUid });
}

/**
 * Bulk import. Never overwrites existing players (matched by id or name).
 * Returns { imported, skipped: [{name, reason}], errors: [{name, reason}] }.
 */
export async function importPlayers(list, adminUid) {
  const existing = await getAllPlayers();
  const existingIds = new Set(existing.map((p) => p.id));
  const existingNames = new Set(existing.map((p) => normalize(p.name)));
  const result = { imported: 0, skipped: [], errors: [] };
  for (const raw of list) {
    const player = { ...raw };
    if (!player.id) player.id = uid();
    const { errors } = validatePlayer(player);
    if (errors.length) {
      result.errors.push({ name: player.name || '(unnamed)', reason: errors.join(' ') });
      continue;
    }
    if (existingIds.has(player.id) || existingNames.has(normalize(player.name))) {
      result.skipped.push({ name: player.name, reason: 'Already exists — not overwritten' });
      continue;
    }
    try {
      await savePlayer(player, adminUid);
      existingIds.add(player.id);
      existingNames.add(normalize(player.name));
      result.imported += 1;
    } catch (err) {
      result.errors.push({ name: player.name, reason: err.message });
    }
  }
  await addAudit({
    action: 'players.imported',
    details: `Imported ${result.imported} player(s), skipped ${result.skipped.length}, errors ${result.errors.length}`,
    adminUid,
  });
  return result;
}

// ---------------------------------------------------------------------------
// Daily challenges (document id = YYYY-MM-DD)
// ---------------------------------------------------------------------------
export async function getDailyChallenge(date) {
  if (backend === 'firebase') {
    const snap = await getDoc(doc(db, 'dailyChallenges', date));
    if (!snap.exists()) return null;
    const data = snap.data();
    return data.isPublished ? { id: snap.id, ...data } : null;
  }
  const map = readLS(LS_DAILY, {});
  const entry = map[date];
  return entry && entry.isPublished ? { id: date, ...entry } : null;
}

export async function listDailyChallenges() {
  if (backend === 'firebase') {
    const snap = await getDocs(query(collection(db, 'dailyChallenges'), limit(500)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }
  const map = readLS(LS_DAILY, {});
  return Object.entries(map).map(([date, v]) => ({ id: date, ...v })).sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

export async function saveDailyChallenge(challenge, adminUid) {
  const now = new Date().toISOString();
  const record = { ...challenge, updatedAt: now, createdAt: challenge.createdAt || now };
  if (backend === 'firebase') {
    await setDoc(doc(db, 'dailyChallenges', challenge.date), record, { merge: true });
  } else {
    const map = readLS(LS_DAILY, {});
    map[challenge.date] = record;
    writeLS(LS_DAILY, map);
  }
  await addAudit({ action: 'daily.scheduled', details: `Daily challenge ${challenge.date} -> ${challenge.playerId}`, adminUid });
  return record;
}

export async function deleteDailyChallenge(date, adminUid) {
  if (backend === 'firebase') {
    await deleteDoc(doc(db, 'dailyChallenges', date));
  } else {
    const map = readLS(LS_DAILY, {});
    delete map[date];
    writeLS(LS_DAILY, map);
  }
  await addAudit({ action: 'daily.deleted', details: `Daily challenge ${date} removed`, adminUid });
}

// ---------------------------------------------------------------------------
// Admin authorization + audit log
// ---------------------------------------------------------------------------
/** Firebase mode: true only if an `admins/{uid}` document exists. */
export async function checkAdmin(uidValue) {
  if (backend !== 'firebase') return true; // demo mode: gated by the demo login screen
  try {
    const snap = await getDoc(doc(db, 'admins', uidValue));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function addAudit({ action, details, adminUid }) {
  const entry = { id: uid(), action, details, adminUid: adminUid || 'local-demo', at: new Date().toISOString() };
  if (backend === 'firebase') {
    try {
      await setDoc(doc(db, 'auditLog', entry.id), entry);
    } catch { /* audit is best-effort */ }
  } else {
    const log = readLS(LS_AUDIT, []);
    log.unshift(entry);
    writeLS(LS_AUDIT, log.slice(0, 200));
  }
}

export async function getAuditLog() {
  if (backend === 'firebase') {
    try {
      const snap = await getDocs(query(collection(db, 'auditLog'), limit(100)));
      return snap.docs.map((d) => d.data()).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    } catch {
      return [];
    }
  }
  return readLS(LS_AUDIT, []);
}

/** Demo mode only: wipe local data and reseed. */
export function resetLocalData() {
  [LS_PLAYERS, LS_DAILY, LS_SETTINGS, LS_AUDIT].forEach((k) => localStorage.removeItem(k));
  seedLocalIfEmpty();
}
