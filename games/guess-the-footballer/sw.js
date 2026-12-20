/**
 * Service worker for GUESS THE FOOTBALLER (optional — the game works without it).
 *
 * Strategy:
 *  - Precache the static shell (relative URLs → works in a GitHub Pages subdirectory).
 *  - Cache-first for static assets, network-first for navigations with cache fallback.
 *  - NEVER caches admin.html, auth requests, or Firestore traffic.
 */

const VERSION = "gtf-v1";
const APP_SHELL = [
  "./",
  "index.html",
  "manifest.json",
  "assets/css/style.css",
  "assets/css/responsive.css",
  "assets/css/animations.css",
  "assets/css/admin.css",
  "assets/js/app.js",
  "assets/js/game-engine.js",
  "assets/js/game-modes.js",
  "assets/js/scoring.js",
  "assets/js/challenge.js",
  "assets/js/storage.js",
  "assets/js/ui.js",
  "assets/js/sound.js",
  "assets/js/leaderboard.js",
  "assets/js/defaults.js",
  "assets/js/firebase.js",
  "assets/js/firebase-config.js",
  "assets/data/players.sample.json",
  "assets/icons/icon.svg"
];

// Never cache these (admin surface, dynamic, cross-origin).
const NEVER_CACHE = ["admin.html", "firestore.googleapis.com", "googleapis.com", "gstatic.com"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Only same-origin GET requests.
  if (event.request.method !== "GET") return;
  if (url.origin !== self.location.origin) return;
  if (NEVER_CACHE.some((n) => url.pathname.includes(n))) return;

  // Navigations: network first, fall back to cache, then index.html.
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put("index.html", copy)).catch(() => {});
          return res;
        })
        .catch(() =>
          caches.match(event.request).then((r) => r || caches.match("index.html"))
        )
    );
    return;
  }

  // Static assets: cache first, refresh in background.
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const fetched = fetch(event.request)
        .then((res) => {
          if (res && res.status === 200 && res.type === "basic") {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(event.request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || fetched;
    })
  );
});
