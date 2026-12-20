/**
 * UI primitives shared by the game and the admin panel:
 * toasts, modals, confirm dialogs, skeleton loaders, count-up animation,
 * network status and the share sheet.
 */

import { sfx } from "./sound.js";
import { shareText, whatsappUrl, facebookUrl } from "./leaderboard.js";

/* ---------------- Toasts ---------------- */

let toastHost = null;
export function toast(message, type = "info", ms = 3200) {
  if (!toastHost) {
    toastHost = document.getElementById("toasts");
    if (!toastHost) {
      toastHost = document.createElement("div");
      toastHost.id = "toasts";
      toastHost.className = "toast-host";
      document.body.appendChild(toastHost);
    }
  }
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.setAttribute("role", "status");
  el.innerHTML = `<span class="toast-icon">${type === "success" ? "✓" : type === "error" ? "✕" : type === "warn" ? "!" : "i"}</span><span></span>`;
  el.lastElementChild.textContent = message;
  toastHost.appendChild(el);
  requestAnimationFrame(() => el.classList.add("show"));
  setTimeout(() => {
    el.classList.remove("show");
    setTimeout(() => el.remove(), 350);
  }, ms);
  return el;
}

/* ---------------- Modals ---------------- */

export function openModal(target) {
  const m = typeof target === "string" ? document.getElementById(target) : target;
  if (!m) return null;
  m.classList.add("open");
  m.setAttribute("aria-hidden", "false");
  const focusable = m.querySelector("input, button, textarea, select");
  if (focusable) setTimeout(() => focusable.focus(), 60);
  return m;
}

export function closeModal(id) {
  const m = typeof id === "string" ? document.getElementById(id) : id;
  if (!m) return;
  m.classList.remove("open");
  m.setAttribute("aria-hidden", "true");
}

export function closeAllModals() {
  document.querySelectorAll(".modal.open").forEach((m) => closeModal(m));
}

/** Promise-based confirm dialog. */
export function confirmDialog(title, message, { confirmText = "Confirm", danger = false } = {}) {
  return new Promise((resolve) => {
    let host = document.getElementById("modal-confirm");
    if (!host) {
      host = document.createElement("div");
      host.id = "modal-confirm";
      host.className = "modal";
      host.setAttribute("aria-hidden", "true");
      document.body.appendChild(host);
    }
    host.innerHTML = `
      <div class="modal-card modal-sm" role="alertdialog" aria-modal="true">
        <h3 class="modal-title"></h3>
        <p class="modal-text"></p>
        <div class="modal-actions">
          <button class="btn btn-ghost" data-act="cancel">Cancel</button>
          <button class="btn ${danger ? "btn-danger" : "btn-primary"}" data-act="ok"></button>
        </div>
      </div>`;
    host.querySelector(".modal-title").textContent = title;
    host.querySelector(".modal-text").textContent = message;
    host.querySelector('[data-act="ok"]').textContent = confirmText;
    const done = (val) => { closeModal(host); resolve(val); };
    host.querySelector('[data-act="ok"]').onclick = () => { sfx.click(); done(true); };
    host.querySelector('[data-act="cancel"]').onclick = () => done(false);
    host.onclick = (e) => { if (e.target === host) done(false); };
    openModal(host);
  });
}

/* ---------------- Skeleton / loading ---------------- */

export function skeleton(rows = 3) {
  return `<div class="skeleton-group" aria-hidden="true">
    ${Array.from({ length: rows }, () => '<div class="skeleton"></div>').join("")}
  </div>`;
}

export function setBusy(btn, busy, busyText = "Working…") {
  if (!btn) return;
  if (busy) {
    btn.dataset.label = btn.textContent;
    btn.textContent = busyText;
    btn.disabled = true;
    btn.classList.add("is-busy");
  } else {
    btn.textContent = btn.dataset.label || btn.textContent;
    btn.disabled = false;
    btn.classList.remove("is-busy");
  }
}

/* ---------------- Count-up ---------------- */

export function countUp(el, target, { duration = 900, suffix = "" } = {}) {
  if (!el) return;
  const start = performance.now();
  const from = 0;
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = Math.round(from + (target - from) * eased).toLocaleString("en-US") + suffix;
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ---------------- Network status ---------------- */

export function initNetworkStatus(onChange) {
  const banner = document.getElementById("net-banner");
  const update = () => {
    const online = navigator.onLine;
    if (banner) banner.classList.toggle("show", !online);
    if (typeof onChange === "function") onChange(online);
    return online;
  };
  window.addEventListener("online", () => { update(); toast("Back online.", "success"); });
  window.addEventListener("offline", () => { update(); toast("You're offline — progress is saved locally.", "warn"); });
  update();
  return update;
}

/* ---------------- Share sheet ---------------- */

export function buildShareUrl(code) {
  const base = window.location.href.split("?")[0].split("#")[0];
  return code ? `${base}?challenge=${encodeURIComponent(code)}` : base;
}

export function openShareSheet(result) {
  let host = document.getElementById("modal-share");
  if (!host) {
    host = document.createElement("div");
    host.id = "modal-share";
    host.className = "modal";
    host.setAttribute("aria-hidden", "true");
    document.body.appendChild(host);
  }
  const text = shareText(result);
  const url = buildShareUrl(result.challengeCode);

  host.innerHTML = `
    <div class="modal-card" role="dialog" aria-modal="true" aria-label="Share your result">
      <button class="modal-close" aria-label="Close">×</button>
      <h3 class="modal-title">Share your score</h3>
      <pre class="share-preview" id="share-text"></pre>
      <div class="share-grid">
        <button class="btn btn-primary" data-share="native" ${navigator.share ? "" : "hidden"}>Share…</button>
        <button class="btn btn-ghost" data-share="copy">Copy result</button>
        <button class="btn btn-whatsapp" data-share="whatsapp">WhatsApp</button>
        <button class="btn btn-facebook" data-share="facebook">Facebook</button>
        <button class="btn btn-ghost" data-share="link">Copy link</button>
      </div>
    </div>`;
  host.querySelector("#share-text").textContent = text + (result.challengeCode ? `\n${url}` : "");

  host.querySelector(".modal-close").onclick = () => closeModal(host);
  host.onclick = (e) => { if (e.target === host) closeModal(host); };

  host.querySelectorAll("[data-share]").forEach((btn) => {
    btn.onclick = async () => {
      sfx.click();
      const act = btn.dataset.share;
      try {
        if (act === "native") {
          await navigator.share({ title: "Guess The Footballer", text, url });
        } else if (act === "copy" || act === "link") {
          const payload = act === "copy" ? text + (result.challengeCode ? `\n${url}` : "") : url;
          await navigator.clipboard.writeText(payload);
          toast(act === "copy" ? "Result copied!" : "Challenge link copied!", "success");
        } else if (act === "whatsapp") {
          window.open(whatsappUrl(text, url), "_blank", "noopener");
        } else if (act === "facebook") {
          window.open(facebookUrl(url), "_blank", "noopener");
        }
      } catch (e) {
        if (e && e.name !== "AbortError") toast("Sharing failed — try copying instead.", "error");
      }
    };
  });
  openModal(host);
}

/* ---------------- Misc ---------------- */

export function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function debounce(fn, ms = 250) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

export function formatDiff(d) {
  return d ? d.charAt(0).toUpperCase() + d.slice(1) : "—";
}

/** Progressive reveal for the results screen. */
export function revealResults(container, summary) {
  if (!container) return;
  container.querySelectorAll("[data-count]").forEach((el) => {
    const key = el.dataset.count;
    const val = summary[key];
    if (typeof val === "number") countUp(el, val, { duration: 800, suffix: el.dataset.suffix || "" });
    else el.textContent = val ?? "—";
  });
}
