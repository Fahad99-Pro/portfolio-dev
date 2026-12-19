// Firebase initialization (modular SDK).
//
// Config resolution order:
//   1. Config pasted in Admin Dashboard > Firebase Setup (stored in this browser)
//   2. VITE_FIREBASE_* environment variables (set at build/deploy time)
//   3. Neither -> the app runs in clearly-labelled Local Demo mode.
import { initializeApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const LS_KEY = 'gtf_firebase_config';

function envConfig() {
  const e = import.meta.env || {};
  if (e.VITE_FIREBASE_API_KEY && e.VITE_FIREBASE_PROJECT_ID) {
    return {
      apiKey: e.VITE_FIREBASE_API_KEY,
      authDomain: e.VITE_FIREBASE_AUTH_DOMAIN || '',
      projectId: e.VITE_FIREBASE_PROJECT_ID,
      storageBucket: e.VITE_FIREBASE_STORAGE_BUCKET || '',
      messagingSenderId: e.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
      appId: e.VITE_FIREBASE_APP_ID || '',
    };
  }
  return null;
}

function storedConfig() {
  try {
    const c = JSON.parse(localStorage.getItem(LS_KEY));
    return c && c.apiKey && c.projectId ? c : null;
  } catch {
    return null;
  }
}

export function getFirebaseConfig() {
  return storedConfig() || envConfig();
}

export function getFirebaseConfigSource() {
  if (storedConfig()) return 'saved in this browser';
  if (envConfig()) return 'environment variables';
  return 'not configured';
}

export function saveFirebaseConfig(cfg) {
  localStorage.setItem(LS_KEY, JSON.stringify(cfg));
}

export function clearFirebaseConfig() {
  localStorage.removeItem(LS_KEY);
}

const config = getFirebaseConfig();

let app = null;
let auth = null;
let db = null;

if (config) {
  try {
    app = getApps().length ? getApps()[0] : initializeApp(config);
    auth = getAuth(app);
    db = getFirestore(app);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('Firebase initialization failed:', err);
  }
}

export { app, auth, db };
export const isFirebaseConfigured = Boolean(app && auth && db);
