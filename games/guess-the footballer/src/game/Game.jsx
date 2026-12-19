// Core gameplay: clue progression, guess validation, scoring, results, sharing.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CREATOR, normalize, pickDeterministic, todayUTC, matchGuess, playerAnswers,
  recordResult, getDailyRecord, buildShareText, msUntilNextUTCMidnight, formatCountdown,
  initials,
} from '../utils.js';
import { getSettings, getPublishedPlayers, getDailyChallenge, getPlayer } from '../services/db.js';

const WRONG_MESSAGES = [
  'Not quite — try again!',
  'Nope, that is not him. Keep going!',
  'Wrong guess. Use the next clue!',
  'Not the one. Think it over!',
  'Incorrect — but you have another clue now.',
];

function challengeLink(seed) {
  const base = import.meta.env.BASE_URL || '/';
  return `${window.location.origin}${base}play/challenge?seed=${encodeURIComponent(seed)}`;
}

function randomSeed() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = 'F';
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

function Countdown() {
  const [label, setLabel] = useState(() => formatCountdown(msUntilNextUTCMidnight()));
  useEffect(() => {
    const t = setInterval(() => setLabel(formatCountdown(msUntilNextUTCMidnight())), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="countdown">{label}</span>;
}

export default function Game({ mode, seed, navigate, toast }) {
  const [status, setStatus] = useState('loading'); // loading | error | playing | finished | completed
  const [error, setError] = useState('');
  const [player, setPlayer] = useState(null);
  const [allPlayers, setAllPlayers] = useState([]);
  const [settings, setSettings] = useState(null);
  const [cluesShown, setCluesShown] = useState(1);
  const [attemptsUsed, setAttemptsUsed] = useState(0);
  const [guesses, setGuesses] = useState([]);
  const [input, setInput] = useState('');
  const [highlight, setHighlight] = useState(-1);
  const [message, setMessage] = useState(null); // {type, text}
  const [result, setResult] = useState(null);
  const [dailyRecord, setDailyRecord] = useState(null);
  const [showAllClues, setShowAllClues] = useState(false);
  const [shareSeed, setShareSeed] = useState('');
  const [shake, setShake] = useState(false);
  const finishedRef = useRef(false);
  const inputRef = useRef(null);

  const enabledClues = useMemo(() => {
    if (!player || !settings) return [];
    return (player.clues || [])
      .filter((c) => c.enabled !== false && String(c.text || '').trim())
      .sort((a, b) => (a.order || 0) - (b.order || 0))
      .slice(0, settings.cluesPerRound);
  }, [player, settings]);

  const suggestions = useMemo(() => {
    const q = normalize(input);
    if (!q || status !== 'playing') return [];
    return allPlayers
      .filter((p) => playerAnswers(p).some((a) => a.startsWith(q) || a.includes(q)))
      .slice(0, 8);
  }, [input, allPlayers, status]);

  const finish = useCallback((solved, cluesUsed, score) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const stats = recordResult({
      mode,
      solved,
      cluesUsed,
      score,
      playerName: player.name,
      date: mode === 'daily' ? todayUTC() : null,
    });
    setResult({ solved, cluesUsed, score, stats });
    setShareSeed(mode === 'challenge' && seed ? seed : randomSeed());
    setStatus('finished');
    setShowAllClues(true);
  }, [mode, seed, player]);

  // ---- Load round -----------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [s, players] = await Promise.all([getSettings(), getPublishedPlayers()]);
        if (cancelled) return;
        setSettings(s);
        setAllPlayers(players);
        if (!players.length) {
          setError('No published footballers yet. The admin needs to add players first.');
          setStatus('error');
          return;
        }
        let target = null;
        if (mode === 'daily') {
          if (!s.dailyChallengeEnabled) {
            setError('The Daily Challenge is currently disabled.');
            setStatus('error');
            return;
          }
          const today = todayUTC();
          const dc = await getDailyChallenge(today);
          if (dc && dc.playerId) {
            target = players.find((p) => p.id === dc.playerId) || (await getPlayer(dc.playerId));
          }
          if (!target) target = pickDeterministic('daily-' + today, players); // auto-assign fallback
          const rec = getDailyRecord(today);
          if (rec) {
            setDailyRecord(rec);
            setPlayer(target);
            setStatus('completed');
            return;
          }
        } else if (mode === 'challenge') {
          if (!s.friendChallengeEnabled) {
            setError('Friend challenges are currently disabled.');
            setStatus('error');
            return;
          }
          if (!/^[A-Za-z0-9-]{3,32}$/.test(seed || '')) {
            setError('This challenge link is invalid. Please check the link and try again.');
            setStatus('error');
            return;
          }
          target = pickDeterministic('challenge-' + seed, players);
        } else {
          // practice
          if (!s.practiceModeEnabled) {
            setError('Practice mode is currently disabled.');
            setStatus('error');
            return;
          }
          const difficulty = localStorage.getItem('gtf_difficulty') || 'random';
          let pool = players;
          if (difficulty !== 'random') {
            const filtered = players.filter((p) => p.difficulty === difficulty);
            if (filtered.length) pool = filtered;
          }
          const recent = JSON.parse(localStorage.getItem('gtf_recent') || '[]');
          const fresh = pool.filter((p) => !recent.includes(p.id));
          const source = fresh.length ? fresh : pool;
          target = source[Math.floor(Math.random() * source.length)];
          localStorage.setItem('gtf_recent', JSON.stringify([target.id, ...recent].slice(0, 10)));
        }
        if (!target) {
          setError('Could not load a footballer for this round.');
          setStatus('error');
          return;
        }
        setPlayer(target);
        setStatus('playing');
      } catch (err) {
        if (cancelled) return;
        // eslint-disable-next-line no-console
        console.error(err);
        setError('Could not connect to the game database. Check your connection and try again.');
        setStatus('error');
      }
    })();
    return () => { cancelled = true; };
  }, [mode, seed]);

  useEffect(() => {
    if (status === 'playing' && inputRef.current) inputRef.current.focus();
  }, [status, cluesShown]);

  // ---- Guessing -------------------------------------------------------------
  const submitGuess = (raw) => {
    const g = String(raw ?? input).trim();
    if (!g || status !== 'playing') return;
    const res = matchGuess(g, player, allPlayers);
    if (res === 'empty') return;
    if (res === 'ambiguous') {
      setMessage({ type: 'warn', text: 'That name could refer to more than one footballer. Try a more specific name.' });
      return;
    }
    if (res === 'correct') {
      const score = settings.scoring[cluesShown - 1] ?? 0;
      setGuesses((prev) => [...prev, { text: g, correct: true }]);
      setMessage({ type: 'good', text: 'Correct! 🎉' });
      finish(true, cluesShown, score);
      return;
    }
    const newAttempts = attemptsUsed + 1;
    setAttemptsUsed(newAttempts);
    setGuesses((prev) => [...prev, { text: g, correct: false }]);
    setShake(true);
    setTimeout(() => setShake(false), 400);
    if (newAttempts >= settings.maxAttempts) {
      setMessage({ type: 'bad', text: 'Out of attempts!' });
      finish(false, cluesShown, 0);
      return;
    }
    setMessage({ type: 'bad', text: WRONG_MESSAGES[Math.floor(Math.random() * WRONG_MESSAGES.length)] });
    if (cluesShown < enabledClues.length) setCluesShown(cluesShown + 1);
    setInput('');
    setHighlight(-1);
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, suggestions.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, -1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlight >= 0 && suggestions[highlight]) {
        setInput(suggestions[highlight].name);
        submitGuess(suggestions[highlight].name);
      } else {
        submitGuess();
      }
    } else if (e.key === 'Escape') {
      setHighlight(-1);
    }
  };

  // ---- Sharing --------------------------------------------------------------
  const shareText = result
    ? buildShareText({
        solved: result.solved,
        cluesUsed: result.cluesUsed,
        score: result.score,
        maxScore: settings?.scoring?.[0] || 100,
        link: challengeLink(shareSeed),
        isChallenge: mode === 'challenge',
      })
    : '';

  const copyText = async (text, okMsg) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(okMsg);
    } catch {
      toast('Copy failed — please copy manually.', true);
    }
  };

  const shareNative = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: 'Guess The Footballer', text: shareText, url: challengeLink(shareSeed) }); } catch { /* dismissed */ }
    } else {
      copyText(shareText, 'Result copied to clipboard!');
    }
  };

  // ---- Render states ----------------------------------------------------------
  if (status === 'loading') {
    return (
      <div className="game-wrap">
        <div className="skeleton" style={{ height: 46, marginBottom: 12 }} />
        <div className="skeleton" style={{ height: 90, marginBottom: 10 }} />
        <div className="skeleton" style={{ height: 90, marginBottom: 10 }} />
        <div className="skeleton" style={{ height: 54 }} />
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="game-wrap">
        <div className="card" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 40 }}>⚽</div>
          <h2>Something went wrong</h2>
          <div className="alert error">{error}</div>
          <div className="btn-row" style={{ justifyContent: 'center' }}>
            <button className="btn btn-primary" onClick={() => navigate('/')}>Back to Home</button>
            <button className="btn btn-ghost" onClick={() => window.location.reload()}>Try Again</button>
          </div>
        </div>
      </div>
    );
  }

  const modeLabel = mode === 'daily' ? '📅 Daily Challenge' : mode === 'challenge' ? '👥 Friend Challenge' : '🎲 Practice';
  const attemptsLeft = settings ? settings.maxAttempts - attemptsUsed : 0;

  // Completed daily (already played today)
  if (status === 'completed') {
    return (
      <div className="game-wrap">
        <div className="card result-card">
          <div className="status win">Daily Challenge Completed</div>
          <h2>Today&apos;s footballer: {player.name}</h2>
          <p className="result-meta">{player.flag} {player.nationality} · {player.position}{player.currentClub ? ` · ${player.currentClub}` : ''}</p>
          <div className="result-score">{dailyRecord.score}<span style={{ fontSize: 18, color: 'var(--muted)' }}> / {settings.scoring[0]}</span></div>
          <p className="muted">{dailyRecord.solved ? `Solved in ${dailyRecord.cluesUsed} clue(s)` : 'Not solved this time'} · Streak: {result?.stats?.streak ?? ''}</p>
          <p className="muted">Next challenge in <Countdown /></p>
          <div style={{ textAlign: 'left', marginTop: 16 }}>
            {(player.clues || []).map((c) => (
              <div className="clue-card" key={c.clueId || c.order}>
                <div className="clue-cat">{c.category}</div>
                <div className="clue-text">{c.text}</div>
              </div>
            ))}
          </div>
          <div className="btn-row" style={{ marginTop: 16 }}>
            <button className="btn btn-primary" onClick={() => navigate('/')}>Back to Home</button>
            <button className="btn btn-ghost" onClick={() => navigate('/stats')}>My Stats</button>
          </div>
          <p className="muted small" style={{ marginTop: 14 }}>Created by {CREATOR}</p>
        </div>
      </div>
    );
  }

  // Finished -> results screen
  if (status === 'finished' && result) {
    const best = result.stats.bestScore;
    const isNewBest = result.solved && result.score >= best && result.score > 0;
    return (
      <div className="game-wrap">
        <div className="card result-card">
          <div className={`status ${result.solved ? 'win' : 'lose'}`}>{result.solved ? '🎉 Correct!' : '😞 Not this time'}</div>
          <div className="avatar">
            {player.imageUrl ? <img src={player.imageUrl} alt={player.name} onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : initials(player.name)}
          </div>
          <h2>{player.name}</h2>
          <p className="result-meta">{player.flag} {player.nationality} · {player.position}{player.currentClub ? ` · ${player.currentClub}` : ' · Retired'}</p>
          <div className="result-squares">{result.solved ? '🟩'.repeat(result.cluesUsed) + '⬜'.repeat(Math.max(0, 5 - result.cluesUsed)) : '🟥'.repeat(5)}</div>
          <div className="result-score">{result.score}<span style={{ fontSize: 18, color: 'var(--muted)' }}> / {settings.scoring[0]}</span></div>
          <p className="muted">{result.solved ? `Solved in ${result.cluesUsed} clue(s)` : 'The answer is revealed below'} · {attemptsUsed} wrong guess(es)</p>
          {isNewBest && <div className="alert success">🏆 New personal best!</div>}
          <div className="result-stats">
            <div className="stat-card card"><div className="num">{result.stats.streak}</div><div className="lbl">Streak</div></div>
            <div className="stat-card card"><div className="num">{best}</div><div className="lbl">Best Score</div></div>
            <div className="stat-card card"><div className="num">{result.stats.games}</div><div className="lbl">Games</div></div>
          </div>
          {player.achievements?.length > 0 && (
            <ul className="achievements">
              {player.achievements.map((a) => <li key={a}>🏅 {a}</li>)}
            </ul>
          )}
          {player.biography && <p className="muted small" style={{ maxWidth: 460, margin: '12px auto 0' }}>{player.biography}</p>}
          <div className="share-box">{shareText}</div>
          <div className="btn-row">
            <button className="btn btn-primary" onClick={shareNative}>📤 Share Result</button>
            <button className="btn btn-ghost" onClick={() => copyText(shareText, 'Result copied!')}>📋 Copy Result</button>
          </div>
          <div className="btn-row" style={{ marginTop: 10 }}>
            <a className="btn btn-ghost" href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer">WhatsApp</a>
            <a className="btn btn-ghost" href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(challengeLink(shareSeed))}`} target="_blank" rel="noreferrer">Facebook</a>
          </div>
          <div className="btn-row" style={{ marginTop: 10 }}>
            {mode === 'practice' && <button className="btn btn-blue" onClick={() => window.location.reload()}>▶ Play Again</button>}
            {mode === 'daily' && <p className="muted">Next Daily Challenge in <Countdown /></p>}
            <button className="btn btn-ghost" onClick={() => navigate('/')}>🏠 Home</button>
          </div>
          <p className="muted small" style={{ marginTop: 14 }}>Created by {CREATOR}</p>
        </div>
      </div>
    );
  }

  // Playing
  return (
    <div className="game-wrap">
      <div className="game-topbar">
        <span className="mode-label">{modeLabel}</span>
        <span className="badge">{player.difficulty}</span>
        <span className="spacer" />
        <span className="muted small">Attempts left: <strong>{attemptsLeft}</strong></span>
        <div className="progress-dots" aria-label={`Clue ${cluesShown} of ${enabledClues.length}`}>
          {enabledClues.map((c, i) => (
            <span key={c.clueId || i} className={`dot ${i < cluesShown ? 'on' : ''}`} />
          ))}
        </div>
      </div>

      <div aria-live="polite">
        {enabledClues.map((c, i) => {
          const revealed = i < cluesShown || showAllClues;
          return (
            <div className={`clue-card ${revealed ? '' : 'locked'}`} key={c.clueId || i}>
              <div className="clue-cat">Clue {i + 1} · {c.category}</div>
              <div className="clue-text">{revealed ? c.text : '??? — guess wrong to reveal'}</div>
            </div>
          );
        })}
      </div>

      <div className={`guess-area ${shake ? 'shake' : ''}`}>
        <label className="field" htmlFor="guess-input" style={{ marginBottom: 6 }}>
          <span className="muted small">Who is this footballer?</span>
        </label>
        <div className="autocomplete">
          <input
            id="guess-input"
            ref={inputRef}
            className="input"
            type="text"
            autoComplete="off"
            placeholder="Type a name…"
            value={input}
            onChange={(e) => { setInput(e.target.value); setHighlight(-1); }}
            onKeyDown={onKeyDown}
            aria-label="Your guess"
          />
          {suggestions.length > 0 && (
            <div className="suggestions" role="listbox">
              {suggestions.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  className={i === highlight ? 'highlight' : ''}
                  onMouseDown={(e) => { e.preventDefault(); submitGuess(p.name); }}
                >
                  {p.flag} {p.name}<span className="sub">{p.nationality}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="btn-row" style={{ marginTop: 10 }}>
          <button className="btn btn-primary" style={{ flex: 2 }} onClick={() => submitGuess()}>Submit Guess</button>
          <button className="btn btn-ghost" onClick={() => navigate('/')}>Quit</button>
        </div>
        {message && <div className={`feedback ${message.type}`} role="status">{message.text}</div>}
        {guesses.length > 0 && (
          <div className="guess-history">
            {guesses.map((g, i) => <span className="guess-chip" key={i}>✗ {g.text}</span>)}
          </div>
        )}
      </div>
      <p className="muted small" style={{ textAlign: 'center', marginTop: 18 }}>Created by {CREATOR}</p>
    </div>
  );
}
