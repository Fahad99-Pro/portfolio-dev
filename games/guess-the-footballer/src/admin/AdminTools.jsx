// Daily challenge manager, bulk import/export, audit log.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  getAllPlayers, listDailyChallenges, saveDailyChallenge, deleteDailyChallenge,
  importPlayers, getAuditLog, resetLocalData, backend,
} from '../services/db.js';
import { todayUTC, download, parseCSV, toCSV, validatePlayer, normalize } from '../utils.js';

export function DailyManager({ toast }) {
  const [players, setPlayers] = useState([]);
  const [scheduled, setScheduled] = useState([]);
  const [date, setDate] = useState(todayUTC());
  const [playerId, setPlayerId] = useState('');
  const [isPublished, setIsPublished] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const [p, d] = await Promise.all([getAllPlayers(), listDailyChallenges()]);
    setPlayers(p);
    setScheduled(d);
  };
  useEffect(() => { load().catch(() => {}); }, []);

  const selected = players.find((p) => p.id === playerId);
  const existing = scheduled.find((d) => d.date === date);

  const save = async () => {
    if (!date || !playerId) { toast('Pick a date and a footballer.', true); return; }
    if (existing && !window.confirm(`A challenge already exists for ${date}. Overwrite it?`)) return;
    if (selected && !selected.isPublished) {
      if (!window.confirm(`"${selected.name}" is currently unpublished. Schedule anyway?`)) return;
    }
    setSaving(true);
    try {
      await saveDailyChallenge({
        date, playerId, title: `Daily Challenge ${date}`,
        difficulty: selected?.difficulty || 'medium', isPublished,
        createdAt: existing?.createdAt || null,
      }, 'admin');
      toast(`Daily challenge scheduled for ${date}.`);
      load();
    } catch (err) {
      toast(err.message || 'Could not save challenge.', true);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (d) => {
    if (!window.confirm(`Remove the challenge scheduled for ${d.date}?`)) return;
    try {
      await deleteDailyChallenge(d.date, 'admin');
      toast('Challenge removed.');
      load();
    } catch (err) {
      toast(err.message || 'Could not remove.', true);
    }
  };

  const togglePublish = async (d) => {
    try {
      await saveDailyChallenge({ ...d, isPublished: !d.isPublished }, 'admin');
      load();
    } catch (err) {
      toast(err.message || 'Could not update.', true);
    }
  };

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Daily Challenge Manager</h2>
      <div className="form-section">
        <h3>Schedule a challenge</h3>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="dc-date">Date (UTC)</label>
            <input id="dc-date" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="dc-player">Footballer</label>
            <select id="dc-player" className="input" value={playerId} onChange={(e) => setPlayerId(e.target.value)}>
              <option value="">Select a footballer…</option>
              {players.map((p) => <option key={p.id} value={p.id}>{p.flag} {p.name}{p.isPublished ? '' : ' (unpublished)'}</option>)}
            </select>
          </div>
        </div>
        <label className="check-row" style={{ marginBottom: 12 }}>
          <input type="checkbox" checked={isPublished} onChange={(e) => setIsPublished(e.target.checked)} /> Published
        </label>
        {existing && <div className="alert warn">A challenge is already scheduled for {date}.</div>}
        {selected && (
          <div className="card" style={{ maxWidth: 520, marginBottom: 12 }}>
            <strong>Preview — {selected.name}</strong>
            {selected.clues?.map((c, i) => (
              <div className="clue-card" key={c.clueId || i}>
                <div className="clue-cat">Clue {i + 1} · {c.category}</div>
                <div className="clue-text">{c.text}</div>
              </div>
            ))}
          </div>
        )}
        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Schedule Challenge'}</button>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Scheduled Challenges ({scheduled.length})</h3>
        {scheduled.length === 0 ? <p className="muted">None scheduled yet. If no challenge exists for a date, the game auto-assigns one deterministically.</p> : (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Date</th><th>Footballer</th><th>Difficulty</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {scheduled.map((d) => {
                  const p = players.find((x) => x.id === d.playerId);
                  return (
                    <tr key={d.id}>
                      <td className="mono">{d.date}</td>
                      <td>{p ? `${p.flag} ${p.name}` : <span className="muted">{d.playerId} (missing)</span>}</td>
                      <td><span className={`badge ${d.difficulty}`}>{d.difficulty}</span></td>
                      <td><span className={`badge ${d.isPublished ? 'published' : 'draft'}`}>{d.isPublished ? 'Published' : 'Draft'}</span></td>
                      <td>
                        <div className="row-actions">
                          <button className="btn btn-ghost btn-sm" onClick={() => { setDate(d.date); setPlayerId(d.playerId); setIsPublished(d.isPublished); }}>Edit</button>
                          <button className="btn btn-ghost btn-sm" onClick={() => togglePublish(d)}>{d.isPublished ? 'Unpublish' : 'Publish'}</button>
                          <button className="btn btn-danger btn-sm" onClick={() => remove(d)}>Remove</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

const CSV_HEADERS = ['id', 'name', 'shortName', 'nationality', 'nationalityCode', 'flag', 'position', 'currentClub', 'difficulty', 'aliases', 'acceptedAnswers', 'clue1', 'clue2', 'clue3', 'clue4', 'clue5'];

function csvRowToPlayer(row) {
  const clues = [1, 2, 3, 4, 5].map((n) => ({
    clueId: 'c' + n,
    category: ['Nationality', 'Position', 'Club', 'Achievement', 'Career Fact'][n - 1],
    text: row['clue' + n] || '',
    order: n,
    enabled: true,
  }));
  return {
    id: row.id || undefined,
    name: row.name || '',
    shortName: row.shortName || row.name || '',
    aliases: (row.aliases || '').split(';').map((s) => s.trim()).filter(Boolean),
    acceptedAnswers: (row.acceptedAnswers || '').split(';').map((s) => s.trim()).filter(Boolean),
    nationality: row.nationality || '',
    nationalityCode: row.nationalityCode || '',
    flag: row.flag || '',
    dateOfBirth: row.dateOfBirth || '',
    position: row.position || '',
    secondaryPositions: [],
    currentClub: row.currentClub || null,
    formerClubs: [],
    achievements: [],
    biography: '',
    imageUrl: null, imageCredit: null, imageSource: null,
    difficulty: (row.difficulty || 'medium').toLowerCase(),
    tags: [],
    clues,
    isPublished: true, isFeatured: false, isRetired: false,
    createdAt: null, updatedAt: null,
  };
}

export function ImportExport({ toast }) {
  const [preview, setPreview] = useState(null); // { rows: [{player, errors, warnings}], fileName }
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  const handleFile = async (file) => {
    if (!file) return;
    setResult(null);
    try {
      const text = await file.text();
      let list;
      if (file.name.toLowerCase().endsWith('.csv')) {
        list = parseCSV(text).map(csvRowToPlayer);
      } else {
        const parsed = JSON.parse(text);
        list = Array.isArray(parsed) ? parsed : [parsed];
      }
      if (!list.length) { toast('No records found in that file.', true); return; }
      const rows = list.map((player) => {
        const { errors, warnings } = validatePlayer(player);
        return { player, errors, warnings };
      });
      setPreview({ rows, fileName: file.name });
    } catch (err) {
      toast(`Could not parse file: ${err.message}`, true);
    }
  };

  const doImport = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const res = await importPlayers(preview.rows.map((r) => r.player), 'admin');
      setResult(res);
      setPreview(null);
      toast(`Import finished: ${res.imported} imported.`);
    } catch (err) {
      toast(err.message || 'Import failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const exportJSON = async () => {
    const players = await getAllPlayers();
    download('footballers-export.json', JSON.stringify(players, null, 2));
    toast('JSON export downloaded.');
  };

  const exportCSV = async () => {
    const players = await getAllPlayers();
    const rows = players.map((p) => ({
      id: p.id, name: p.name, shortName: p.shortName || '', nationality: p.nationality || '',
      nationalityCode: p.nationalityCode || '', flag: p.flag || '', position: p.position || '',
      currentClub: p.currentClub || '', difficulty: p.difficulty || '',
      aliases: (p.aliases || []).join(';'), acceptedAnswers: (p.acceptedAnswers || []).join(';'),
      clue1: p.clues?.[0]?.text || '', clue2: p.clues?.[1]?.text || '', clue3: p.clues?.[2]?.text || '',
      clue4: p.clues?.[3]?.text || '', clue5: p.clues?.[4]?.text || '',
    }));
    download('footballers-export.csv', toCSV(rows, CSV_HEADERS), 'text/csv');
    toast('CSV export downloaded.');
  };

  const sampleJSON = () => {
    download('sample-player.json', JSON.stringify([{
      id: 'sample-player', name: 'Sample Player', shortName: 'Sample',
      aliases: ['Sample'], acceptedAnswers: ['sample player', 'sample'],
      nationality: 'Exampleland', nationalityCode: 'EXA', flag: '🏳️', dateOfBirth: '2000-01-01',
      position: 'Forward', secondaryPositions: [], currentClub: 'Example FC', formerClubs: [],
      achievements: ['Example Cup 2024'], biography: 'A sample record showing the expected format.',
      imageUrl: null, imageCredit: null, imageSource: null,
      difficulty: 'easy', tags: ['sample'],
      clues: [
        { clueId: 'c1', category: 'Nationality', text: 'He represents Exampleland internationally.', order: 1, enabled: true },
        { clueId: 'c2', category: 'Position', text: 'His primary position is Forward.', order: 2, enabled: true },
        { clueId: 'c3', category: 'Club', text: 'He plays for Example FC.', order: 3, enabled: true },
        { clueId: 'c4', category: 'Achievement', text: 'He won the Example Cup in 2024.', order: 4, enabled: true },
        { clueId: 'c5', category: 'Career Fact', text: 'He is a sample record.', order: 5, enabled: true },
      ],
      isPublished: false, isFeatured: false, isRetired: false, createdAt: null, updatedAt: null,
    }], null, 2));
  };

  const sampleCSV = () => {
    download('sample-players.csv', toCSV([{
      id: 'sample-player', name: 'Sample Player', shortName: 'Sample', nationality: 'Exampleland',
      nationalityCode: 'EXA', flag: '🏳️', position: 'Forward', currentClub: 'Example FC', difficulty: 'easy',
      aliases: 'Sample', acceptedAnswers: 'sample player;sample',
      clue1: 'He represents Exampleland internationally.', clue2: 'His primary position is Forward.',
      clue3: 'He plays for Example FC.', clue4: 'He won the Example Cup in 2024.', clue5: 'He is a sample record.',
    }], CSV_HEADERS), 'text/csv');
  };

  const okCount = preview ? preview.rows.filter((r) => r.errors.length === 0).length : 0;

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Bulk Import / Export</h2>

      <div className="form-section">
        <h3>Import players (JSON or CSV)</h3>
        <p className="muted small">Existing players are <strong>never overwritten</strong> (matched by ID or name). Every record is validated before import.</p>
        <input ref={fileRef} type="file" accept=".json,.csv,application/json,text/csv" onChange={(e) => handleFile(e.target.files?.[0])} aria-label="Choose import file" />
        <div className="btn-row" style={{ marginTop: 12 }}>
          <button className="btn btn-ghost btn-sm" onClick={sampleJSON}>⬇ Sample JSON</button>
          <button className="btn btn-ghost btn-sm" onClick={sampleCSV}>⬇ Sample CSV</button>
        </div>
      </div>

      {preview && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Preview — {preview.fileName} ({preview.rows.length} records, {okCount} valid)</h3>
          <div className="table-wrap" style={{ maxHeight: 320, overflow: 'auto' }}>
            <table className="data">
              <thead><tr><th>Name</th><th>Status</th><th>Issues</th></tr></thead>
              <tbody>
                {preview.rows.slice(0, 100).map((r, i) => (
                  <tr key={i}>
                    <td>{r.player.name || '(unnamed)'}</td>
                    <td>{r.errors.length ? <span className="badge expert">Error</span> : <span className="badge published">OK</span>}</td>
                    <td className="small">{[...r.errors, ...r.warnings].join(' · ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="btn-row" style={{ marginTop: 12 }}>
            <button className="btn btn-primary" onClick={doImport} disabled={busy || okCount === 0}>{busy ? 'Importing…' : `Import ${okCount} valid record(s)`}</button>
            <button className="btn btn-ghost" onClick={() => setPreview(null)}>Cancel</button>
          </div>
        </div>
      )}

      {result && (
        <div className="alert success">
          ✅ Imported {result.imported} · Skipped {result.skipped.length} (already exist) · Errors {result.errors.length}
          {result.errors.slice(0, 5).map((e) => <div key={e.name} className="small">• {e.name}: {e.reason}</div>)}
        </div>
      )}

      <div className="form-section">
        <h3>Export</h3>
        <div className="btn-row">
          <button className="btn btn-ghost" onClick={exportJSON}>⬇ Export JSON</button>
          <button className="btn btn-ghost" onClick={exportCSV}>⬇ Export CSV</button>
        </div>
      </div>

      {backend === 'local' && (
        <div className="form-section">
          <h3>Demo data</h3>
          <p className="muted small">Reset local demo data back to the original 66-player seed set.</p>
          <button className="btn btn-danger" onClick={() => {
            if (!window.confirm('Reset all local demo data?')) return;
            resetLocalData();
            toast('Demo data reset.');
          }}>Reset Demo Data</button>
        </div>
      )}
    </div>
  );
}

export function AuditLog() {
  const [log, setLog] = useState([]);
  useEffect(() => { getAuditLog().then(setLog).catch(() => {}); }, []);
  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Audit Log</h2>
      {log.length === 0 ? <p className="muted">No entries yet. Admin actions (create, edit, delete, publish, schedule, settings) are recorded here.</p> : (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Time</th><th>Action</th><th>Details</th><th>Admin</th></tr></thead>
            <tbody>
              {log.map((a) => (
                <tr key={a.id}>
                  <td className="small">{new Date(a.at).toLocaleString()}</td>
                  <td><span className="badge">{a.action}</span></td>
                  <td className="small">{a.details}</td>
                  <td className="small mono">{a.adminUid}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small" style={{ marginTop: 10 }}>Entries are stored in the <span className="mono">auditLog</span> collection (admin-only).</p>
    </div>
  );
}

// Re-exported for potential reuse
export { normalize };
