// Player management: search/filter/pagination, CRUD form, clue editor, preview.
import React, { useEffect, useMemo, useState } from 'react';
import { getAllPlayers, savePlayer, deletePlayer } from '../services/db.js';
import { validatePlayer, uid, initials, normalize } from '../utils.js';

const CLUE_CATEGORIES = ['Nationality', 'Position', 'Club', 'Achievement', 'Career Fact', 'Custom'];
const DIFFICULTIES = ['easy', 'medium', 'hard', 'expert'];
const PAGE_SIZE = 10;

function emptyPlayer() {
  return {
    id: uid(),
    name: '', shortName: '', aliases: [], acceptedAnswers: [],
    nationality: '', nationalityCode: '', flag: '', dateOfBirth: '',
    position: '', secondaryPositions: [],
    currentClub: '', formerClubs: [], achievements: [], biography: '',
    imageUrl: '', imageCredit: '', imageSource: '',
    difficulty: 'medium', tags: [],
    clues: [1, 2, 3, 4, 5].map((n) => ({
      clueId: 'c' + n, category: CLUE_CATEGORIES[n - 1], text: '', order: n, enabled: true,
    })),
    isPublished: false, isFeatured: false, isRetired: false,
    createdAt: null, updatedAt: null,
  };
}

const splitList = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
const joinList = (arr) => (arr || []).join(', ');

function PlayerForm({ player, onCancel, onSaved, toast }) {
  const [p, setP] = useState(player);
  const [saving, setSaving] = useState(false);
  const [showAnswer, setShowAnswer] = useState(false);
  const { errors, warnings } = validatePlayer(p);

  const set = (key, value) => setP((prev) => ({ ...prev, [key]: value }));
  const setClue = (i, key, value) => setP((prev) => {
    const clues = prev.clues.map((c, idx) => (idx === i ? { ...c, [key]: value } : c));
    return { ...prev, clues };
  });

  const save = async () => {
    if (errors.length) { toast(errors.join(' '), true); return; }
    setSaving(true);
    try {
      const record = {
        ...p,
        currentClub: p.currentClub || null,
        imageUrl: p.imageUrl || null,
        imageCredit: p.imageCredit || null,
        imageSource: p.imageSource || null,
      };
      await savePlayer(record, 'admin');
      toast(`Saved "${record.name}".`);
      onSaved();
    } catch (err) {
      toast(err.message || 'Could not save player.', true);
    } finally {
      setSaving(false);
    }
  };

  const moveClue = (i, dir) => {
    const j = i + dir;
    if (j < 0 || j >= p.clues.length) return;
    setP((prev) => {
      const clues = [...prev.clues];
      const [moved] = clues.splice(i, 1);
      clues.splice(j, 0, moved);
      return { ...prev, clues: clues.map((c, idx) => ({ ...c, order: idx + 1 })) };
    });
  };

  return (
    <div>
      <div className="toolbar">
        <button className="btn btn-ghost btn-sm" onClick={onCancel}>← Back to list</button>
        <h2 style={{ margin: 0 }}>{p.createdAt ? 'Edit Footballer' : 'Add Footballer'}</h2>
      </div>

      {errors.length > 0 && <div className="alert error">{errors.map((e) => <div key={e}>• {e}</div>)}</div>}
      {warnings.length > 0 && <div className="alert warn">{warnings.map((w) => <div key={w}>⚠ {w}</div>)}</div>}

      <div className="form-section">
        <h3>A. Basic Information</h3>
        <div className="form-grid">
          <div className="field"><label htmlFor="f-name">Full name *</label><input id="f-name" className="input" value={p.name} onChange={(e) => set('name', e.target.value)} /></div>
          <div className="field"><label htmlFor="f-short">Short name</label><input id="f-short" className="input" value={p.shortName} onChange={(e) => set('shortName', e.target.value)} /></div>
          <div className="field"><label htmlFor="f-aliases">Aliases (comma separated)</label><input id="f-aliases" className="input" value={joinList(p.aliases)} onChange={(e) => set('aliases', splitList(e.target.value))} /></div>
          <div className="field"><label htmlFor="f-dob">Date of birth</label><input id="f-dob" className="input" type="date" value={p.dateOfBirth || ''} onChange={(e) => set('dateOfBirth', e.target.value)} /></div>
          <div className="field"><label htmlFor="f-nat">Nationality *</label><input id="f-nat" className="input" value={p.nationality} onChange={(e) => set('nationality', e.target.value)} /></div>
          <div className="field"><label htmlFor="f-code">Nationality code (e.g. ARG)</label><input id="f-code" className="input" value={p.nationalityCode} onChange={(e) => set('nationalityCode', e.target.value)} /></div>
          <div className="field"><label htmlFor="f-flag">Flag emoji</label><input id="f-flag" className="input" value={p.flag} onChange={(e) => set('flag', e.target.value)} /></div>
          <div className="field"><label htmlFor="f-pos">Position *</label><input id="f-pos" className="input" value={p.position} onChange={(e) => set('position', e.target.value)} /></div>
          <div className="field"><label htmlFor="f-sec">Secondary positions (comma separated)</label><input id="f-sec" className="input" value={joinList(p.secondaryPositions)} onChange={(e) => set('secondaryPositions', splitList(e.target.value))} /></div>
        </div>
      </div>

      <div className="form-section">
        <h3>B. Football Career</h3>
        <div className="form-grid">
          <div className="field"><label htmlFor="f-club">Current club (blank if retired)</label><input id="f-club" className="input" value={p.currentClub || ''} onChange={(e) => set('currentClub', e.target.value)} /></div>
          <div className="field"><label htmlFor="f-former">Former clubs (comma separated)</label><input id="f-former" className="input" value={joinList(p.formerClubs)} onChange={(e) => set('formerClubs', splitList(e.target.value))} /></div>
          <div className="field"><label htmlFor="f-ach">Achievements (comma separated)</label><input id="f-ach" className="input" value={joinList(p.achievements)} onChange={(e) => set('achievements', splitList(e.target.value))} /></div>
          <div className="field"><label htmlFor="f-bio">Biography</label><textarea id="f-bio" className="input" value={p.biography} onChange={(e) => set('biography', e.target.value)} /></div>
        </div>
        <label className="check-row"><input type="checkbox" checked={Boolean(p.isRetired)} onChange={(e) => set('isRetired', e.target.checked)} /> Retired</label>
      </div>

      <div className="form-section">
        <h3>C. Game Configuration</h3>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="f-diff">Difficulty *</label>
            <select id="f-diff" className="input" value={p.difficulty} onChange={(e) => set('difficulty', e.target.value)}>
              {DIFFICULTIES.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <div className="field"><label htmlFor="f-tags">Tags (comma separated)</label><input id="f-tags" className="input" value={joinList(p.tags)} onChange={(e) => set('tags', splitList(e.target.value))} /></div>
          <div className="field"><label htmlFor="f-accepted">Accepted answers (comma separated)</label><input id="f-accepted" className="input" value={joinList(p.acceptedAnswers)} onChange={(e) => set('acceptedAnswers', splitList(e.target.value))} /></div>
        </div>
        <div className="btn-row">
          <label className="check-row"><input type="checkbox" checked={Boolean(p.isPublished)} onChange={(e) => set('isPublished', e.target.checked)} /> Published</label>
          <label className="check-row"><input type="checkbox" checked={Boolean(p.isFeatured)} onChange={(e) => set('isFeatured', e.target.checked)} /> Featured</label>
        </div>
      </div>

      <div className="form-section">
        <h3>D. Clues (revealed in order)</h3>
        {p.clues.map((c, i) => (
          <div className="clue-row" key={c.clueId || i}>
            <select className="input" value={c.category} onChange={(e) => setClue(i, 'category', e.target.value)} aria-label={`Clue ${i + 1} category`}>
              {CLUE_CATEGORIES.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
            </select>
            <input className="input" value={c.text} onChange={(e) => setClue(i, 'text', e.target.value)} placeholder={`Clue ${i + 1} text`} aria-label={`Clue ${i + 1} text`} />
            <input className="input" type="number" min="1" max="9" value={c.order} onChange={(e) => setClue(i, 'order', Number(e.target.value))} aria-label={`Clue ${i + 1} order`} />
            <div className="row-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => moveClue(i, -1)} aria-label="Move up">↑</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => moveClue(i, 1)} aria-label="Move down">↓</button>
              <label className="check-row"><input type="checkbox" checked={c.enabled !== false} onChange={(e) => setClue(i, 'enabled', e.target.checked)} /> On</label>
            </div>
          </div>
        ))}
        <p className="muted small">Clues must not reveal the player&apos;s name. Use ↑/↓ to reorder.</p>
      </div>

      <div className="form-section">
        <h3>E. Image</h3>
        <div className="form-grid">
          <div className="field"><label htmlFor="f-img">Image URL (licensed only)</label><input id="f-img" className="input" value={p.imageUrl || ''} onChange={(e) => set('imageUrl', e.target.value)} /></div>
          <div className="field"><label htmlFor="f-imgsrc">Image source</label><input id="f-imgsrc" className="input" value={p.imageSource || ''} onChange={(e) => set('imageSource', e.target.value)} /></div>
          <div className="field"><label htmlFor="f-imgcredit">Image credit</label><input id="f-imgcredit" className="input" value={p.imageCredit || ''} onChange={(e) => set('imageCredit', e.target.value)} /></div>
        </div>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <div className="avatar" style={{ margin: 0, width: 64, height: 64, fontSize: 22 }}>
            {p.imageUrl ? <img src={p.imageUrl} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : initials(p.name || '?')}
          </div>
          <p className="muted small">Leave blank to use the branded initials avatar.</p>
        </div>
      </div>

      <div className="form-section">
        <h3>Game Preview</h3>
        <div className="card" style={{ maxWidth: 520 }}>
          <div className="avatar" style={{ width: 64, height: 64, fontSize: 22 }}>
            {p.imageUrl ? <img src={p.imageUrl} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : initials(p.name || '?')}
          </div>
          <h3 style={{ textAlign: 'center', margin: '6px 0' }}>{showAnswer ? (p.name || '—') : '❓ Mystery Footballer'}</h3>
          <p className="result-meta" style={{ textAlign: 'center' }}>{p.flag} {p.nationality} · {p.position}</p>
          {p.clues.filter((c) => c.enabled !== false).sort((a, b) => a.order - b.order).map((c, i) => (
            <div className="clue-card" key={c.clueId || i}>
              <div className="clue-cat">Clue {i + 1} · {c.category}</div>
              <div className="clue-text">{c.text || '(empty)'}</div>
            </div>
          ))}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowAnswer(!showAnswer)}>{showAnswer ? 'Hide answer' : 'Reveal answer'}</button>
        </div>
      </div>

      <div className="btn-row">
        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save Footballer'}</button>
        <button className="btn btn-ghost" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

export default function AdminPlayers({ toast }) {
  const [players, setPlayers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [fNationality, setFNationality] = useState('');
  const [fDifficulty, setFDifficulty] = useState('');
  const [fPublished, setFPublished] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null); // null = list, 'new', or player object
  const [confirmDelete, setConfirmDelete] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      setPlayers(await getAllPlayers());
    } catch (err) {
      toast(err.message || 'Could not load players.', true);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => {
    const q = normalize(search);
    return players.filter((p) => {
      if (q && !normalize(`${p.name} ${p.shortName} ${p.currentClub || ''} ${p.nationality} ${p.position}`).includes(q)) return false;
      if (fNationality && p.nationality !== fNationality) return false;
      if (fDifficulty && p.difficulty !== fDifficulty) return false;
      if (fPublished === 'published' && !p.isPublished) return false;
      if (fPublished === 'draft' && p.isPublished) return false;
      return true;
    });
  }, [players, search, fNationality, fDifficulty, fPublished]);

  const nationalities = useMemo(() => [...new Set(players.map((p) => p.nationality).filter(Boolean))].sort(), [players]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const togglePublished = async (p) => {
    try {
      await savePlayer({ ...p, isPublished: !p.isPublished }, 'admin');
      toast(p.isPublished ? 'Unpublished.' : 'Published!');
      load();
    } catch (err) {
      toast(err.message || 'Could not update.', true);
    }
  };

  const doDelete = async (p) => {
    try {
      await deletePlayer(p.id, 'admin');
      toast(`Deleted "${p.name}".`);
      setConfirmDelete(null);
      load();
    } catch (err) {
      toast(err.message || 'Could not delete.', true);
    }
  };

  if (editing) {
    return (
      <PlayerForm
        player={editing === 'new' ? emptyPlayer() : editing}
        onCancel={() => setEditing(null)}
        onSaved={() => { setEditing(null); load(); }}
        toast={toast}
      />
    );
  }

  return (
    <div>
      <div className="toolbar">
        <h2 style={{ margin: 0 }}>Players ({filtered.length})</h2>
        <span style={{ flex: 1 }} />
        <button className="btn btn-primary btn-sm" onClick={() => setEditing('new')}>+ Add Footballer</button>
      </div>

      <div className="toolbar">
        <input className="input" placeholder="Search name, club, nationality…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} aria-label="Search players" />
        <select className="input" value={fNationality} onChange={(e) => { setFNationality(e.target.value); setPage(1); }} aria-label="Filter by nationality">
          <option value="">All nationalities</option>
          {nationalities.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <select className="input" value={fDifficulty} onChange={(e) => { setFDifficulty(e.target.value); setPage(1); }} aria-label="Filter by difficulty">
          <option value="">All difficulties</option>
          {DIFFICULTIES.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <select className="input" value={fPublished} onChange={(e) => { setFPublished(e.target.value); setPage(1); }} aria-label="Filter by status">
          <option value="">All statuses</option>
          <option value="published">Published</option>
          <option value="draft">Unpublished</option>
        </select>
      </div>

      {loading ? <div className="skeleton" style={{ height: 240 }} /> : (
        <>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr><th>Footballer</th><th>Nationality</th><th>Position</th><th>Club</th><th>Difficulty</th><th>Status</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {pageRows.map((p) => (
                  <tr key={p.id}>
                    <td><strong>{p.flag} {p.name}</strong>{p.isFeatured && ' ⭐'}</td>
                    <td>{p.nationality}</td>
                    <td>{p.position}</td>
                    <td>{p.currentClub || '—'}</td>
                    <td><span className={`badge ${p.difficulty}`}>{p.difficulty}</span></td>
                    <td><span className={`badge ${p.isPublished ? 'published' : 'draft'}`}>{p.isPublished ? 'Published' : 'Draft'}</span></td>
                    <td>
                      <div className="row-actions">
                        <button className="btn btn-ghost btn-sm" onClick={() => setEditing(p)}>Edit</button>
                        <button className="btn btn-ghost btn-sm" onClick={() => togglePublished(p)}>{p.isPublished ? 'Unpublish' : 'Publish'}</button>
                        <button className="btn btn-danger btn-sm" onClick={() => setConfirmDelete(p)}>Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
                {pageRows.length === 0 && <tr><td colSpan={7} className="muted">No players match your filters.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <button className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Prev</button>
            <span>Page {page} of {pageCount}</span>
            <button className="btn btn-ghost btn-sm" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>Next →</button>
          </div>
        </>
      )}

      {confirmDelete && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal">
            <h3>Delete footballer?</h3>
            <p className="muted">This will permanently delete <strong>{confirmDelete.name}</strong>. This cannot be undone.</p>
            <div className="btn-row">
              <button className="btn btn-danger" onClick={() => doDelete(confirmDelete)}>Delete</button>
              <button className="btn btn-ghost" onClick={() => setConfirmDelete(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
