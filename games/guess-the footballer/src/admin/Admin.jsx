// Admin dashboard shell: authentication, overview, settings, Firebase setup.
// Player CRUD lives in AdminPlayers.jsx; daily/import/audit in AdminTools.jsx.
import React, { useEffect, useState } from 'react';
import {
  signInWithEmailAndPassword, signOut, onAuthStateChanged, sendPasswordResetEmail,
} from 'firebase/auth';
import { auth, isFirebaseConfigured, getFirebaseConfigSource, saveFirebaseConfig, clearFirebaseConfig } from '../firebase/firebase.js';
import { backend, getAllPlayers, listDailyChallenges, getAuditLog, getSettings, saveSettings, checkAdmin } from '../services/db.js';
import { CREATOR, download } from '../utils.js';
import AdminPlayers from './AdminPlayers.jsx';
import { DailyManager, ImportExport, AuditLog } from './AdminTools.jsx';

const DEMO_KEY = 'gtf_demo_admin';

function useAdminAuth() {
  const [state, setState] = useState({ status: 'checking', user: null, isAdmin: false });
  useEffect(() => {
    if (backend === 'firebase' && auth) {
      const unsub = onAuthStateChanged(auth, async (user) => {
        if (!user) { setState({ status: 'ready', user: null, isAdmin: false }); return; }
        const ok = await checkAdmin(user.uid);
        if (!ok) {
          try { await signOut(auth); } catch { /* ignore */ }
          setState({ status: 'ready', user: null, isAdmin: false, denied: true });
          return;
        }
        setState({ status: 'ready', user, isAdmin: true });
      });
      return unsub;
    }
    const demo = sessionStorage.getItem(DEMO_KEY) === '1';
    setState({ status: 'ready', user: demo ? { email: 'demo@local' } : null, isAdmin: demo });
    return undefined;
  }, []);
  return state;
}

function Login({ onDemo, toast }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const login = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      toast('Signed in.');
    } catch (err) {
      setError(err.message || 'Login failed.');
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async () => {
    if (!email.trim()) { setError('Enter your email first, then tap "Forgot password".'); return; }
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setError('');
      toast('Password reset email sent.');
    } catch (err) {
      setError(err.message || 'Could not send reset email.');
    }
  };

  return (
    <div className="login-wrap">
      <div className="card">
        <h2 style={{ marginTop: 0 }}>🔐 Admin Login</h2>
        {backend === 'firebase' ? (
          <>
            {error && <div className="alert error">{error}</div>}
            <form onSubmit={login}>
              <div className="field">
                <label htmlFor="admin-email">Email</label>
                <input id="admin-email" className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
              </div>
              <div className="field">
                <label htmlFor="admin-password">Password</label>
                <input id="admin-password" className="input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
              </div>
              <button className="btn btn-primary btn-block" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign In'}</button>
            </form>
            <div className="btn-row" style={{ marginTop: 10 }}>
              <button className="btn btn-ghost btn-sm" onClick={resetPassword}>Forgot password?</button>
            </div>
            <p className="muted small" style={{ marginTop: 12 }}>
              Access is verified against the <span className="mono">admins</span> allowlist in Firestore.
              There is no public registration.
            </p>
          </>
        ) : (
          <>
            <div className="alert warn">
              <strong>Local Demo Mode.</strong> Firebase is not connected yet, so admin data is stored
              only in this browser. Connect Firebase in <em>Firebase Setup</em> (left menu) to go live.
            </div>
            <button className="btn btn-primary btn-block" onClick={onDemo}>Enter Demo Admin</button>
            <p className="muted small" style={{ marginTop: 12 }}>
              Demo mode is for testing only. Production admin access requires Firebase Authentication
              plus an <span className="mono">admins/&#123;uid&#125;</span> document.
            </p>
          </>
        )}
        <p className="muted small" style={{ marginTop: 16, textAlign: 'center' }}>Created by {CREATOR}</p>
      </div>
    </div>
  );
}

function Overview({ toast }) {
  const [counts, setCounts] = useState(null);
  const [audit, setAudit] = useState([]);
  useEffect(() => {
    (async () => {
      const [players, daily, log] = await Promise.all([getAllPlayers(), listDailyChallenges(), getAuditLog()]);
      setCounts({
        total: players.length,
        published: players.filter((p) => p.isPublished).length,
        unpublished: players.filter((p) => !p.isPublished).length,
        featured: players.filter((p) => p.isFeatured).length,
        daily: daily.length,
      });
      setAudit(log.slice(0, 5));
    })().catch(() => setCounts({ total: 0, published: 0, unpublished: 0, featured: 0, daily: 0 }));
  }, []);
  if (!counts) return <div className="skeleton" style={{ height: 160 }} />;
  const cards = [
    ['Total Footballers', counts.total],
    ['Published', counts.published],
    ['Unpublished', counts.unpublished],
    ['Featured', counts.featured],
    ['Scheduled Daily', counts.daily],
  ];
  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Dashboard Overview</h2>
      <div className="overview-grid">
        {cards.map(([label, value]) => (
          <div className="stat-card card" key={label}><div className="num">{value}</div><div className="lbl">{label}</div></div>
        ))}
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h3 style={{ marginTop: 0 }}>Recent Activity</h3>
        {audit.length === 0 ? <p className="muted">No activity recorded yet.</p> : (
          <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--muted)', fontSize: 14, lineHeight: 1.8 }}>
            {audit.map((a) => (
              <li key={a.id}><strong style={{ color: 'var(--text)' }}>{a.action}</strong> — {a.details} <span className="small">({new Date(a.at).toLocaleString()})</span></li>
            ))}
          </ul>
        )}
      </div>
      <div className="alert info" style={{ marginTop: 16 }}>
        Analytics collection is intentionally not written from the browser (keeps security rules tight).
        Aggregate stats can be added later via Cloud Functions. See <span className="mono">docs/DATABASE_SCHEMA.md</span>.
      </div>
    </div>
  );
}

function SettingsForm({ toast }) {
  const [s, setS] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { getSettings().then(setS); }, []);
  if (!s) return <div className="skeleton" style={{ height: 300 }} />;

  const set = (key, value) => setS((prev) => ({ ...prev, [key]: value }));
  const setScore = (i, value) => setS((prev) => {
    const scoring = [...prev.scoring];
    scoring[i] = Number(value) || 0;
    return { ...prev, scoring };
  });

  const save = async () => {
    setSaving(true);
    try {
      await saveSettings(s, 'admin');
      toast('Settings saved.');
    } catch (err) {
      toast(err.message || 'Could not save settings.', true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Game Settings</h2>
      <div className="form-section">
        <h3>Scoring (points per clue)</h3>
        <div className="form-grid">
          {s.scoring.map((v, i) => (
            <div className="field" key={i}>
              <label htmlFor={`score-${i}`}>Correct after clue {i + 1}</label>
              <input id={`score-${i}`} className="input" type="number" min="0" max="1000" value={v} onChange={(e) => setScore(i, e.target.value)} />
            </div>
          ))}
        </div>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="max-attempts">Maximum attempts</label>
            <input id="max-attempts" className="input" type="number" min="1" max="10" value={s.maxAttempts} onChange={(e) => set('maxAttempts', Number(e.target.value))} />
          </div>
          <div className="field">
            <label htmlFor="clues-per-round">Clues per round</label>
            <select id="clues-per-round" className="input" value={s.cluesPerRound} onChange={(e) => set('cluesPerRound', Number(e.target.value))}>
              {[3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="default-difficulty">Default practice difficulty</label>
            <select id="default-difficulty" className="input" value={s.defaultDifficulty} onChange={(e) => set('defaultDifficulty', e.target.value)}>
              <option value="random">Random mix</option>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
              <option value="expert">Expert</option>
            </select>
          </div>
        </div>
      </div>
      <div className="form-section">
        <h3>Modes & Maintenance</h3>
        {[
          ['maintenanceMode', 'Maintenance mode (shows a maintenance screen to players)'],
          ['dailyChallengeEnabled', 'Daily Challenge enabled'],
          ['practiceModeEnabled', 'Practice mode enabled'],
          ['friendChallengeEnabled', 'Friend Challenge enabled'],
        ].map(([key, label]) => (
          <label className="check-row" key={key} style={{ marginBottom: 10 }}>
            <input type="checkbox" checked={Boolean(s[key])} onChange={(e) => set(key, e.target.checked)} /> {label}
          </label>
        ))}
        <p className="muted small">Daily challenges use UTC. Timezone: <strong>{s.timezone}</strong> (fixed).</p>
      </div>
      <div className="form-section">
        <h3>Creator Credit (permanent)</h3>
        <div className="field">
          <label htmlFor="creator-credit">Creator credit</label>
          <input id="creator-credit" className="input" value={CREATOR} disabled />
          <p className="muted small">This credit is permanent and cannot be changed here.</p>
        </div>
      </div>
      <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save Settings'}</button>
    </div>
  );
}

/** Accepts both strict JSON and the exact JS snippet from Firebase Console. */
function parseFirebaseConfig(text) {
  let raw = String(text || '').trim();
  raw = raw.replace(/^(const|let|var)\s+firebaseConfig\s*=\s*/, '');
  raw = raw.replace(/;\s*$/, '');
  let obj;
  try {
    obj = JSON.parse(raw);
  } catch {
    const fixed = raw
      .replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":')
      .replace(/,\s*([}\]])/g, '$1');
    obj = JSON.parse(fixed);
  }
  const allowed = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'];
  const cfg = {};
  allowed.forEach((k) => { if (obj[k]) cfg[k] = obj[k]; });
  return cfg;
}

function FirebaseSetup({ toast }) {
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');
  const source = getFirebaseConfigSource();

  const save = () => {
    try {
      const cfg = parseFirebaseConfig(text);
      if (!cfg.apiKey || !cfg.projectId || !cfg.appId) throw new Error('Config must include apiKey, projectId and appId.');
      saveFirebaseConfig(cfg);
      toast('Config saved — reloading…');
      setTimeout(() => window.location.reload(), 600);
    } catch (err) {
      toast('Could not read that config. Paste the exact block from Firebase Console (Project settings → General → Your apps → Config).', true);
    }
  };

  const test = async () => {
    if (backend !== 'firebase') {
      setStatus('ℹ️ Save the config first (button on the left), then test again.');
      return;
    }
    setStatus('Testing…');
    try {
      const { getDoc, doc } = await import('firebase/firestore');
      const { db } = await import('../firebase/firebase.js');
      await getDoc(doc(db, 'settings', 'game'));
      setStatus('✅ Connection OK. The game can read settings from Firestore.');
    } catch (err) {
      setStatus(`❌ ${err.message || 'Connection failed.'}`);
    }
  };

  const disconnect = () => {
    if (!window.confirm('Remove the saved Firebase config from this browser?')) return;
    clearFirebaseConfig();
    window.location.reload();
  };

  const downloadRules = () => {
    download('firestore.rules', RULES_TEXT, 'text/plain');
    toast('firestore.rules downloaded — paste it into Firebase Console.');
  };

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Firebase Setup</h2>
      <div className="alert info">
        Status: <strong>{isFirebaseConfigured ? 'Connected' : 'Not connected (Local Demo Mode)'}</strong> · Config source: {source}
      </div>
      <div className="form-section">
        <h3>Paste your Firebase web config</h3>
        <p className="muted small">
          In Firebase Console: <strong>Project settings (⚙️) → General → Your apps → Web app → Firebase SDK snippet → Config</strong>.
          Copy the <span className="mono">firebaseConfig</span> object and paste it here. JSON and Firebase's JavaScript snippet format are both accepted.
        </p>
        <textarea className="input mono" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={'{\n  "apiKey": "...",\n  "authDomain": "...",\n  "projectId": "...",\n  "storageBucket": "...",\n  "messagingSenderId": "...",\n  "appId": "..."\n}'} />
        <div className="btn-row" style={{ marginTop: 10 }}>
          <button className="btn btn-primary" onClick={save}>Save & Reload</button>
          <button className="btn btn-ghost" onClick={test}>Test Connection</button>
          {isFirebaseConfigured && <button className="btn btn-danger" onClick={disconnect}>Disconnect</button>}
        </div>
        {status && <p className="small" style={{ marginTop: 10 }}>{status}</p>}
      </div>
      <div className="form-section">
        <h3>Security rules</h3>
        <p className="muted small">Paste the provided rules into <strong>Firestore Database → Rules</strong>, then click <strong>Publish</strong>. The same text is in <span className="mono">firestore.rules</span> in the project.</p>
        <button className="btn btn-ghost" onClick={downloadRules}>⬇ Download firestore.rules</button>
      </div>
      <div className="form-section">
        <h3>First admin account (browser only)</h3>
        <ol className="muted small" style={{ lineHeight: 1.8, paddingLeft: 18 }}>
          <li>Firebase Console → <strong>Authentication → Sign-in method</strong> → enable <strong>Email/Password</strong>.</li>
          <li><strong>Authentication → Users → Add user</strong> → create your admin email/password.</li>
          <li>Open the user, copy the <strong>User UID</strong>.</li>
          <li><strong>Firestore Database → Data</strong> → create collection <span className="mono">admins</span> → add document with ID = your UID and any field (e.g. <span className="mono">role: "admin"</span>).</li>
          <li>Sign in at <span className="mono">#/admin</span> with that email/password.</li>
        </ol>
        <p className="muted small">Full step-by-step guide: <span className="mono">docs/FIREBASE_SETUP.md</span> and <span className="mono">docs/ADMIN_SETUP.md</span>.</p>
      </div>
    </div>
  );
}

const TABS = [
  ['overview', '📊 Overview'],
  ['players', '⚽ Players'],
  ['daily', '📅 Daily Challenges'],
  ['import', '⇪ Import / Export'],
  ['settings', '⚙️ Settings'],
  ['audit', '🧾 Audit Log'],
  ['firebase', '🔥 Firebase Setup'],
];

export default function Admin({ navigate, toast }) {
  const { status, user, isAdmin } = useAdminAuth();
  const [tab, setTab] = useState('overview');

  const logout = async () => {
    if (backend === 'firebase' && auth) {
      try { await signOut(auth); } catch { /* ignore */ }
    }
    sessionStorage.removeItem(DEMO_KEY);
    toast('Signed out.');
    navigate('/');
  };

  const enterDemo = () => {
    sessionStorage.setItem(DEMO_KEY, '1');
    window.location.reload();
  };

  if (status === 'checking') {
    return <div className="skeleton" style={{ height: 200 }} />;
  }

  if (!isAdmin) {
    return <Login onDemo={enterDemo} toast={toast} />;
  }

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <div className="card">
          {TABS.map(([id, label]) => (
            <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{label}</button>
          ))}
          <div className="side-creator">
            Signed in as <strong>{user?.email || 'demo'}</strong><br />
            Backend: <span className="badge backend-badge">{backend === 'firebase' ? 'Firebase' : 'Local Demo'}</span><br />
            <span style={{ marginTop: 6, display: 'inline-block' }}>Created by <strong>{CREATOR}</strong></span>
          </div>
          <button onClick={logout}>🚪 Logout</button>
          <button onClick={() => navigate('/')}>🏠 View Game</button>
        </div>
      </aside>
      <div className="admin-main">
        {tab === 'overview' && <Overview toast={toast} />}
        {tab === 'players' && <AdminPlayers toast={toast} />}
        {tab === 'daily' && <DailyManager toast={toast} />}
        {tab === 'import' && <ImportExport toast={toast} />}
        {tab === 'settings' && <SettingsForm toast={toast} />}
        {tab === 'audit' && <AuditLog />}
        {tab === 'firebase' && <FirebaseSetup toast={toast} />}
      </div>
    </div>
  );
}

const RULES_TEXT = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function isSignedIn() { return request.auth != null; }
    function isAdmin() {
      return isSignedIn() && exists(/databases/$(database)/documents/admins/$(request.auth.uid));
    }

    match /players/{playerId} {
      allow read: if resource.data.isPublished == true || isAdmin();
      allow create, update, delete: if isAdmin()
        && request.resource.data.name is string
        && request.resource.data.name.size() > 0
        && request.resource.data.name.size() < 200
        && request.resource.data.clues is list
        && request.resource.data.difficulty in ['easy', 'medium', 'hard', 'expert'];
    }

    match /dailyChallenges/{challengeId} {
      allow read: if resource.data.isPublished == true || isAdmin();
      allow create, update, delete: if isAdmin();
    }

    match /settings/{docId} {
      allow read: if docId == 'game';
      allow write: if isAdmin();
    }

    match /admins/{uid} {
      allow read: if isSignedIn() && request.auth.uid == uid;
      allow write: if false;
    }

    match /auditLog/{entryId} {
      allow read, write: if isAdmin();
    }

    match /analytics/{docId} {
      allow read: if isAdmin();
      allow write: if false;
    }
  }
}
`;
