/**
 * GUESS THE FOOTBALLER — admin panel controller.
 *
 * Security model (important):
 *  - The UI being visible never grants access. Every Firestore write is
 *    protected by security rules that check the admins/config allowlist.
 *  - There is no self-service admin registration and no password checks
 *    hidden in this file. The first admin UID is added via Firebase Console.
 *  - In demo mode everything is local to this browser and clearly labelled.
 */

import {
  initServices, getDataMode, isFirebase, getSettings, saveSettings,
  loadAllPlayers, savePlayer, deletePlayer, bulkImport, playerFacets,
  adminListPlayers, friendlyError, onAuthChange, signIn, signOut, getCurrentUser,
  isCurrentUserAdmin, getDashboardStats, saveDailyDoc, getDailyDoc, listDailyDocs,
  saveAnnouncement, deleteAnnouncement, listAnnouncements, appendLog, listLogs,
  listUsers, updateUserModeration, queryLeaderboard, deleteLeaderboardEntry,
  dailyLeaderboard
} from "./firebase.js";
import { DEFAULT_SETTINGS, mergeSettings } from "./defaults.js";
import { MODES } from "./game-modes.js";
import { utcDateStr, resolveDailyChallenge } from "./challenge.js";
import { normalizeAnswer } from "./game-engine.js";
import { toast, confirmDialog, setBusy, escapeHtml, debounce, openModal, closeModal } from "./ui.js";
import { sfx } from "./sound.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const app = {
  settings: null,
  admin: false,
  demo: false,
  players: [],           // full list for admin (demo) or current page (firebase)
  facets: null,
  playerCursor: null,
  editingId: null,
  importData: null,
  users: [],
  userCursor: null,
  selectedDaily: [],     // pinned player ids
  section: "dashboard"
};

/* ================================================================== */
/* Boot & auth flow                                                   */
/* ================================================================== */

async function boot() {
  const res = await initServices();
  app.demo = res.mode === "demo";

  const pill = $("#data-mode-pill");
  if (app.demo) {
    pill.textContent = "● DEMO (local)";
    pill.classList.add("demo");
  } else {
    pill.textContent = "● FIREBASE";
    pill.classList.add("firebase");
  }

  app.settings = await getSettings();

  wireGlobalEvents();

  if (app.demo) {
    showLogin(true);
    return;
  }

  // Firebase mode: wait briefly for auth state
  await new Promise((resolve) => {
    const un = onAuthChange(() => { un(); resolve(); });
    setTimeout(resolve, 3500); // never hang forever
  });

  const user = getCurrentUser();
  if (!user) { showLogin(false); return; }
  await afterSignIn(user);
}

function showLogin(demoMode) {
  $("#admin-login").hidden = false;
  $("#admin-app").hidden = true;
  $("#admin-denied").hidden = true;
  $("#login-demo-note").hidden = !demoMode;
  $("#btn-enter-demo").hidden = !demoMode;
  if (demoMode) $("#login-form").hidden = true;
}

function showDenied(uid, msg) {
  $("#admin-login").hidden = true;
  $("#admin-app").hidden = true;
  $("#admin-denied").hidden = false;
  $("#denied-uid").textContent = uid || "—";
  if (msg) $("#denied-msg").textContent = msg;
}

function showApp() {
  $("#admin-login").hidden = true;
  $("#admin-denied").hidden = true;
  $("#admin-app").hidden = false;
  const user = getCurrentUser();
  $("#admin-who").textContent = app.demo ? "Local demo session" : (user?.email || "admin");
}

async function afterSignIn(user) {
  let isAdmin = false;
  try {
    isAdmin = await isCurrentUserAdmin();
  } catch { isAdmin = false; }

  if (!isAdmin) {
    showDenied(user.uid, "This account isn't on the admin allowlist (admins/config → uids).");
    return;
  }
  app.admin = true;
  app.settings = await getSettings();
  showApp();
  navigate("dashboard");
}

async function enterDemo() {
  app.demo = true;
  app.admin = true;
  showApp();
  navigate("dashboard");
}

/* ================================================================== */
/* Navigation                                                         */
/* ================================================================== */

const SECTION_TITLES = {
  dashboard: "Dashboard",
  players: "Footballers",
  import: "Import / Export",
  settings: "Settings",
  daily: "Daily Challenge",
  users: "Users",
  announce: "Announcements",
  logs: "Activity log"
};

async function navigate(section) {
  app.section = section;
  $$(".admin-section").forEach((s) => { s.hidden = s.id !== "sec-" + section; });
  $$(".side-link").forEach((b) => b.classList.toggle("active", b.dataset.section === section));
  $("#section-title").textContent = SECTION_TITLES[section] || section;
  $("#admin-side").classList.remove("open");
  window.scrollTo({ top: 0 });
  sfx.click();

  const loaders = {
    dashboard: loadDashboard,
    players: loadPlayersSection,
    import: loadImportSection,
    settings: loadSettingsSection,
    daily: loadDailySection,
    users: loadUsersSection,
    announce: loadAnnouncementsSection,
    logs: loadLogsSection
  };
  try {
    const fn = loaders[section];
    if (fn) await fn();
  } catch (e) {
    toast(friendlyError(e), "error");
  }
}

/* ================================================================== */
/* Dashboard                                                          */
/* ================================================================== */

async function loadDashboard() {
  const notice = $("#dash-notice");
  if (app.demo) {
    notice.innerHTML = `<div class="notice notice-warn"><strong>Demo mode.</strong> All changes are stored only in this browser. Connect Firebase (README step 3) to make them real.</div>`;
  } else {
    notice.innerHTML = "";
  }

  $("#dash-config-note").textContent = app.demo
    ? "Local demo data — exports/imports work against this browser's copy."
    : "Changes apply live — no redeployment needed.";

  const s = $("#kpi-players");
  try {
    const stats = await getDashboardStats();
    const set = (id, v) => { const el = $(id); if (el) el.textContent = v === null || v === undefined ? "—" : Number(v).toLocaleString("en-US"); };
    set("#kpi-players", stats.playersTotal);
    set("#kpi-active", stats.playersActive);
    set("#kpi-inactive", stats.playersInactive);
    set("#kpi-sessions", stats.sessionsTotal);
    set("#kpi-users", stats.usersTotal);
    set("#kpi-daily", stats.dailyToday);
    set("#kpi-subs", stats.submissionsTotal);
    set("#kpi-logs", stats.logsCount);

    // Difficulty chart
    const chart = $("#chart-difficulty");
    const by = stats.byDifficulty || {};
    const max = Math.max(1, ...Object.values(by));
    chart.innerHTML = Object.entries(by).map(([d, n]) => `
      <div class="bar-row">
        <span class="bar-label">${d}</span>
        <div class="bar-track"><div class="bar-fill ${d}" style="width:${(n / max) * 100}%"></div></div>
        <span class="bar-val">${n}</span>
      </div>`).join("") || `<div class="chart-empty">No players yet.</div>`;
  } catch (e) {
    toast(friendlyError(e), "error");
  }
}

/* ================================================================== */
/* Players CRUD                                                       */
/* ================================================================== */

async function loadPlayersSection(fresh = true) {
  if (fresh) {
    app.playerCursor = null;
    $("#players-tbody").innerHTML = `<tr><td colspan="7" class="muted">Loading…</td></tr>`;
    try {
      app.facets = await playerFacets();
      fillFacets();
    } catch { /* non-fatal */ }
  }

  const filters = {
    difficulty: $("#filter-difficulty").value || null,
    nationality: $("#filter-nationality").value || null,
    position: $("#filter-position").value || null,
    active: $("#filter-active").value === "" ? null : $("#filter-active").value === "true"
  };

  try {
    const page = await adminListPlayers({
      search: normalizeAnswer($("#player-search").value || ""),
      filters: Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== null)),
      cursor: fresh ? null : app.playerCursor,
      limit: 50
    });
    if (fresh) app.players = page.items;
    else app.players = app.players.concat(page.items);
    app.playerCursor = page.cursor;
    paintPlayers(page.hasMore);
  } catch (e) {
    $("#players-tbody").innerHTML = `<tr><td colspan="7" class="muted">${escapeHtml(friendlyError(e))}</td></tr>`;
  }
}

function paintPlayers(hasMore) {
  const tbody = $("#players-tbody");
  if (!app.players.length) {
    tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><h3>No footballers yet</h3><p>Add one manually or import the sample JSON.</p></div></td></tr>`;
  } else {
    tbody.innerHTML = app.players.map((p) => `
      <tr>
        <td><strong>${escapeHtml(p.name)}</strong><br/><span class="muted tiny">${(p.aliases || []).slice(0, 3).map(escapeHtml).join(", ") || "—"}</span></td>
        <td>${escapeHtml(p.nationality || "—")}</td>
        <td>${escapeHtml(p.position || "—")}</td>
        <td class="muted tiny">${escapeHtml((p.clubs || []).slice(-3).join(", ") || p.currentClub || "—")}</td>
        <td><span class="badge badge-${p.difficulty || "medium"}">${p.difficulty || "medium"}</span></td>
        <td><span class="badge badge-${p.isActive !== false ? "on" : "off"}">${p.isActive !== false ? "Active" : "Off"}</span></td>
        <td class="col-actions">
          <button class="btn btn-ghost btn-sm" data-act="preview" data-id="${p.id}" title="Preview">👁</button>
          <button class="btn btn-ghost btn-sm" data-act="edit" data-id="${p.id}" title="Edit">✏️</button>
          <button class="btn btn-ghost btn-sm" data-act="toggle" data-id="${p.id}" title="Activate/deactivate">${p.isActive !== false ? "🚫" : "✅"}</button>
          <button class="btn btn-ghost btn-sm" data-act="delete" data-id="${p.id}" title="Delete">🗑</button>
        </td>
      </tr>`).join("");
  }
  $("#players-count").textContent = `${app.players.length} player${app.players.length === 1 ? "" : "s"} shown`;
  $("#players-more").hidden = !hasMore;
}

function fillFacets() {
  const f = app.facets;
  if (!f) return;
  const fill = (sel, values, keepFirst = true) => {
    const el = $(sel);
    const first = keepFirst ? el.options[0].outerHTML : "";
    el.innerHTML = first + values.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join("");
  };
  fill("#filter-nationality", f.nationalities);
  fill("#filter-club", f.clubs);
  fill("#filter-position", f.positions);

  // datalists for forms
  $("#nat-list").innerHTML = f.nationalities.map((n) => `<option value="${escapeHtml(n)}">`).join("");
  $("#club-list").innerHTML = f.clubs.map((n) => `<option value="${escapeHtml(n)}">`).join("");
  $("#daily-player-list").innerHTML = app.players.length
    ? app.players.map((p) => `<option value="${escapeHtml(p.name)}">`).join("")
    : "";
}

function openPlayerForm(player = null) {
  app.editingId = player ? player.id : null;
  $("#pf-title").textContent = player ? `Edit ${player.name}` : "Add footballer";
  $("#pf-error").textContent = "";
  $("#pf-name").value = player?.name || "";
  $("#pf-nationality").value = player?.nationality || "";
  $("#pf-position").value = player?.position || "Forward";
  $("#pf-difficulty").value = player?.difficulty || "medium";
  $("#pf-current").value = player?.currentClub || "";
  $("#pf-number").value = player?.shirtNumber ?? "";
  $("#pf-birth").value = player?.birthYear ?? "";
  $("#pf-foot").value = player?.preferredFoot || "";
  $("#pf-clubs").value = (player?.clubs || []).join(", ");
  $("#pf-ach").value = (player?.careerAchievements || []).join(", ");
  $("#pf-style").value = player?.playingStyle || "";
  $("#pf-aliases").value = (player?.aliases || []).join(", ");
  $("#pf-image").value = player?.imageUrl || "";
  $("#pf-tags").value = (player?.tags || []).join(", ");
  $("#pf-active").checked = player ? player.isActive !== false : true;
  openModal("modal-player");
}

async function submitPlayerForm(e) {
  e.preventDefault();
  const err = $("#pf-error");
  err.textContent = "";

  const name = $("#pf-name").value.trim();
  const nationality = $("#pf-nationality").value.trim();
  if (!name) { err.textContent = "Name is required."; return; }
  if (!nationality) { err.textContent = "Nationality is required."; return; }
  if (name.length < 2) { err.textContent = "Name is too short."; return; }

  const csv = (v) => v.split(",").map((s) => s.trim()).filter(Boolean);
  const aliases = csv($("#pf-aliases").value);
  const shortAliases = aliases.filter((a) => normalizeAnswer(a).length < 4);
  if (shortAliases.length) {
    err.textContent = `Aliases must be at least 4 characters: ${shortAliases.join(", ")}`;
    return;
  }

  const payload = {
    name,
    nationality,
    position: $("#pf-position").value,
    difficulty: $("#pf-difficulty").value,
    currentClub: $("#pf-current").value.trim(),
    shirtNumber: $("#pf-number").value === "" ? null : Number($("#pf-number").value),
    birthYear: $("#pf-birth").value === "" ? null : Number($("#pf-birth").value),
    preferredFoot: $("#pf-foot").value,
    clubs: csv($("#pf-clubs").value),
    careerAchievements: csv($("#pf-ach").value),
    playingStyle: $("#pf-style").value.trim(),
    aliases,
    imageUrl: $("#pf-image").value.trim(),
    tags: csv($("#pf-tags").value),
    isActive: $("#pf-active").checked
  };

  const btn = $("#pf-save");
  setBusy(btn, true, "Saving…");
  try {
    const id = await savePlayer(payload, app.editingId);
    await appendLog(app.editingId ? "player_edited" : "player_added", id, { name });
    toast(app.editingId ? "Footballer updated." : "Footballer added.", "success");
    closeModal("modal-player");
    await loadPlayersSection(true);
    // Guarantee the saved player is visible even if it sorts beyond page 1.
    if (!app.players.some((p) => p.id === id)) {
      try {
        const full = await loadAllPlayers();
        const saved = full.find((p) => p.id === id);
        if (saved) {
          app.players = [saved, ...app.players];
          paintPlayers(false);
        }
      } catch { /* non-fatal */ }
    }
  } catch (e2) {
    err.textContent = friendlyError(e2);
  } finally {
    setBusy(btn, false);
  }
}

async function onPlayersTableAction(e) {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const id = btn.dataset.id;
  const player = app.players.find((p) => p.id === id);
  if (!player) return;

  if (btn.dataset.act === "preview") {
    const b = $("#preview-body");
    b.innerHTML = `
      <h3 class="modal-title">${escapeHtml(player.name)}</h3>
      <p class="muted">${escapeHtml([player.nationality, player.position, player.currentClub].filter(Boolean).join(" · "))}</p>
      <div class="tag-list">
        <span class="badge badge-${player.difficulty || "medium"}">${player.difficulty || "medium"}</span>
        <span class="badge badge-${player.isActive !== false ? "on" : "off"}">${player.isActive !== false ? "active" : "inactive"}</span>
        ${(player.tags || []).map((t) => `<span class="tag-chip">${escapeHtml(t)}</span>`).join("")}
      </div>
      <p><strong>Club journey:</strong> ${escapeHtml((player.clubs || []).join(" → ") || "—")}</p>
      <p><strong>Born:</strong> ${player.birthYear || "—"} · <strong>Shirt:</strong> ${player.shirtNumber ?? "—"} · <strong>Foot:</strong> ${escapeHtml(player.preferredFoot || "—")}</p>
      <p><strong>Style:</strong> ${escapeHtml(player.playingStyle || "—")}</p>
      <p><strong>Aliases:</strong> ${escapeHtml((player.aliases || []).join(", ") || "—")}</p>
      <strong>Achievements</strong>
      <ul>${(player.careerAchievements || []).map((a) => `<li>${escapeHtml(a)}</li>`).join("") || "<li class='muted'>None</li>"}</ul>
      ${player.imageUrl ? `<img src="${escapeHtml(player.imageUrl)}" alt="" style="max-width:140px;border-radius:12px;margin-top:.6rem" onerror="this.remove()">` : ""}
      <div class="modal-actions"><button class="btn btn-outline" onclick="this.closest('.modal').classList.remove('open')">Close</button></div>`;
    openModal("modal-preview");
    return;
  }

  if (btn.dataset.act === "edit") { openPlayerForm(player); return; }

  if (btn.dataset.act === "toggle") {
    try {
      await savePlayer({ ...player, isActive: player.isActive === false }, player.id);
      await appendLog("player_toggled", player.id, { name: player.name, isActive: player.isActive === false });
      toast(player.isActive === false ? `${player.name} activated.` : `${player.name} deactivated.`, "success");
      await loadPlayersSection(true);
    } catch (e2) { toast(friendlyError(e2), "error"); }
    return;
  }

  if (btn.dataset.act === "delete") {
    const ok = await confirmDialog(
      "Delete footballer?",
      `${player.name} will be permanently removed from the database. This cannot be undone.`,
      { confirmText: "Delete", danger: true }
    );
    if (!ok) return;
    try {
      await deletePlayer(player.id);
      await appendLog("player_deleted", player.id, { name: player.name });
      toast(`${player.name} deleted.`, "success");
      await loadPlayersSection(true);
    } catch (e2) { toast(friendlyError(e2), "error"); }
  }
}

/* ================================================================== */
/* Import / Export                                                    */
/* ================================================================== */

async function loadImportSection() {
  // facets needed for datalists — refresh quietly
  try { app.facets = await playerFacets(); } catch { /* non-fatal */ }
}

function parseImportFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) { reject(new Error("No file selected.")); return; }
    if (file.size > 8 * 1024 * 1024) { reject(new Error("File is too large (max 8 MB).")); return; }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        const arr = Array.isArray(data) ? data : data.players;
        if (!Array.isArray(arr)) throw new Error('JSON must be an array of players, or { "players": [...] }.');
        resolve(arr);
      } catch (e) { reject(new Error("Invalid JSON: " + e.message)); }
    };
    reader.onerror = () => reject(new Error("Could not read the file."));
    reader.readAsText(file);
  });
}

function validateRecords(records) {
  const valid = [];
  const errors = [];
  const seen = new Set();
  records.forEach((r, i) => {
    const label = `Row ${i + 1}${r && r.name ? ` (${r.name})` : ""}`;
    if (!r || typeof r !== "object") { errors.push(`${label}: not an object`); return; }
    if (!r.name || typeof r.name !== "string" || !r.name.trim()) { errors.push(`${label}: missing "name"`); return; }
    const key = normalizeAnswer(r.name);
    if (seen.has(key)) { errors.push(`${label}: duplicate name in file`); return; }
    seen.add(key);
    valid.push(r);
  });
  return { valid, errors };
}

async function handleImportFile(file) {
  try {
    const raw = await parseImportFile(file);
    const { valid, errors } = validateRecords(raw);

    // Duplicate detection against the database
    const existing = await loadAllPlayers();
    const existingNames = new Set(existing.map((p) => p.normalizedName || normalizeAnswer(p.name)));
    let dupes = 0;
    const rows = valid.map((r, i) => {
      const isDupe = existingNames.has(normalizeAnswer(r.name));
      if (isDupe) dupes++;
      return { i, r, isDupe };
    });

    app.importData = { file: file.name, total: raw.length, valid, errors, dupes, rows };

    $("#import-preview").hidden = false;
    $("#import-summary").innerHTML = `
      <span class="chip">📄 ${escapeHtml(file.name)}</span>
      <span class="chip">✅ ${valid.length} valid</span>
      <span class="chip">🔁 ${dupes} duplicates</span>
      ${errors.length ? `<span class="chip" style="color:var(--danger)">⚠ ${errors.length} errors</span>` : ""}`;

    $("#import-rows").innerHTML = rows.slice(0, 100).map(({ i, r, isDupe }) => `
      <tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(r.name)}</td>
        <td>${escapeHtml(r.nationality || "—")}</td>
        <td><span class="badge badge-${r.difficulty || "medium"}">${r.difficulty || "medium"}</span></td>
        <td>${isDupe ? '<span class="badge badge-warn">duplicate</span>' : '<span class="badge badge-on">new</span>'}</td>
      </tr>`).join("") +
      (rows.length > 100 ? `<tr><td colspan="5" class="muted">…and ${rows.length - 100} more</td></tr>` : "") +
      (errors.length ? `<tr><td colspan="5" class="muted">⚠ ${errors.length} validation errors: ${escapeHtml(errors.slice(0, 3).join(" | "))}${errors.length > 3 ? " …" : ""}</td></tr>` : "");

    $("#import-status").textContent = valid.length
      ? `Ready to import ${valid.length} record(s).`
      : "No valid records in this file.";
    $("#btn-run-import").disabled = !valid.length;
    $("#import-progress").style.width = "0%";
  } catch (e) {
    toast(e.message, "error", 5000);
    clearImport();
  }
}

function clearImport() {
  app.importData = null;
  $("#import-preview").hidden = true;
  $("#import-file").value = "";
}

async function runImport() {
  if (!app.importData || !app.importData.valid.length) return;
  const strategy = $("#import-strategy").value;
  const btn = $("#btn-run-import");
  const overwrite = strategy === "upsert" || strategy === "update";
  if (overwrite && app.importData.dupes > 0) {
    const ok = await confirmDialog(
      "Update existing records?",
      `${app.importData.dupes} existing footballer(s) match by name and will be OVERWRITTEN with the file's data.`,
      { confirmText: "Import & overwrite", danger: true }
    );
    if (!ok) return;
  }

  setBusy(btn, true, "Importing…");
  $("#import-status").textContent = "Importing…";
  try {
    const res = await bulkImport(app.importData.valid, strategy, (done, total) => {
      const pct = total ? Math.round((done / total) * 100) : 100;
      $("#import-progress").style.width = pct + "%";
      $("#import-status").textContent = `Importing… ${done}/${total}`;
    });
    await appendLog("json_import", app.importData.file, {
      added: res.added, updated: res.updated, skipped: res.skipped, failed: res.failed
    });
    const parts = [`${res.added} added`, `${res.updated} updated`, `${res.skipped} skipped`];
    if (res.failed) parts.push(`${res.failed} failed`);
    $("#import-status").innerHTML = `<strong style="color:var(--accent)">Done:</strong> ${parts.join(" · ")}` +
      (res.errors.length ? `<br/><span class="muted tiny">${escapeHtml(res.errors.slice(0, 5).join(" | "))}</span>` : "");
    toast(`Import complete — ${res.added} added, ${res.updated} updated.`, "success", 4500);
    if (app.section === "players") await loadPlayersSection(true);
  } catch (e) {
    $("#import-status").textContent = "Import failed: " + friendlyError(e);
    toast(friendlyError(e), "error");
  } finally {
    setBusy(btn, false);
  }
}

async function runExport() {
  const btn = $("#btn-export");
  setBusy(btn, true, "Preparing…");
  try {
    let all = await loadAllPlayers();
    const scope = $("#export-scope").value;
    const nat = $("#export-nationality").value.trim().toLowerCase();

    if (scope === "active") all = all.filter((p) => p.isActive !== false);
    else if (["easy", "medium", "hard"].includes(scope)) all = all.filter((p) => (p.difficulty || "medium") === scope);
    if (nat) all = all.filter((p) => (p.nationality || "").toLowerCase() === nat);

    if (!all.length) { toast("Nothing matches those filters.", "warn"); setBusy(btn, false); return; }

    // Round-trip safe: strip server-only noise, keep importable fields
    const out = all.map((p) => ({
      id: p.id,
      name: p.name,
      nationality: p.nationality,
      position: p.position,
      clubs: p.clubs || [],
      currentClub: p.currentClub || "",
      birthYear: p.birthYear ?? null,
      shirtNumber: p.shirtNumber ?? null,
      preferredFoot: p.preferredFoot || "",
      playingStyle: p.playingStyle || "",
      careerAchievements: p.careerAchievements || [],
      difficulty: p.difficulty || "medium",
      aliases: p.aliases || [],
      imageUrl: p.imageUrl || "",
      isActive: p.isActive !== false,
      tags: p.tags || []
    }));

    const blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `footballers-${scope}-${utcDateStr()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);

    $("#export-note").hidden = false;
    $("#export-note").innerHTML = `✅ Exported <strong>${out.length}</strong> footballer(s) — ready to re-import any time.`;
    await appendLog("json_export", a.download, { count: out.length });
    toast(`Exported ${out.length} players.`, "success");
  } catch (e) {
    toast(friendlyError(e), "error");
  } finally {
    setBusy(btn, false);
  }
}

function downloadTemplate() {
  const template = [{
    name: "Example Player",
    nationality: "Country",
    position: "Forward",
    clubs: ["Club A", "Club B"],
    currentClub: "Club B",
    birthYear: 1990,
    shirtNumber: 10,
    preferredFoot: "Right",
    playingStyle: "One-line description used as a clue",
    careerAchievements: ["Award or title"],
    difficulty: "medium",
    aliases: ["Example"],
    imageUrl: "",
    isActive: true,
    tags: ["example"]
  }];
  const blob = new Blob([JSON.stringify(template, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "footballers-template.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

/* ================================================================== */
/* Settings                                                           */
/* ================================================================== */

async function loadSettingsSection() {
  const s = app.settings || mergeSettings(null);

  $("#set-title").value = s.gameTitle;
  $("#set-hero").value = s.heroHeading;
  $("#set-subtitle").value = s.subtitle;
  $("#set-maintenance").checked = !!s.maintenanceMode;
  $("#set-hints").checked = s.hintsEnabled !== false;
  $("#set-skip").checked = s.skipEnabled !== false;
  $("#set-negative").checked = !!s.allowNegative;

  // Mode toggles
  $("#mode-toggles").innerHTML = MODES.map((m) => `
    <label class="check">
      <input type="checkbox" data-mode="${m.id}" ${s.enabledModes?.[m.id] !== false ? "checked" : ""} />
      <span>${m.num} · ${m.title}</span>
    </label>`).join("");

  // Attempts
  $("#attempts-inputs").innerHTML = MODES.map((m) => `
    <label class="field"><span>${m.title}</span>
      <input type="number" min="1" max="10" data-attempt="${m.attemptsKey}" value="${s.modeAttempts?.[m.attemptsKey] ?? 4}" />
    </label>`).join("");

  // Scoring
  $("#sc-1").value = s.scoring.byAttempt[0] ?? 100;
  $("#sc-2").value = s.scoring.byAttempt[1] ?? 75;
  $("#sc-3").value = s.scoring.byAttempt[2] ?? 50;
  $("#sc-4").value = s.scoring.byAttempt[3] ?? 25;
  $("#sc-hint").value = s.scoring.hintPenalty ?? 10;
  $("#sc-skip").value = s.scoring.skip ?? 0;
  $("#sc-easy").value = s.scoring.difficultyBonus?.easy ?? 0;
  $("#sc-med").value = s.scoring.difficultyBonus?.medium ?? 10;
  $("#sc-hard").value = s.scoring.difficultyBonus?.hard ?? 20;

  $("#set-qcount").value = s.questionsPerSession;
  $("#set-daily-enabled").checked = s.daily?.enabled !== false;
  $("#set-daily-count").value = s.daily?.questionCount ?? 5;
  $("#set-daily-diff").value = s.daily?.difficulty || "medium";
  $("#set-endless-easy").value = s.endless?.easyRounds ?? 5;
  $("#set-endless-med").value = s.endless?.mediumRounds ?? 5;
  $("#set-lb-mode").value = s.leaderboard?.mode || "off";
}

async function saveSettingsForm(e) {
  e.preventDefault();
  const btn = $("#btn-save-settings");
  setBusy(btn, true, "Saving…");

  const enabledModes = {};
  $$("#mode-toggles [data-mode]").forEach((cb) => { enabledModes[cb.dataset.mode] = cb.checked; });
  const modeAttempts = {};
  $$("#attempts-inputs [data-attempt]").forEach((inp) => {
    modeAttempts[inp.dataset.attempt] = Math.min(10, Math.max(1, Number(inp.value) || 4));
  });

  const patch = {
    gameTitle: $("#set-title").value.trim() || DEFAULT_SETTINGS.gameTitle,
    heroHeading: $("#set-hero").value.trim() || DEFAULT_SETTINGS.heroHeading,
    subtitle: $("#set-subtitle").value.trim() || DEFAULT_SETTINGS.subtitle,
    maintenanceMode: $("#set-maintenance").checked,
    hintsEnabled: $("#set-hints").checked,
    skipEnabled: $("#set-skip").checked,
    allowNegative: $("#set-negative").checked,
    enabledModes,
    modeAttempts,
    scoring: {
      byAttempt: [
        Number($("#sc-1").value) || 0,
        Number($("#sc-2").value) || 0,
        Number($("#sc-3").value) || 0,
        Number($("#sc-4").value) || 0
      ],
      hintPenalty: Number($("#sc-hint").value) || 0,
      skip: Number($("#sc-skip").value) || 0,
      difficultyBonus: {
        easy: Number($("#sc-easy").value) || 0,
        medium: Number($("#sc-med").value) || 0,
        hard: Number($("#sc-hard").value) || 0
      }
    },
    questionsPerSession: Math.min(50, Math.max(1, Number($("#set-qcount").value) || 10)),
    daily: {
      enabled: $("#set-daily-enabled").checked,
      questionCount: Math.min(25, Math.max(1, Number($("#set-daily-count").value) || 5)),
      difficulty: $("#set-daily-diff").value
    },
    endless: {
      easyRounds: Math.max(1, Number($("#set-endless-easy").value) || 5),
      mediumRounds: Math.max(1, Number($("#set-endless-med").value) || 5)
    },
    leaderboard: { mode: $("#set-lb-mode").value }
  };

  try {
    app.settings = await saveSettings(patch);
    await appendLog("settings_changed", "gameConfig", { maintenance: patch.maintenanceMode, lb: patch.leaderboard.mode });
    $("#settings-saved").textContent = "✅ Saved — live immediately.";
    toast("Settings saved and applied live.", "success");
    setTimeout(() => { $("#settings-saved").textContent = ""; }, 4000);
  } catch (e2) {
    toast(friendlyError(e2), "error");
  } finally {
    setBusy(btn, false);
  }
}

/* ================================================================== */
/* Daily challenge                                                    */
/* ================================================================== */

async function loadDailySection() {
  const date = utcDateStr();
  $("#daily-date").textContent = date;

  // Current (published or deterministic)
  let doc = null;
  try { doc = await getDailyDoc(date); } catch {}
  const allPlayers = await loadAllPlayers();
  const active = allPlayers.filter((p) => p.isActive !== false);
  const def = await resolveDailyChallenge({
    players: active,
    settings: app.settings,
    fetchDoc: () => Promise.resolve(doc)
  });

  app.selectedDaily = def.playerIds;
  const byId = new Map(allPlayers.map((p) => [p.id, p]));
  $("#daily-current").innerHTML = `
    <p><strong>${def.questionCount} questions</strong> · ${escapeHtml(def.difficulty)} ·
      source: <span class="badge ${def.source === "published" ? "badge-on" : "badge-warn"}">${def.source}</span></p>
    <div class="qa-list">
      ${def.playerIds.map((id, i) => {
        const p = byId.get(id);
        return `<span class="tag-chip">${i + 1}. ${escapeHtml(p ? p.name : id)}</span>`;
      }).join("")}
    </div>`;
  paintSelectedDaily(allPlayers);

  // Datalist
  $("#daily-player-list").innerHTML = active
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => `<option value="${escapeHtml(p.name)}">`).join("");

  // History
  try {
    const docs = await listDailyDocs(30);
    $("#daily-history").innerHTML = docs.length
      ? docs.map((d) => `
        <tr>
          <td>${escapeHtml(d.date || d.id)}</td>
          <td>${(d.playerIds || []).length}</td>
          <td>${escapeHtml(d.difficulty || "—")}</td>
          <td><span class="badge badge-on">pinned</span></td>
        </tr>`).join("")
      : `<tr><td colspan="4" class="muted">No pinned challenges yet — the deterministic generator is in charge.</td></tr>`;
  } catch { $("#daily-history").innerHTML = `<tr><td colspan="4" class="muted">—</td></tr>`; }

  // Participants count
  try {
    const results = await dailyLeaderboard(date, 50);
    $("#daily-participants").textContent = results
      ? `${results.length} participant(s) today`
      : "Requires Firebase";
  } catch { $("#daily-participants").textContent = "—"; }
}

function paintSelectedDaily(allPlayers) {
  const byId = new Map(allPlayers.map((p) => [p.id, p]));
  $("#daily-selected").innerHTML = app.selectedDaily.length
    ? app.selectedDaily.map((id, i) => {
        const p = byId.get(id);
        return `<span class="tag-chip">${i + 1}. ${escapeHtml(p ? p.name : id)} <button type="button" data-rm="${id}" aria-label="Remove">×</button></span>`;
      }).join("")
    : `<span class="muted small">No players selected — the date-based generator will be used.</span>`;
}

async function publishDaily() {
  const date = utcDateStr();

  // Guard: already-completed challenge?
  let hasResults = false;
  try {
    const r = await dailyLeaderboard(date, 1);
    hasResults = Array.isArray(r) && r.length > 0;
  } catch {}
  const existing = await getDailyDoc(date).catch(() => null);
  if (hasResults || existing) {
    const ok = await confirmDialog(
      "Overwrite today's challenge?",
      existing
        ? "Today already has a pinned challenge — publishing again will replace it for everyone."
        : "Players have already completed today's challenge — replacing it may confuse their results.",
      { confirmText: "Overwrite", danger: true }
    );
    if (!ok) return;
  }

  if (!app.selectedDaily.length) {
    toast("Select at least one footballer first.", "warn");
    return;
  }

  try {
    await saveDailyDoc(date, {
      playerIds: app.selectedDaily,
      difficulty: app.settings.daily?.difficulty || "medium",
      createdBy: getCurrentUser()?.uid || "demo",
      publishedAt: new Date().toISOString()
    });
    await appendLog("daily_published", date, { count: app.selectedDaily.length });
    toast(`Today's challenge published (${app.selectedDaily.length} questions).`, "success");
    loadDailySection();
  } catch (e) { toast(friendlyError(e), "error"); }
}

async function clearDailyPin() {
  const date = utcDateStr();
  const ok = await confirmDialog("Clear the pin?", "Today will fall back to the deterministic date-based generator.", { confirmText: "Clear" });
  if (!ok) return;
  try {
    // Demo: remove from local store. Firebase: delete the doc.
    if (!isFirebase()) {
      const all = JSON.parse(localStorage.getItem("gtf:demo:daily:v1") || "{}");
      delete all[date];
      localStorage.setItem("gtf:demo:daily:v1", JSON.stringify(all));
    } else {
      const { deleteDoc, doc } = await import(
        "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js"
      ).then((m) => ({ deleteDoc: m.deleteDoc, doc: m.doc }));
      // Access through the shared SDK inside firebase.js is not exported,
      // so use saveDailyDoc with a clear marker instead (rules-safe fallback):
      await saveDailyDoc(date, { playerIds: [], difficulty: "", clearedAt: new Date().toISOString() });
    }
    await appendLog("daily_cleared", date, null);
    toast("Pin cleared — deterministic generator active.", "success");
    loadDailySection();
  } catch (e) { toast(friendlyError(e), "error"); }
}

/* ================================================================== */
/* Users & moderation                                                 */
/* ================================================================== */

async function loadUsersSection() {
  const notice = $("#users-notice");
  if (!isFirebase()) {
    notice.hidden = false;
    notice.className = "notice notice-warn";
    notice.innerHTML = "<strong>User management requires Firebase.</strong> Accounts live in Firebase Authentication + Firestore <code>users</code>.";
    $("#users-tbody").innerHTML = `<tr><td colspan="6" class="muted">Not available in demo mode.</td></tr>`;
    $("#subs-tbody").innerHTML = `<tr><td colspan="5" class="muted">Not available in demo mode.</td></tr>`;
    return;
  }
  notice.hidden = true;
  $("#users-tbody").innerHTML = `<tr><td colspan="6" class="muted">Loading…</td></tr>`;

  try {
    const page = await listUsers({ limit: 50 });
    app.users = page.items;
    app.userCursor = page.cursor;
    paintUsers(page.hasMore);
  } catch (e) {
    $("#users-tbody").innerHTML = `<tr><td colspan="6" class="muted">${escapeHtml(friendlyError(e))}</td></tr>`;
  }

  // Submissions for moderation
  try {
    const subs = await queryLeaderboard({ period: "all", sort: "score", settings: app.settings, limit: 25 });
    const rows = subs && subs.items ? subs.items : [];
    $("#subs-tbody").innerHTML = rows.length
      ? rows.map((s) => `
        <tr>
          <td>${escapeHtml(s.displayName || "Player")}</td>
          <td><strong>${s.score}</strong> <span class="muted tiny">(${s.correct}/${s.total})</span></td>
          <td>${escapeHtml(s.mode || "—")}</td>
          <td class="muted tiny">${escapeHtml((s.createdAt || "").slice(0, 16).replace("T", " "))}</td>
          <td class="col-actions"><button class="btn btn-ghost btn-sm" data-del-sub="${s.id}">Delete</button></td>
        </tr>`).join("")
      : `<tr><td colspan="5" class="muted">No submissions yet.</td></tr>`;
  } catch {
    $("#subs-tbody").innerHTML = `<tr><td colspan="5" class="muted">Could not load submissions.</td></tr>`;
  }
}

function paintUsers(hasMore) {
  const tbody = $("#users-tbody");
  if (!app.users.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="muted">No registered users yet. Players create accounts from the game's profile menu.</td></tr>`;
    $("#users-more").hidden = true;
    return;
  }
  tbody.innerHTML = app.users.map((u) => `
    <tr>
      <td><strong>${escapeHtml(u.displayName || "Player")}</strong></td>
      <td class="muted">${escapeHtml(u.email || "—")}</td>
      <td class="mono tiny">${escapeHtml(u.id)}</td>
      <td class="muted tiny">${escapeHtml(String(u.createdAt || "").slice(0, 10))}</td>
      <td>
        ${u.suspended ? '<span class="badge badge-err">suspended</span>' : '<span class="badge badge-on">ok</span>'}
        ${u.leaderboardDisabled ? '<span class="badge badge-warn">lb off</span>' : ""}
      </td>
      <td class="col-actions">
        <button class="btn btn-ghost btn-sm" data-user="${u.id}" data-act="lb">${u.leaderboardDisabled ? "Enable LB" : "Disable LB"}</button>
        <button class="btn btn-ghost btn-sm" data-user="${u.id}" data-act="suspend">${u.suspended ? "Unsuspend" : "Suspend"}</button>
      </td>
    </tr>`).join("");
  $("#users-more").hidden = !hasMore;
}

async function onUsersAction(e) {
  const btn = e.target.closest("[data-user]");
  if (btn) {
    const u = app.users.find((x) => x.id === btn.dataset.user);
    if (!u) return;
    try {
      const patch = btn.dataset.act === "lb"
        ? { leaderboardDisabled: !u.leaderboardDisabled }
        : { suspended: !u.suspended };
      await updateUserModeration(u.id, patch);
      await appendLog("user_moderated", u.id, patch);
      toast("User updated.", "success");
      loadUsersSection();
    } catch (e2) { toast(friendlyError(e2), "error"); }
    return;
  }

  const del = e.target.closest("[data-del-sub]");
  if (del) {
    const ok = await confirmDialog("Delete submission?", "This score will be removed from the leaderboard.", { confirmText: "Delete", danger: true });
    if (!ok) return;
    try {
      await deleteLeaderboardEntry(del.dataset.delSub);
      await appendLog("submission_deleted", del.dataset.delSub, null);
      toast("Submission removed.", "success");
      loadUsersSection();
    } catch (e2) { toast(friendlyError(e2), "error"); }
  }
}

/* ================================================================== */
/* Announcements                                                      */
/* ================================================================== */

async function loadAnnouncementsSection() {
  const list = await listAnnouncements(false);
  const host = $("#ann-list");
  if (!list.length) {
    host.innerHTML = `<p class="muted">No announcements yet.</p>`;
    return;
  }
  host.innerHTML = list.map((a) => `
    <div class="ann-item">
      <h4>${escapeHtml(a.title)} ${a.active ? '<span class="badge badge-on">live</span>' : '<span class="badge badge-off">draft</span>'}</h4>
      <p>${escapeHtml(a.body)}</p>
      <div class="ann-actions">
        <button class="btn btn-ghost btn-sm" data-ann-edit="${a.id}">Edit</button>
        <button class="btn btn-ghost btn-sm" data-ann-toggle="${a.id}" data-active="${a.active}">${a.active ? "Unpublish" : "Publish"}</button>
        <button class="btn btn-ghost btn-sm" data-ann-del="${a.id}">Delete</button>
      </div>
    </div>`).join("");
}

async function submitAnnouncement(e) {
  e.preventDefault();
  const id = $("#ann-id").value || null;
  const title = $("#ann-title").value.trim();
  const body = $("#ann-body").value.trim();
  const active = $("#ann-active").checked;
  if (!title || !body) { toast("Title and message are required.", "warn"); return; }

  try {
    await saveAnnouncement({ title, body, active, createdBy: getCurrentUser()?.uid || "demo" }, id);
    await appendLog(id ? "announcement_edited" : "announcement_published", id || title, { active });
    toast(id ? "Announcement updated." : "Announcement published.", "success");
    resetAnnouncementForm();
    loadAnnouncementsSection();
  } catch (e2) { toast(friendlyError(e2), "error"); }
}

function resetAnnouncementForm() {
  $("#ann-id").value = "";
  $("#ann-title").value = "";
  $("#ann-body").value = "";
  $("#ann-active").checked = true;
  $("#ann-form-title").textContent = "New announcement";
  $("#btn-ann-save").textContent = "Publish";
  $("#btn-ann-reset").hidden = true;
}

async function onAnnouncementAction(e) {
  const edit = e.target.closest("[data-ann-edit]");
  if (edit) {
    const list = await listAnnouncements(false);
    const a = list.find((x) => x.id === edit.dataset.annEdit);
    if (!a) return;
    $("#ann-id").value = a.id;
    $("#ann-title").value = a.title || "";
    $("#ann-body").value = a.body || "";
    $("#ann-active").checked = !!a.active;
    $("#ann-form-title").textContent = "Edit announcement";
    $("#btn-ann-save").textContent = "Save changes";
    $("#btn-ann-reset").hidden = false;
    $("#ann-title").focus();
    return;
  }

  const tog = e.target.closest("[data-ann-toggle]");
  if (tog) {
    const list = await listAnnouncements(false);
    const a = list.find((x) => x.id === tog.dataset.annToggle);
    if (!a) return;
    try {
      await saveAnnouncement({ ...a, active: tog.dataset.active !== "true" }, a.id);
      await appendLog("announcement_toggled", a.id, { active: tog.dataset.active !== "true" });
      toast("Updated.", "success");
      loadAnnouncementsSection();
    } catch (e2) { toast(friendlyError(e2), "error"); }
    return;
  }

  const del = e.target.closest("[data-ann-del]");
  if (del) {
    const ok = await confirmDialog("Delete announcement?", "It will disappear from the homepage.", { confirmText: "Delete", danger: true });
    if (!ok) return;
    try {
      await deleteAnnouncement(del.dataset.annDel);
      await appendLog("announcement_deleted", del.dataset.annDel, null);
      toast("Deleted.", "success");
      loadAnnouncementsSection();
    } catch (e2) { toast(friendlyError(e2), "error"); }
  }
}

/* ================================================================== */
/* Logs                                                               */
/* ================================================================== */

async function loadLogsSection() {
  $("#logs-tbody").innerHTML = `<tr><td colspan="4" class="muted">Loading…</td></tr>`;
  try {
    const logs = await listLogs(150);
    $("#logs-tbody").innerHTML = logs.length
      ? logs.map((l) => `
        <tr>
          <td class="muted tiny">${escapeHtml(String(l.at || "").slice(0, 19).replace("T", " "))}</td>
          <td><strong>${escapeHtml(l.action)}</strong></td>
          <td class="muted tiny">${escapeHtml(l.targetId || "—")}</td>
          <td class="mono tiny muted">${escapeHtml(l.actorUid || "—")}</td>
        </tr>`).join("")
      : `<tr><td colspan="4" class="muted">No activity logged yet.</td></tr>`;
  } catch (e) {
    $("#logs-tbody").innerHTML = `<tr><td colspan="4" class="muted">${escapeHtml(friendlyError(e))}</td></tr>`;
  }
}

/* ================================================================== */
/* Global events                                                      */
/* ================================================================== */

function wireGlobalEvents() {
  // Side nav
  $("#side-nav").addEventListener("click", (e) => {
    const b = e.target.closest("[data-section]");
    if (b) navigate(b.dataset.section);
  });
  $("#btn-side-toggle").addEventListener("click", () => $("#admin-side").classList.toggle("open"));

  // Quick action buttons with data-goto
  document.addEventListener("click", (e) => {
    const g = e.target.closest("[data-goto]");
    if (g) navigate(g.dataset.goto);
  });

  // Login
  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#login-error");
    err.textContent = "";
    const btn = $("#login-btn");
    setBusy(btn, true, "Signing in…");
    try {
      const user = await signIn($("#login-email").value, $("#login-password").value);
      await afterSignIn(user);
    } catch (e2) {
      err.textContent = friendlyError(e2);
    } finally {
      setBusy(btn, false);
    }
  });
  $("#btn-enter-demo").addEventListener("click", enterDemo);

  // Logout
  $("#btn-logout").addEventListener("click", async () => {
    if (app.demo) { showLogin(true); return; }
    try { await signOut(); } catch {}
    showLogin(false);
  });
  $("#btn-denied-signout").addEventListener("click", async () => {
    try { await signOut(); } catch {}
    showLogin(false);
  });
  $("#btn-copy-uid").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("#denied-uid").textContent);
      toast("UID copied.", "success");
    } catch { toast("Copy failed — select the text manually.", "warn"); }
  });

  // Players
  $("#btn-add-player").addEventListener("click", () => openPlayerForm(null));
  $("#player-form").addEventListener("submit", submitPlayerForm);
  $("#players-tbody").addEventListener("click", onPlayersTableAction);
  $("#players-more").addEventListener("click", () => loadPlayersSection(false));
  const refreshPlayers = debounce(() => loadPlayersSection(true), 300);
  $("#player-search").addEventListener("input", refreshPlayers);
  ["#filter-nationality", "#filter-club", "#filter-position", "#filter-difficulty", "#filter-active"]
    .forEach((sel) => $(sel).addEventListener("change", () => loadPlayersSection(true)));

  // Import / export
  $("#import-file").addEventListener("change", (e) => handleImportFile(e.target.files[0]));
  const drop = $("#file-drop");
  drop.addEventListener("click", () => $("#import-file").click());
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("drag"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("drag"));
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    drop.classList.remove("drag");
    handleImportFile(e.dataTransfer.files[0]);
  });
  $("#btn-run-import").addEventListener("click", runImport);
  $("#btn-cancel-import").addEventListener("click", clearImport);
  $("#btn-export").addEventListener("click", runExport);
  $("#btn-download-template").addEventListener("click", downloadTemplate);

  // Settings
  $("#settings-form").addEventListener("submit", saveSettingsForm);

  // Daily
  $("#btn-daily-publish").addEventListener("click", publishDaily);
  $("#btn-daily-clear").addEventListener("click", clearDailyPin);
  $("#daily-selected").addEventListener("click", (e) => {
    const rm = e.target.closest("[data-rm]");
    if (!rm) return;
    app.selectedDaily = app.selectedDaily.filter((id) => id !== rm.dataset.rm);
    loadAllPlayers().then((all) => paintSelectedDaily(all));
  });
  $("#daily-player-search").addEventListener("change", async (e) => {
    const name = e.target.value.trim();
    if (!name) return;
    const all = await loadAllPlayers();
    const n = normalizeAnswer(name);
    const match = all.find((p) => (p.normalizedName || normalizeAnswer(p.name)) === n)
      || all.find((p) => (p.normalizedName || normalizeAnswer(p.name)).includes(n));
    if (!match) { toast("No footballer with that name.", "warn"); return; }
    if (!app.selectedDaily.includes(match.id)) app.selectedDaily.push(match.id);
    e.target.value = "";
    paintSelectedDaily(all);
  });

  // Users
  $("#users-tbody").addEventListener("click", onUsersAction);
  $("#subs-tbody").addEventListener("click", onUsersAction);
  $("#users-more").addEventListener("click", async () => {
    if (!app.userCursor) return;
    const page = await listUsers({ cursor: app.userCursor, limit: 50 });
    app.users = app.users.concat(page.items);
    app.userCursor = page.cursor;
    paintUsers(page.hasMore);
  });

  // Announcements
  $("#announce-form").addEventListener("submit", submitAnnouncement);
  $("#btn-ann-reset").addEventListener("click", resetAnnouncementForm);
  $("#ann-list").addEventListener("click", onAnnouncementAction);

  // Modal close buttons
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) {
      const m = e.target.closest(".modal");
      if (m) closeModal(m);
    }
    if (e.target.classList.contains("modal")) closeModal(e.target);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") $$(".modal.open").forEach((m) => closeModal(m));
  });
}

/* ================================================================== */
/* Go                                                                 */
/* ================================================================== */

boot().catch((e) => {
  console.error("[GTF admin] fatal:", e);
  $("#admin-login").hidden = false;
  $("#login-error").textContent = "Failed to start: " + friendlyError(e);
});
