/**
 * GUESS THE FOOTBALLER — main application controller.
 * Wires the engine, data layer, UI and views together.
 */

import {
  initServices, getDataMode, getInitError, isFirebase, getSettings,
  loadActivePlayers, loadAllPlayers, getDailyDoc, saveDailyResult,
  recordSession, onAuthChange, signIn, signUp, signOut, getCurrentUser,
  friendlyError, listAnnouncements, getDashboardStats, fetchAdminUids
} from "./firebase.js";
import { MODES, getMode, enabledModes, MODE_ICONS } from "./game-modes.js";
import {
  createSession, submitGuess, useHint, skipQuestion, nextQuestion,
  visibleClues, currentTarget, finishSession, sessionSummary, revealNextClue,
  searchPlayers
} from "./game-engine.js";
import {
  getStats, recordSession as localRecordSession, getPrefs, setPrefs,
  getDailyResult, setDailyResult, setLastResult, mergeStatsMax, setLocalProfile, getLocalProfile
} from "./storage.js";
import { resolveDailyChallenge, encodeChallenge, readChallengeFromUrl, utcDateStr } from "./challenge.js";
import { fetchLeaderboard, fetchMore, submitResult, PERIODS, SORTS, whatsappUrl, facebookUrl } from "./leaderboard.js";
import { sfx, isSoundEnabled, setSoundEnabled } from "./sound.js";
import {
  toast, openModal, closeModal, closeAllModals, confirmDialog, skeleton,
  setBusy, countUp, initNetworkStatus, openShareSheet, escapeHtml, debounce, revealResults, formatDiff
} from "./ui.js";

/* ================================================================== */
/* App state                                                          */
/* ================================================================== */

const state = {
  settings: null,
  players: [],
  session: null,
  mode: "demo",
  view: "home",
  challenge: null,       // pending decoded challenge from URL
  dailyDef: null,        // resolved daily challenge definition
  lb: { period: "day", sort: "score", cursor: null, items: [], status: "loading" },
  lastSummary: null,
  lastModeTitle: "",
  authMode: "signin"
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/* ================================================================== */
/* Boot                                                               */
/* ================================================================== */

async function boot() {
  const fill = $("#splash-fill");
  if (fill) fill.style.width = "25%";

  initNetworkStatus((online) => {
    if (online && state.session) toast("Connection restored.", "success");
  });

  try {
    const res = await initServices();
    state.mode = res.mode;
  } catch (e) {
    console.error("[GTF] boot error:", e);
    state.mode = "demo";
  }
  if (fill) fill.style.width = "55%";

  try {
    state.settings = await getSettings();
  } catch {
    state.settings = null;
    const { mergeSettings } = await import("./defaults.js");
    state.settings = mergeSettings(null);
  }

  // Apply settings to the page
  applySettings();
  if (fill) fill.style.width = "75%";

  // Load players (needed for the game AND the alias index)
  try {
    state.players = await loadActivePlayers();
  } catch (e) {
    console.error("[GTF] player load failed:", e);
    state.players = [];
  }

  if (!IS_DEMO()) {
    // In Firebase mode we need ALL players to build a safe alias index
    // (inactive players must not create ambiguous answers either).
    try {
      const all = await loadAllPlayers();
      if (all && all.length) state.players = all.filter((p) => p.isActive !== false);
    } catch { /* keep active-only list */ }
  }

  if (fill) fill.style.width = "90%";

  wireEvents();
  await renderHome();
  await handleIncomingNavigation();

  // Persist anonymous profile shell
  if (!getLocalProfile() && !getCurrentUser()) {
    setLocalProfile({ displayName: "Guest player", guest: true });
  }

  if (fill) fill.style.width = "100%";
  setTimeout(() => {
    const splash = $("#splash");
    if (splash) splash.classList.add("hide");
    setTimeout(() => splash && splash.remove(), 600);
  }, 350);

  // Service worker (optional — the game works fine without it)
  registerSW();

  // Signed-in users: refresh stats view
  onAuthChange((user) => updateAuthUI(user));
}

function IS_DEMO() { return getDataMode() === "demo"; }

function applySettings() {
  const s = state.settings;
  document.title = s.gameTitle || "GUESS THE FOOTBALLER";
  const heroH = $("#hero-heading"); if (heroH) heroH.textContent = s.heroHeading || heroH.textContent;
  const heroS = $("#hero-sub"); if (heroS) heroS.textContent = s.subtitle || heroS.textContent;

  if (s.maintenanceMode) {
    const m = $("#maintenance");
    if (m) { m.hidden = false; }
  }

  // Demo banner
  const db = $("#demo-banner");
  if (db && IS_DEMO()) db.hidden = false;
  if (db && !IS_DEMO()) db.hidden = true;

  // Sound
  setSoundEnabled(getPrefs().sound === true);
  document.body.classList.toggle("sound-on", isSoundEnabled());

  // Scoring table reflects live config
  renderScoringTable();
}

function registerSW() {
  if (!("serviceWorker" in navigator) || location.protocol === "file:") return;
  const register = () => {
    navigator.serviceWorker.register("sw.js", { scope: "./" }).catch(() => {
      /* SW is optional — the game works fine without it */
    });
  };
  // boot() is async and may finish AFTER the load event — handle both cases.
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}

/* ================================================================== */
/* Navigation / views                                                 */
/* ================================================================== */

function showView(name) {
  state.view = name;
  $$(".view").forEach((v) => { v.hidden = true; v.classList.remove("view-enter"); });
  const el = $("#view-" + name);
  if (el) {
    el.hidden = false;
    el.classList.add("view-enter");
  }
  $$(".main-nav .nav-link").forEach((a) => {
    a.classList.toggle("active", a.dataset.nav === name || (name === "home" && a.dataset.nav === "home" && a.textContent === "Home"));
  });
  $("#main-nav")?.classList.remove("open");
  $("#btn-nav-toggle")?.setAttribute("aria-expanded", "false");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function handleIncomingNavigation() {
  // Shared challenge link takes priority: ?challenge=CODE
  const decoded = readChallengeFromUrl();
  if (decoded) {
    const ok = await startChallenge(decoded);
    if (ok) return;
    toast("That challenge link is invalid or expired.", "warn");
  }
  showView("home");
}

/* ================================================================== */
/* Home rendering                                                     */
/* ================================================================== */

async function renderHome() {
  renderModes();
  await renderDailyCard();
  renderPersonalStats();
  renderGlobalStats();
  await renderAnnouncement();
  await renderLeaderboardPreview();
  renderHowtoModes();
  updateAuthUI(getCurrentUser());
}

function renderModes() {
  const grid = $("#modes-grid");
  if (!grid) return;
  const modes = enabledModes(state.settings);
  const stats = getStats();

  if (!modes.length) {
    grid.innerHTML = `<div class="empty-state"><h3>No game modes enabled</h3><p>The administrator has disabled all modes.</p></div>`;
    return;
  }

  grid.innerHTML = modes.map((m) => {
    const best = stats.byMode[m.id]?.best || 0;
    return `
      <button class="mode-card" data-mode="${m.id}" style="--card-accent:${m.accent}" aria-label="Play ${escapeHtml(m.title)}">
        <div class="mode-card-top">
          <span class="mode-num">MODE ${m.num}</span>
          <span class="mode-icon">${MODE_ICONS[m.icon] || MODE_ICONS.classic}</span>
        </div>
        <h3>${escapeHtml(m.title)}</h3>
        <p>${escapeHtml(m.tagline)}</p>
        <span class="mode-play">PLAY →</span>
        ${best ? `<span class="mode-best">Personal best: ${best} pts</span>` : ""}
      </button>`;
  }).join("");

  grid.querySelectorAll(".mode-card").forEach((card) => {
    card.addEventListener("click", () => {
      sfx.click();
      startMode(card.dataset.mode);
    });
  });
}

async function renderDailyCard() {
  const host = $("#daily-card");
  if (!host) return;
  const s = state.settings;
  const today = utcDateStr();
  const done = getDailyResult(today);

  if (!s.daily?.enabled) {
    host.innerHTML = `<div class="empty-state"><h3>Daily Challenge is off</h3><p>The administrator has paused it — check back soon.</p></div>`;
    return;
  }

  // Resolve definition (published doc or deterministic)
  if (!state.dailyDef || state.dailyDef.date !== today) {
    host.innerHTML = skeleton(2);
    try {
      state.dailyDef = await resolveDailyChallenge({
        players: state.players,
        settings: s,
        fetchDoc: IS_DEMO() ? null : (d) => getDailyDoc(d)
      });
    } catch (e) {
      state.dailyDef = { date: today, playerIds: [], difficulty: s.daily.difficulty, source: "generated" };
    }
  }

  const d = state.dailyDef;
  const [y, m, day] = today.split("-");
  const diff = formatDiff(d.difficulty === "mixed" ? "medium" : d.difficulty);
  const number = Math.floor(Date.parse(today + "T00:00:00Z") / 86400000);

  host.innerHTML = `
    <div class="daily-badge"><span>${day}</span><small>${new Date(Date.parse(today)).toLocaleString("en", { month: "short", timeZone: "UTC" }).toUpperCase()}</small></div>
    <div class="daily-info">
      <h3>Daily Challenge #${number}</h3>
      <p class="daily-status ${done ? "done" : ""}">
        ${done
          ? `✅ Completed — <span class="daily-score">${done.score} pts</span> · ${done.correct}/${done.total} correct`
          : "⏳ Not played yet — one attempt per day (UTC)."}
      </p>
      <div class="daily-meta">
        <span class="chip">${d.playerIds.length} questions</span>
        <span class="chip">${diff}</span>
        <span class="chip">${d.source === "published" ? "📌 Pinned by admin" : "🎲 Deterministic"}</span>
        ${done && done.completed ? `<span class="chip">Best: ${done.score} pts</span>` : ""}
      </div>
    </div>
    <div class="daily-action">
      <button class="btn ${done ? "btn-outline" : "btn-primary"} btn-lg" id="btn-daily-play">
        ${done ? "View result" : "PLAY DAILY"}
      </button>
    </div>`;

  $("#btn-daily-play").addEventListener("click", async () => {
    sfx.click();
    if (done) {
      toast(`You already played today — ${done.score} points. New challenge at 00:00 UTC.`, "info", 4200);
      return;
    }
    await startDaily();
  });
}

function renderPersonalStats() {
  const s = getStats();
  const set = (id, v) => { const el = $(id); if (el) el.textContent = Number(v || 0).toLocaleString("en-US"); };
  set("#stat-best", s.bestScore);
  set("#stat-games", s.gamesPlayed);
  set("#stat-correct", s.correct);
  set("#stat-streak", s.bestStreak);

  const hp = $("#hero-player-count");
  if (hp) hp.textContent = state.players.length || "—";
}

async function renderGlobalStats() {
  const ids = ["#gstat-players", "#gstat-users", "#gstat-sessions", "#gstat-daily"];
  try {
    const g = await getDashboardStats();
    const set = (id, v) => {
      const el = $(id);
      if (!el) return;
      el.textContent = v === null || v === undefined ? "—" : Number(v).toLocaleString("en-US");
    };
    set("#gstat-players", g.playersTotal);
    set("#gstat-users", g.usersTotal);
    set("#gstat-sessions", g.sessionsTotal);
    set("#gstat-daily", g.dailyToday);
    if (g.demo) {
      const sub = $("#global-stats")?.previousElementSibling;
      if (sub) sub.querySelector("p")?.remove();
    }
  } catch {
    ids.forEach((id) => { const el = $(id); if (el) el.textContent = "—"; });
  }
}

async function renderAnnouncement() {
  const bar = $("#announcement-bar");
  if (!bar) return;
  try {
    const list = await listAnnouncements(true);
    const a = list[0];
    if (a && a.active) {
      bar.hidden = false;
      bar.innerHTML = `<strong>📢 ${escapeHtml(a.title || "Announcement")}</strong> — ${escapeHtml(a.body || "")}`;
    } else {
      bar.hidden = true;
    }
  } catch { bar.hidden = true; }
}

async function renderLeaderboardPreview() {
  const host = $("#lb-preview");
  if (!host) return;
  const res = await fetchLeaderboard({ period: "all", sort: "score", settings: state.settings, limit: 5 });

  if (res.status === "ok" && res.items.length) {
    host.innerHTML = res.items.slice(0, 5).map((it, i) => lbRowHtml(it, i + 1)).join("");
    return;
  }

  // Honest empty/unavailable states — never fake rows.
  let msg, icon = "🏆", action = "";
  if (res.status === "unavailable" && res.reason === "demo") {
    msg = "Leaderboard needs Firebase to be configured.";
    action = `<a class="btn btn-ghost btn-sm" href="README.md" target="_blank" rel="noopener">Setup guide</a>`;
  } else if (res.status === "unavailable") {
    msg = "Community leaderboard is currently switched off by the admin. Play to beat your own records!";
  } else {
    msg = "No scores yet — be the first on the board!";
  }
  host.innerHTML = `<div class="state-box"><div class="state-icon">${icon}</div><h3>Leaderboard</h3><p>${msg}</p>${action}</div>`;
}

function lbRowHtml(it, rank, isMe = false) {
  return `
    <div class="lb-row ${isMe ? "me" : ""}">
      <span class="lb-rank">#${rank}</span>
      <span class="lb-name">${escapeHtml(it.displayName || "Player")}</span>
      <span class="lb-score">${Number(it.score || 0).toLocaleString("en-US")}</span>
      <span class="lb-acc">${it.accuracy ?? 0}%</span>
    </div>`;
}

function renderHowtoModes() {
  const ul = $("#howto-modes");
  if (!ul) return;
  ul.innerHTML = enabledModes(state.settings).map((m) =>
    `<li><strong>${escapeHtml(m.title)}</strong> — ${escapeHtml(m.tagline)}</li>`
  ).join("");
}

function renderScoringTable() {
  const table = $("#scoring-table tbody");
  if (!table || !state.settings) return;
  const sc = state.settings.scoring;
  const rows = [
    ["Correct on 1st attempt", `+${sc.byAttempt[0] ?? 100}`],
    ["Correct on 2nd attempt", `+${sc.byAttempt[1] ?? 75}`],
    ["Correct on 3rd attempt", `+${sc.byAttempt[2] ?? 50}`],
    ["Correct on 4th attempt", `+${sc.byAttempt[3] ?? 25}`],
    ["Each hint used", `−${sc.hintPenalty ?? 10}`],
    ["Skipped question", `${sc.skip ?? 0}`]
  ];
  table.innerHTML = rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("");
}

/* ================================================================== */
/* Starting games                                                     */
/* ================================================================== */

async function startMode(modeId) {
  const mode = getMode(modeId);
  if (state.settings.maintenanceMode) { toast("The game is in maintenance mode.", "warn"); return; }
  if (!state.players.length) {
    toast("No footballers available yet. The admin needs to add players first.", "error", 4500);
    return;
  }
  const enabled = state.settings.enabledModes?.[modeId] !== false;
  if (!enabled) { toast("That mode is currently disabled.", "warn"); return; }

  const session = createSession({
    modeId,
    players: state.players,
    settings: state.settings,
    questionCount: mode.endless ? Infinity : (state.settings.questionsPerSession || undefined)
  });

  if (session.error) {
    toast("Not enough footballers for this mode yet.", "error");
    return;
  }
  launchSession(session, mode.title);
}

async function startDaily() {
  if (!state.dailyDef || !state.dailyDef.playerIds.length) {
    toast("Daily challenge unavailable right now.", "error");
    return;
  }
  const session = createSession({
    modeId: "classic",
    players: state.players,
    settings: state.settings,
    fixedIds: state.dailyDef.playerIds,
    difficulty: state.dailyDef.difficulty === "mixed" ? null : state.dailyDef.difficulty,
    challengeCode: null
  });
  if (session.error) { toast("Not enough footballers for today's challenge.", "error"); return; }
  session.isDaily = true;
  session.dailyDate = state.dailyDef.date;
  launchSession(session, "Daily Challenge");
}

async function startChallenge(decoded) {
  if (!state.players.length) {
    try { state.players = await loadActivePlayers(); } catch {}
  }
  if (!decoded.playerIds.length || !state.players.length) return false;
  const session = createSession({
    modeId: decoded.modeId,
    players: state.players,
    settings: state.settings,
    fixedIds: decoded.playerIds,
    difficulty: decoded.difficulty,
    challengeCode: location.search.match(/challenge=([^&]+)/)?.[1] || null
  });
  if (session.error) return false;
  session.isChallenge = true;
  launchSession(session, "Challenge");
  toast("🤝 Challenge accepted — same questions, same order!", "success", 4000);
  return true;
}

function launchSession(session, title) {
  state.session = session;
  state.lastModeTitle = title;
  state.lastModeId = session.modeId;
  showView("game");
  renderQuestion(true);
  setTimeout(() => $("#guess-input")?.focus(), 150);
  sfx.newQuestion();
}

/* ================================================================== */
/* Game rendering                                                     */
/* ================================================================== */

function renderQuestion(fresh = false) {
  const s = state.session;
  if (!s) return;
  const q = s.q;

  $("#game-mode-name").textContent = state.lastModeTitle || s.mode.title;
  const qNo = s.mode.endless ? `${s.index + 1}` : `${s.index + 1}/${s.totalQuestions}`;
  $("#game-question-no").textContent = `Q ${qNo}`;

  const pct = s.mode.endless ? 100 : ((s.index) / s.totalQuestions) * 100;
  $("#q-progress-bar").style.width = `${fresh ? 0 : pct}%`;
  requestAnimationFrame(() => {
    $("#q-progress-bar").style.width = `${s.mode.endless ? Math.min(100, (s.index / Math.max(1, s.index + 1)) * 100) : ((s.index + 1) / s.totalQuestions) * 100}%`;
  });

  // Attempts pips
  const attempts = $("#attempts");
  attempts.innerHTML = "";
  for (let i = 0; i < q.maxAttempts; i++) {
    const pip = document.createElement("span");
    pip.className = "attempt-pip";
    if (i < q.attempt) pip.classList.add("lost");
    else pip.classList.add("alive");
    attempts.appendChild(pip);
  }

  // Difficulty badge
  const target = currentTarget(s);
  $("#mystery-difficulty").textContent = target?.difficulty || "?";

  renderClues();
  renderLiveStats();

  // Controls state
  const active = q.status === "active";
  $("#guess-input").disabled = !active;
  $("#btn-guess").disabled = !active;
  $("#guess-input").value = "";
  hideGuessResults();
  $("#btn-hint").hidden = !state.settings.hintsEnabled || !s.mode.hint;
  $("#btn-skip").hidden = !state.settings.skipEnabled || !s.mode.skip;
  $("#btn-reveal").hidden = s.mode.reveal !== "manual";
  $("#hint-cost").textContent = state.settings.hintsEnabled ? `(−${state.settings.scoring.hintPenalty})` : "";

  const fb = $("#feedback");
  fb.textContent = "";
  fb.className = "feedback";

  $("#reveal-panel").hidden = true;
  $("#reveal-panel").classList.remove("failed");
}

function renderClues() {
  const s = state.session;
  if (!s) return;
  const list = $("#clue-list");
  const clues = visibleClues(s);
  const total = s.q.clues.length;

  $("#live-revealed").textContent = `${clues.length}/${Math.max(total, clues.length)}`;

  if (!clues.length) {
    list.innerHTML = `<li class="clue-empty">No clues revealed yet — reveal one to get started.</li>`;
    return;
  }

  list.innerHTML = clues.map((c, i) => `
    <li class="clue-item" style="animation-delay:${i * 60}ms">
      <div>
        <span class="clue-label">${escapeHtml(c.label)}</span>
        <span class="clue-value">${escapeHtml(c.value || "…")}</span>
      </div>
    </li>`).join("");
}

function renderLiveStats() {
  const s = state.session;
  if (!s) return;
  $("#live-score").textContent = s.stats.score.toLocaleString("en-US");
  $("#live-streak").textContent = s.stats.streak;
}

/* ================================================================== */
/* Game actions                                                       */
/* ================================================================== */

/* ------------------------------------------------------------------ */
/* Guess box typeahead — type ≥2 letters, pick from the list, submit   */
/* ------------------------------------------------------------------ */

let guessMatches = [];
let guessActive = -1;

function hideGuessResults() {
  const el = $("#guess-results");
  const input = $("#guess-input");
  if (el) { el.hidden = true; el.innerHTML = ""; }
  guessMatches = [];
  guessActive = -1;
  if (input) {
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }
}

function showGuessResults() {
  const input = $("#guess-input");
  const el = $("#guess-results");
  if (!input || !el || input.disabled) return;

  const matches = searchPlayers(input.value, state.players, 8);
  if (!matches.length) { hideGuessResults(); return; }

  guessMatches = matches;
  guessActive = -1;
  el.innerHTML = matches.map((p, i) => `
    <li class="guess-result" role="option" id="gres-${i}" data-i="${i}" aria-selected="false">
      <span class="gr-name">${escapeHtml(p.name)}</span>
      <span class="gr-meta">${escapeHtml([p.nationality, p.position].filter(Boolean).join(" · "))}</span>
    </li>`).join("");
  el.hidden = false;
  input.setAttribute("aria-expanded", "true");

  // Open on whichever side actually has room — on phones the input often sits
  // near the bottom of the screen, so the list flips upward when needed.
  el.classList.remove("open-up");
  el.style.maxHeight = "";
  const rect = input.getBoundingClientRect();
  const needed = Math.min(el.scrollHeight, 264) + 14;
  const roomBelow = window.innerHeight - rect.bottom;
  const roomAbove = rect.top;
  if (needed > roomBelow && roomAbove > roomBelow) {
    el.classList.add("open-up");
    if (roomAbove < 278) el.style.maxHeight = Math.max(140, roomAbove - 14) + "px";
  }
}

function paintGuessActive() {
  const el = $("#guess-results");
  if (!el) return;
  [...el.children].forEach((li, i) => {
    const on = i === guessActive;
    li.classList.toggle("active", on);
    li.setAttribute("aria-selected", String(on));
    if (on) $("#guess-input")?.setAttribute("aria-activedescendant", li.id);
  });
}

function selectGuessResult(index) {
  const p = guessMatches[index];
  const input = $("#guess-input");
  if (!p || !input) return;
  input.value = p.name; // canonical spelling → exact match on submit
  hideGuessResults();
  sfx.click();
  submitCurrentGuess(); // selecting IS submitting
}

function onGuessKeydown(e) {
  const el = $("#guess-results");
  const open = el && !el.hidden && guessMatches.length > 0;
  if (e.key === "Escape") { hideGuessResults(); return; }
  if (!open) return;
  if (e.key === "ArrowDown") {
    e.preventDefault();
    guessActive = (guessActive + 1) % guessMatches.length;
    paintGuessActive();
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    guessActive = (guessActive - 1 + guessMatches.length) % guessMatches.length;
    paintGuessActive();
  } else if (e.key === "Enter" && guessActive >= 0) {
    e.preventDefault();
    selectGuessResult(guessActive);
  }
}

function submitCurrentGuess() {
  const s = state.session;
  if (!s || s.q.status !== "active") return;
  const input = $("#guess-input");
  const guess = input.value;
  if (!guess.trim()) return;

  const res = submitGuess(s, guess);
  input.value = "";
  hideGuessResults();
  renderLiveStats();

  const fb = $("#feedback");
  const card = $("#mystery-card");

  if (res.correct) {
    sfx.correct();
    fb.textContent = `✅ Correct! ${res.message}`;
    fb.className = "feedback ok";
    card.classList.add("anim-flash-green");
    setTimeout(() => card.classList.remove("anim-flash-green"), 700);
    showReveal(true, res);
  } else if (res.gameQuestionOver) {
    sfx.gameOver();
    fb.textContent = res.message === "Out of attempts" ? "❌ Out of attempts!" : res.message;
    fb.className = "feedback bad";
    card.classList.add("anim-flash-red", "anim-shake");
    setTimeout(() => card.classList.remove("anim-flash-red", "anim-shake"), 700);
    showReveal(false, res);
  } else {
    sfx.wrong();
    fb.textContent = `❌ ${res.message}`;
    fb.className = "feedback bad";
    card.classList.add("anim-shake");
    setTimeout(() => card.classList.remove("anim-shake"), 500);
    // re-render attempts + clues (auto mode reveals a clue)
    renderQuestion();
    $("#feedback").textContent = `❌ ${res.message}`;
    $("#feedback").className = "feedback bad";
    $("#guess-input").focus();
  }
}

function onGuess(e) {
  e.preventDefault();
  hideGuessResults();
  submitCurrentGuess();
}

function showReveal(correct, res) {
  const s = state.session;
  const player = currentTarget(s);
  const panel = $("#reveal-panel");

  panel.hidden = false;
  panel.classList.toggle("failed", !correct);

  $("#reveal-kicker").textContent = correct ? "🎉 It was" : "The answer was";
  $("#reveal-name").textContent = player.name || "Unknown";
  $("#reveal-meta").textContent = [
    player.nationality,
    player.position,
    player.currentClub || (player.clubs && player.clubs.length ? `Once of ${player.clubs[player.clubs.length - 1]}` : ""),
    player.birthYear ? `b. ${player.birthYear}` : ""
  ].filter(Boolean).join(" · ");

  const ach = $("#reveal-ach");
  ach.innerHTML = (player.careerAchievements || []).slice(0, 5).map((a) => `<li>${escapeHtml(a)}</li>`).join("");

  const media = $("#reveal-media");
  if (player.imageUrl) {
    media.innerHTML = `<img src="${escapeHtml(player.imageUrl)}" alt="${escapeHtml(player.name)}" onerror="this.parentElement.innerHTML='&lt;div class=&quot;no-img&quot;&gt;${escapeHtml((player.name || "?").slice(0, 1))}&lt;/div&gt;'">`;
  } else {
    media.innerHTML = `<div class="no-img">${escapeHtml((player.name || "?").slice(0, 1))}</div>`;
  }

  const pts = $("#reveal-points");
  pts.textContent = correct ? `+${res.points || 0} pts` : "0 pts";

  // Update attempts pips after final guess
  const attempts = $("#attempts");
  attempts.innerHTML = "";
  for (let i = 0; i < s.q.maxAttempts; i++) {
    const pip = document.createElement("span");
    pip.className = "attempt-pip " + (i < s.q.attempt ? "lost" : "alive");
    attempts.appendChild(pip);
  }

  $("#guess-input").disabled = true;
  $("#btn-guess").disabled = true;
  $("#btn-hint").disabled = true;
  $("#btn-reveal").disabled = true;
  $("#btn-skip").disabled = true;

  panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  setTimeout(() => $("#btn-next-q").focus(), 250);
}

function onHint() {
  const s = state.session;
  if (!s) return;
  if (useHint(s)) {
    sfx.hint();
    state.session.stats.hintsUsed += 1;
    renderClues();
    renderLiveStats();
    toast(`Hint revealed (−${state.settings.scoring.hintPenalty} when you solve it).`, "info");
  } else {
    toast("No more clues to reveal.", "info");
  }
}

function onRevealManual() {
  const s = state.session;
  if (!s) return;
  if (revealNextClue(s)) {
    sfx.reveal();
    renderClues();
  } else {
    toast("All clues are already revealed.", "info");
  }
}

async function onSkip() {
  const s = state.session;
  if (!s || s.q.status !== "active") return;
  const ok = await confirmDialog("Skip question?", "You'll score 0 points for this one.", { confirmText: "Skip it" });
  if (!ok) return;
  skipQuestion(s);
  sfx.click();
  showReveal(false, { points: 0 });
  $("#reveal-kicker").textContent = "Skipped — it was";
  $("#reveal-points").textContent = "0 pts";
}

function onNext() {
  const s = state.session;
  if (!s) return;
  const hasMore = nextQuestion(s);
  $("#btn-hint").disabled = false;
  $("#btn-reveal").disabled = false;
  $("#btn-skip").disabled = false;

  if (!hasMore) {
    endSession();
    return;
  }
  renderQuestion(true);
  sfx.newQuestion();
  setTimeout(() => $("#guess-input")?.focus(), 120);
}

async function onExitGame() {
  const s = state.session;
  if (!s) { showView("home"); return; }
  const answered = s.stats.results.length;
  if (answered > 0 && s.status === "playing") {
    const ok = await confirmDialog("Leave the game?", "Your current session won't be scored.", { confirmText: "Leave", danger: true });
    if (!ok) return;
  }
  state.session = null;
  showView("home");
}

/* ================================================================== */
/* Session end / results                                              */
/* ================================================================== */

async function endSession() {
  const s = state.session;
  if (!s) return;
  const summary = finishSession(s);
  state.lastSummary = summary;

  const record = {
    mode: s.modeId,
    score: summary.score,
    correct: summary.correct,
    questions: summary.total,
    streak: summary.bestStreak,
    hints: summary.hintsUsed,
    skipped: summary.skipped,
    difficulty: null
  };

  // Persist locally (always) + to Firebase when signed in
  localRecordSession(record);
  if (s.isDaily) {
    const date = s.dailyDate || utcDateStr();
    setDailyResult(date, {
      score: summary.score,
      correct: summary.correct,
      total: summary.total,
      accuracy: summary.accuracy,
      bestStreak: summary.bestStreak
    });
    await saveDailyResult(date, summary).catch(() => {});
  }
  if (isFirebase() && getCurrentUser()) {
    await recordSession({ ...record, bestStreak: summary.bestStreak }).catch(() => {});
    await trySubmitLeaderboard(summary, s);
  }

  setLastResult({ ...record, ...summary, at: new Date().toISOString() });

  // Share challenge code (same questions for friends)
  let challengeCode = null;
  if (!s.isDaily && !s.isChallenge && s.questions.length <= 25) {
    challengeCode = encodeChallenge({
      modeId: s.modeId,
      difficulty: null,
      playerIds: s.questions.map((q) => q.id)
    });
  }
  state.lastChallengeCode = challengeCode;

  sfx.achievement();
  renderResults(summary, s, challengeCode);
  showView("results");
}

async function trySubmitLeaderboard(summary, session) {
  const res = await submitResult({
    mode: session.modeId,
    difficulty: null,
    score: summary.score,
    correct: summary.correct,
    total: summary.total,
    accuracy: summary.accuracy,
    bestStreak: summary.bestStreak
  }, state.settings);
  state.lbSubmitted = res;
}

function renderResults(summary, session, challengeCode) {
  const card = $("#results-card");
  $("#results-kicker").textContent = session.isDaily
    ? `Daily Challenge ${session.dailyDate || utcDateStr()} complete`
    : `${state.lastModeTitle || session.mode.title} complete`;

  revealResults(card, summary);

  const note = $("#results-note");
  const bits = [];
  bits.push(`${summary.correct}/${summary.total} correct · ${summary.accuracy}% accuracy`);
  if (summary.avgAttempts) bits.push(`avg ${summary.avgAttempts} attempts per solve`);
  if (summary.hintsUsed) bits.push(`${summary.hintsUsed} hints used`);
  if (state.lbSubmitted?.ok) bits.push("✅ submitted to the community leaderboard");
  else if (state.lbSubmitted && !state.lbSubmitted.ok && state.lbSubmitted.reason === "auth") {
    bits.push("sign in to submit to the leaderboard");
  }
  note.textContent = bits.join(" · ");

  $("#btn-share-result").onclick = () => {
    sfx.click();
    openShareSheet({
      score: summary.score,
      correct: summary.correct,
      total: summary.total,
      modeTitle: state.lastModeTitle,
      difficulty: null,
      challengeCode
    });
  };
}

function onPlayAgain() {
  sfx.click();
  const modeId = state.lastModeId || state.session?.modeId || "classic";
  state.session = null;
  startMode(modeId);
}

/* ================================================================== */
/* Leaderboard view                                                   */
/* ================================================================== */

async function renderLeaderboardView() {
  const host = $("#lb-table");
  const note = $("#lb-note");
  const moreBtn = $("#lb-more");

  state.lb.items = [];
  state.lb.cursor = null;
  host.innerHTML = skeleton(6);
  moreBtn.hidden = true;

  const res = await fetchLeaderboard({
    period: state.lb.period,
    sort: state.lb.sort,
    settings: state.settings,
    limit: 20
  });
  state.lb.status = res.status;

  if (res.status === "ok") {
    state.lb.items = res.items;
    state.lb.cursor = res.cursor || null;
    note.innerHTML = `Showing ${PERIODS.find((p) => p.id === state.lb.period)?.label} top scores by ${SORTS.find((s) => s.id === state.lb.sort)?.label.toLowerCase()}. <span class="unverified-tag">Unverified community scores</span>`;
    paintLeaderboard();
    moreBtn.hidden = !res.hasMore;
  } else {
    moreBtn.hidden = true;
    let icon = "🏆", title = "Leaderboard", msg = "", action = "";
    if (res.status === "unavailable" && res.reason === "demo") {
      msg = "The leaderboard needs Firebase configured. You can still track your personal bests while in demo mode.";
      action = `<a class="btn btn-primary btn-sm" href="README.md" target="_blank" rel="noopener">Open setup guide</a>`;
    } else if (res.status === "unavailable") {
      title = "Leaderboard is switched off";
      msg = "The administrator has disabled community scores for now. Beat your own record instead!";
    } else if (res.status === "error") {
      title = "Couldn't load scores";
      msg = res.message || "A network or index problem occurred. Try again shortly.";
    } else {
      msg = "No scores yet — be the first on the board!";
    }
    note.textContent = "Community scores, ranked fairly.";
    host.innerHTML = `<div class="state-box"><div class="state-icon">${icon}</div><h3>${title}</h3><p>${msg}</p>${action}</div>`;
  }
}

function paintLeaderboard() {
  const host = $("#lb-table");
  if (!state.lb.items.length) {
    host.innerHTML = `<div class="state-box"><div class="state-icon">🏆</div><h3>No scores yet</h3><p>Play a session and your name could be here.</p></div>`;
    return;
  }
  const me = getCurrentUser()?.uid;
  host.innerHTML = `
    <div class="lb-row header"><span>Rank</span><span>Player</span><span>Score</span><span>Accuracy</span></div>
    ${state.lb.items.map((it, i) => lbRowHtml(it, i + 1, it.userId === me)).join("")}`;
}

async function onLoadMore() {
  const btn = $("#lb-more");
  setBusy(btn, true, "Loading…");
  const res = await fetchMore({
    period: state.lb.period,
    sort: state.lb.sort,
    settings: state.settings,
    limit: 20,
    cursor: state.lb.cursor
  });
  setBusy(btn, false);
  if (res && res.items) {
    const start = state.lb.items.length + 1;
    state.lb.items = state.lb.items.concat(res.items);
    state.lb.cursor = res.cursor || null;
    paintLeaderboard();
    btn.hidden = !res.hasMore;
  }
}

/* ================================================================== */
/* Auth & profile                                                     */
/* ================================================================== */

function updateAuthUI(user) {
  const initial = $("#avatar-initial");
  const name = user?.displayName || getLocalProfile()?.displayName || "Guest player";
  const letter = (name || "?").trim().charAt(0).toUpperCase() || "?";
  if (initial) initial.textContent = user ? letter : "?";

  const pName = $("#profile-name");
  const pEmail = $("#profile-email");
  const signout = $("#btn-signout");
  const signin = $("#btn-signin-open");
  if (pName) pName.textContent = name;
  if (pEmail) pEmail.textContent = user ? (user.email || "Signed in") : "Not signed in — playing as guest";
  if (signout) signout.hidden = !user;
  if (signin) signin.hidden = !!user;

  const stats = getStats();
  const ps = $("#profile-stats");
  if (ps) {
    ps.innerHTML = `
      <div><strong>${stats.bestScore.toLocaleString("en-US")}</strong>Best score</div>
      <div><strong>${stats.gamesPlayed}</strong>Games</div>
      <div><strong>${stats.correct}</strong>Correct</div>
      <div><strong>${stats.bestStreak}</strong>Best streak</div>`;
  }
}

function wireAuthModal() {
  const form = $("#auth-form");
  const err = $("#auth-error");
  const nameField = $("#auth-name-field");
  const submit = $("#auth-submit");
  const sub = $("#auth-sub");

  $$(".auth-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      sfx.click();
      $$(".auth-tab").forEach((t) => t.classList.toggle("active", t === tab));
      state.authMode = tab.dataset.authTab;
      const isUp = state.authMode === "signup";
      nameField.hidden = !isUp;
      submit.textContent = isUp ? "Create account" : "Sign in";
      $("#auth-title").textContent = isUp ? "Create your player account" : "Save scores & compete";
      sub.textContent = isUp
        ? "Free, optional, and only used to save your scores."
        : "Optional — you can always play as a guest.";
      err.textContent = "";
    });
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    const email = $("#auth-email").value;
    const password = $("#auth-password").value;
    const displayName = $("#auth-name").value.trim();

    if (!IS_DEMO()) {
      setBusy(submit, true, state.authMode === "signup" ? "Creating…" : "Signing in…");
      try {
        if (state.authMode === "signup") {
          if (!displayName) { err.textContent = "Please enter a display name."; setBusy(submit, false); return; }
          await signUp(email, password, displayName);
          setLocalProfile({ displayName, guest: false });
          toast(`Welcome, ${displayName}! Your scores will now sync.`, "success");
        } else {
          const user = await signIn(email, password);
          setLocalProfile({ displayName: user.displayName || "Player", guest: false });
          toast("Signed in — welcome back!", "success");
        }
        closeModal("modal-auth");
        form.reset();
        renderPersonalStats();
      } catch (e2) {
        err.textContent = friendlyError(e2);
      } finally {
        setBusy(submit, false);
      }
    } else {
      // Demo mode: local profile only — be honest about it.
      if (!displayName) { err.textContent = "Enter a display name for your local profile."; return; }
      setLocalProfile({ displayName, guest: false });
      updateAuthUI(null);
      closeModal("modal-auth");
      toast("Saved locally (demo mode — Firebase not configured).", "info", 3600);
    }
  });
}

/* ================================================================== */
/* Events                                                             */
/* ================================================================== */

function wireEvents() {
  // Navigation
  document.addEventListener("click", (e) => {
    const nav = e.target.closest("[data-nav]");
    if (nav) {
      e.preventDefault();
      sfx.click();
      const dest = nav.dataset.nav;
      if (dest === "home") {
        state.session = state.view === "game" ? state.session : null;
        showView("home");
        // Refresh live content (stats, daily status, best scores) on every return.
        renderHome().catch(() => {});
        if (nav.hash) { setTimeout(() => $(nav.hash)?.scrollIntoView({ behavior: "smooth" }), 60); }
      }
      else if (dest === "daily") {
        showView("home");
        setTimeout(() => $("#daily-card")?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
      }
      else if (dest === "leaderboard") { showView("leaderboard"); renderLeaderboardView(); }
      else if (dest === "howto") { showView("howto"); renderScoringTable(); }
      return;
    }
    if (e.target.closest("[data-close]")) {
      const m = e.target.closest(".modal");
      if (m) closeModal(m);
    }
  });

  // Modal backdrop close
  $$(".modal").forEach((m) => {
    m.addEventListener("click", (e) => { if (e.target === m) closeModal(m); });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeAllModals();
  });

  // Mobile nav
  $("#btn-nav-toggle")?.addEventListener("click", () => {
    const nav = $("#main-nav");
    const open = nav.classList.toggle("open");
    $("#btn-nav-toggle").setAttribute("aria-expanded", String(open));
    sfx.click();
  });

  // Hero CTAs
  $("#btn-play-now")?.addEventListener("click", () => {
    sfx.click();
    $("#modes")?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  $("#btn-daily-hero")?.addEventListener("click", () => {
    sfx.click();
    $("#daily-card")?.scrollIntoView({ behavior: "smooth", block: "center" });
  });

  // Sound toggles
  const toggleSound = () => {
    const next = setSoundEnabled(!isSoundEnabled());
    document.body.classList.toggle("sound-on", next);
    updateSoundButtons();
    if (next) sfx.correct();
    toast(next ? "Sound on" : "Sound off", "info", 1400);
  };
  $("#btn-sound")?.addEventListener("click", toggleSound);
  $("#btn-game-sound")?.addEventListener("click", toggleSound);
  updateSoundButtons();

  // Game controls
  $("#guess-form")?.addEventListener("submit", onGuess);
  $("#guess-input")?.addEventListener("input", showGuessResults);
  $("#guess-input")?.addEventListener("keydown", onGuessKeydown);
  $("#guess-input")?.addEventListener("blur", () => setTimeout(hideGuessResults, 160));
  $("#guess-results")?.addEventListener("mousedown", (e) => {
    const li = e.target.closest(".guess-result");
    if (!li) return;
    e.preventDefault(); // keep focus in the input so the click survives
    selectGuessResult(Number(li.dataset.i));
  });
  $("#btn-hint")?.addEventListener("click", onHint);
  $("#btn-reveal")?.addEventListener("click", onRevealManual);
  $("#btn-skip")?.addEventListener("click", onSkip);
  $("#btn-next-q")?.addEventListener("click", onNext);
  $("#btn-exit-game")?.addEventListener("click", onExitGame);
  $("#btn-play-again")?.addEventListener("click", onPlayAgain);

  // Leaderboard controls
  $("#lb-periods")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-period]");
    if (!b) return;
    $$("#lb-periods .seg-btn").forEach((x) => x.classList.toggle("active", x === b));
    state.lb.period = b.dataset.period;
    renderLeaderboardView();
  });
  $("#lb-sorts")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-sort]");
    if (!b) return;
    $$("#lb-sorts .seg-btn").forEach((x) => x.classList.toggle("active", x === b));
    state.lb.sort = b.dataset.sort;
    renderLeaderboardView();
  });
  $("#lb-more")?.addEventListener("click", onLoadMore);

  // Profile / auth
  $("#btn-profile")?.addEventListener("click", () => { updateAuthUI(getCurrentUser()); openModal("modal-profile"); });
  $("#btn-signin-open")?.addEventListener("click", () => { closeModal("modal-profile"); openModal("modal-auth"); });
  $("#btn-signout")?.addEventListener("click", async () => {
    try {
      await signOut();
      setLocalProfile({ displayName: "Guest player", guest: true });
      updateAuthUI(null);
      closeModal("modal-profile");
      toast("Signed out.", "info");
    } catch (e) { toast(friendlyError(e), "error"); }
  });

  wireAuthModal();

  // Demo banner dismiss
  $("#demo-banner-x")?.addEventListener("click", () => { $("#demo-banner").hidden = true; });

  // Results share button fallback handled in renderResults
}

function updateSoundButtons() {
  const on = isSoundEnabled();
  document.body.classList.toggle("sound-on", on);
  [$("#btn-sound"), $("#btn-game-sound")].forEach((b) => {
    if (b) b.title = on ? "Sound on" : "Sound off";
  });
}

/* ================================================================== */
/* Go                                                                 */
/* ================================================================== */

boot().catch((err) => {
  console.error("[GTF] fatal:", err);
  const splash = $("#splash");
  if (splash) {
    splash.querySelector(".splash-inner").innerHTML = `
      <h1 class="splash-title">GUESS THE FOOTBALLER</h1>
      <p style="color:var(--muted);max-width:420px;margin:.8rem auto">Something went wrong while starting the game.
      Please refresh the page, or check your connection.</p>
      <p class="splash-credit">Crafted with passion by <strong>Fahmid Islam Fahad</strong></p>`;
    setTimeout(() => splash.classList.add("hide"), 4000);
  }
});
