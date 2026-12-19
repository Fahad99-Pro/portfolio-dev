// Public pages: Home, Mode Selection, Statistics, How to Play, About.
import React, { useEffect, useState } from 'react';
import {
  CREATOR, TAGLINE, loadStats, accuracy, avgScore, avgClues, resetStats,
  msUntilNextUTCMidnight, formatCountdown,
} from '../utils.js';

function Countdown() {
  const [label, setLabel] = useState(() => formatCountdown(msUntilNextUTCMidnight()));
  useEffect(() => {
    const t = setInterval(() => setLabel(formatCountdown(msUntilNextUTCMidnight())), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="countdown">{label}</span>;
}

export function Home({ navigate, settings, toast }) {
  const stats = loadStats();
  const dailyEnabled = settings?.dailyChallengeEnabled !== false;
  const practiceEnabled = settings?.practiceModeEnabled !== false;
  const friendEnabled = settings?.friendChallengeEnabled !== false;

  const challengeFriend = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = 'F';
    for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
    toast('Challenge link created — play it, then share your result!');
    navigate(`/play/challenge?seed=${s}`);
  };

  return (
    <div>
      <section className="card hero">
        <div className="ball" aria-hidden="true">⚽</div>
        <h1>Guess The <span className="accent">Footballer</span></h1>
        <p className="tagline">{TAGLINE}</p>
        <div className="menu">
          {dailyEnabled && (
            <button className="btn btn-primary" onClick={() => navigate('/play/daily')}>📅 Play Daily Challenge</button>
          )}
          {practiceEnabled && (
            <button className="btn btn-blue" onClick={() => navigate('/modes')}>🎲 Unlimited Practice</button>
          )}
          {friendEnabled && (
            <button className="btn btn-ghost" onClick={challengeFriend}>👥 Challenge a Friend</button>
          )}
          <button className="btn btn-ghost" onClick={() => navigate('/how')}>❓ How to Play</button>
        </div>
        <div className="stat-grid">
          <div className="stat-card card"><div className="num">{stats.bestScore}</div><div className="lbl">Personal Best</div></div>
          <div className="stat-card card"><div className="num">{stats.streak} 🔥</div><div className="lbl">Current Streak</div></div>
          <div className="stat-card card"><div className="num">{stats.games}</div><div className="lbl">Games Played</div></div>
        </div>
        {dailyEnabled && (
          <p className="muted small" style={{ marginTop: 14 }}>Next Daily Challenge in <Countdown /></p>
        )}
        <p className="creator-credit">Created by <strong>{CREATOR}</strong></p>
      </section>
    </div>
  );
}

const DIFFICULTIES = [
  { id: 'random', label: '🎲 Random Mix', desc: 'All difficulties mixed together.' },
  { id: 'easy', label: '🟢 Easy', desc: 'Famous, widely recognised footballers with distinctive clues.' },
  { id: 'medium', label: '🔵 Medium', desc: 'Well-known international and club footballers.' },
  { id: 'hard', label: '🟡 Hard', desc: 'Less obvious and historical footballers.' },
  { id: 'expert', label: '🔴 Expert', desc: 'Lesser-known players and detailed career clues.' },
];

export function ModeSelect({ navigate }) {
  const [difficulty, setDifficulty] = useState(() => localStorage.getItem('gtf_difficulty') || 'random');
  const choose = (d) => {
    setDifficulty(d);
    localStorage.setItem('gtf_difficulty', d);
  };
  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Choose a Game Mode</h2>
      <div className="mode-grid">
        <div className="card mode-card">
          <div className="icon">📅</div>
          <h3>Daily Challenge</h3>
          <p>One mystery footballer for everyone, every day. Solve it to grow your streak — you get one shot per day!</p>
          <button className="btn btn-primary" onClick={() => navigate('/play/daily')}>Play Daily</button>
        </div>
        <div className="card mode-card">
          <div className="icon">🎲</div>
          <h3>Unlimited Practice</h3>
          <p>Play as many rounds as you like. Pick a difficulty and chase a perfect 100.</p>
          <div className="field">
            <label htmlFor="difficulty">Difficulty</label>
            <select id="difficulty" className="input" value={difficulty} onChange={(e) => choose(e.target.value)}>
              {DIFFICULTIES.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
          </div>
          <p className="muted small">{DIFFICULTIES.find((d) => d.id === difficulty)?.desc}</p>
          <button className="btn btn-blue" onClick={() => navigate('/play/practice')}>Start Practice</button>
        </div>
        <div className="card mode-card">
          <div className="icon">👥</div>
          <h3>Challenge a Friend</h3>
          <p>Generate a shareable link. Your friend gets the exact same footballer and clues — then compare scores!</p>
          <button className="btn btn-ghost" onClick={() => navigate('/')}>Create a Challenge</button>
        </div>
      </div>
    </div>
  );
}

export function Stats({ navigate, toast }) {
  const [stats, setStats] = useState(() => loadStats());
  const history = Object.entries(stats.dailyHistory || {})
    .sort((a, b) => b[0].localeCompare(a[0]));

  const reset = () => {
    if (!window.confirm('Reset all your personal records on this device?')) return;
    resetStats();
    setStats(loadStats());
    toast('Records reset.');
  };

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Your Records</h2>
      <div className="stat-grid" style={{ marginTop: 0 }}>
        <div className="stat-card card"><div className="num">{stats.games}</div><div className="lbl">Games</div></div>
        <div className="stat-card card"><div className="num">{stats.correct}</div><div className="lbl">Correct</div></div>
        <div className="stat-card card"><div className="num">{accuracy(stats)}%</div><div className="lbl">Accuracy</div></div>
        <div className="stat-card card"><div className="num">{stats.bestScore}</div><div className="lbl">Best Score</div></div>
        <div className="stat-card card"><div className="num">{avgScore(stats)}</div><div className="lbl">Avg Score</div></div>
        <div className="stat-card card"><div className="num">{avgClues(stats)}</div><div className="lbl">Avg Clues</div></div>
        <div className="stat-card card"><div className="num">{stats.streak} 🔥</div><div className="lbl">Streak</div></div>
        <div className="stat-card card"><div className="num">{stats.longestStreak}</div><div className="lbl">Longest Streak</div></div>
        <div className="stat-card card"><div className="num">{stats.practiceBest}</div><div className="lbl">Practice Best</div></div>
      </div>

      <div className="card" style={{ marginTop: 20 }}>
        <h3 style={{ marginTop: 0 }}>Daily Challenge History</h3>
        {history.length === 0 ? (
          <p className="muted">No daily challenges played yet. <button className="btn btn-sm btn-primary" onClick={() => navigate('/play/daily')}>Play today&apos;s challenge</button></p>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Date</th><th>Footballer</th><th>Result</th><th>Clues</th><th>Score</th></tr></thead>
              <tbody>
                {history.map(([date, r]) => (
                  <tr key={date}>
                    <td className="mono">{date}</td>
                    <td>{r.playerName}</td>
                    <td>{r.solved ? '✅ Solved' : '❌ Failed'}</td>
                    <td>{r.cluesUsed}</td>
                    <td>{r.score}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="btn-row" style={{ marginTop: 18 }}>
        <button className="btn btn-ghost" onClick={() => navigate('/')}>🏠 Home</button>
        <button className="btn btn-danger" onClick={reset}>Reset Records</button>
      </div>
      <p className="muted small" style={{ marginTop: 14 }}>Records are stored locally in your browser. Created by {CREATOR}</p>
    </div>
  );
}

export function HowTo({ navigate, settings }) {
  const scoring = settings?.scoring || [100, 80, 60, 40, 20];
  const maxAttempts = settings?.maxAttempts || 5;
  return (
    <div style={{ maxWidth: 680, margin: '0 auto' }}>
      <h2 style={{ marginTop: 0 }}>How to Play</h2>
      <div className="card">
        <ol style={{ lineHeight: 1.7, paddingLeft: 20, margin: 0 }}>
          <li>We pick a mystery footballer and show you <strong>one clue at a time</strong>.</li>
          <li>Type your guess and press <strong>Enter</strong> (or tap Submit). Autocomplete will help you find names.</li>
          <li>Every wrong guess uses one attempt and <strong>reveals the next clue</strong>.</li>
          <li>You have <strong>{maxAttempts} attempts</strong>. Guess correctly to score — the fewer clues you need, the more points!</li>
          <li>Run out of attempts and the answer is revealed.</li>
        </ol>
      </div>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Scoring</h3>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Guessed after</th><th>Points</th></tr></thead>
            <tbody>
              {scoring.map((pts, i) => (
                <tr key={i}><td>Clue {i + 1}</td><td>{pts}</td></tr>
              ))}
              <tr><td>Failed round</td><td>0</td></tr>
            </tbody>
          </table>
        </div>
        <p className="muted small">No negative points. Nicknames and alternate spellings are accepted (e.g. “Messi”, “CR7”) — but if a name could mean two different players, we will ask you to be more specific.</p>
      </div>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Game Modes</h3>
        <p className="muted" style={{ lineHeight: 1.7 }}>
          <strong>📅 Daily Challenge:</strong> everyone gets the same footballer each day (UTC). One attempt per day — build your streak!<br />
          <strong>🎲 Practice:</strong> unlimited rounds at Easy, Medium, Hard, Expert or Random difficulty.<br />
          <strong>👥 Friend Challenge:</strong> share a link and your friend plays the exact same footballer and clues.
        </p>
      </div>
      <div className="btn-row">
        <button className="btn btn-primary" onClick={() => navigate('/play/daily')}>📅 Play Daily</button>
        <button className="btn btn-ghost" onClick={() => navigate('/modes')}>🎲 Practice</button>
      </div>
      <p className="muted small" style={{ marginTop: 14 }}>Created by {CREATOR}</p>
    </div>
  );
}

export function About({ navigate }) {
  return (
    <div style={{ maxWidth: 680, margin: '0 auto' }}>
      <h2 style={{ marginTop: 0 }}>About</h2>
      <div className="card">
        <p style={{ lineHeight: 1.7 }}>
          <strong>Guess The Footballer</strong> is a free, fast, shareable football guessing game.
          {TAGLINE} Identify legendary and modern footballers using five progressive clues — the fewer clues you need, the higher your score.
        </p>
        <p className="muted" style={{ lineHeight: 1.7 }}>
          Play the Daily Challenge with everyone around the world, grind unlimited Practice rounds,
          or send a Friend Challenge link and see who knows their football better. No account needed — just play.
        </p>
      </div>
      <div className="card" style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 40 }}>⚽</div>
        <h3 style={{ margin: '8px 0 4px' }}>Creator</h3>
        <p style={{ fontSize: 20, fontWeight: 800, margin: '4px 0' }}>{CREATOR}</p>
        <p className="muted small">Game design, development and content.</p>
      </div>
      <div className="btn-row">
        <button className="btn btn-primary" onClick={() => navigate('/')}>🏠 Home</button>
        <button className="btn btn-ghost" onClick={() => navigate('/how')}>❓ How to Play</button>
      </div>
    </div>
  );
}
