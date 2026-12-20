# ⚽ GUESS THE FOOTBALLER

**How well do you know football?** A complete, production-ready football guessing game:
six game modes, daily challenges, shareable duels, leaderboards, and a full administration
panel — built with plain HTML, CSS and JavaScript + Firebase.

> **Crafted with passion by Fahmid Islam Fahad**

---

## Table of contents

1. [What you get](#1-what-you-get)
2. [Try it right now (demo mode)](#2-try-it-right-now-demo-mode)
3. [Project structure](#3-project-structure)
4. [Firebase setup — step by step (no terminal!)](#4-firebase-setup--step-by-step-no-terminal)
5. [GitHub Pages deployment](#5-github-pages-deployment)
6. [Admin account setup](#6-admin-account-setup)
7. [Using the admin panel](#7-using-the-admin-panel)
8. [JSON import / export](#8-json--import--export)
9. [Game settings you can change](#9-game-settings-you-can-change)
10. [How the daily challenge works](#10-how-the-daily-challenge-works)
11. [Leaderboards & security model (read this!)](#11-leaderboards--security-model-read-this)
12. [Testing checklist](#12-testing-checklist)
13. [Troubleshooting](#13-troubleshooting)
14. [Credits](#14-credits)

---

## 1. What you get

| Area | Features |
|---|---|
| **Game** | 6 real game modes (Classic, Who Am I?, Club Journey, Nationality, Position & Clues, Endless), progressive clues, attempts, hints, skips, configurable scoring, streaks — with a **typeahead guess box**: type at least **2 letters** of a first or last name (or nickname) and a list of matching footballers appears to **select and submit** (arrow keys + Enter work too) |
| **Daily challenge** | Same questions for everyone, generated from the UTC date, one attempt per day (refresh-proof) |
| **Sharing** | Challenge links (`?challenge=CODE`), result text, WhatsApp / Facebook / native share |
| **Stats** | Personal bests, accuracy, streaks — saved on the device, synced to Firebase when signed in |
| **Admin panel** (`admin.html`) | Footballer CRUD, bulk JSON import/export, live game settings, daily challenge pinning, user management, announcements, activity log, dashboard charts |
| **Security** | Firestore security rules, admin allowlist, immutable leaderboard entries, no secrets in the frontend |
| **Quality** | 141 unit tests + 70 end-to-end browser tests (see [§12](#12-testing-checklist)) |

**Tech:** static site (GitHub Pages compatible), vanilla ES6 modules, Firebase modular Web SDK
loaded from CDN, no frameworks, no build step.

---

## 2. Try it right now (demo mode)

Open `index.html` through any local web server (or just deploy it) — until you complete
step 4, the game runs in **demo mode**:

* ✅ All 6 game modes playable with the bundled **96 real footballers**
* ✅ Daily challenges, stats, challenge links, sharing all work
* ✅ Admin panel works in **local demo mode** (data saved in *your browser only*)
* ⚠️ A yellow banner always says "DEMO MODE" — the game never pretends Firebase is on
* ❌ Leaderboard, accounts and global stats stay unavailable until Firebase is connected

That's intentional: everything is testable before you configure anything.

---

## 3. Project structure

```text
guess-the-footballer/
├── index.html              ← game home page (the entry point)
├── admin.html              ← administration panel
├── 404.html                ← friendly not-found page
├── manifest.json           ← PWA manifest
├── sw.js                   ← service worker (optional offline caching)
├── README.md
│
├── assets/
│   ├── css/
│   │   ├── style.css       ← design system
│   │   ├── responsive.css  ← mobile / tablet / laptop
│   │   ├── animations.css  ← transitions & effects
│   │   └── admin.css       ← admin panel styles
│   ├── js/
│   │   ├── firebase-config.js  ← 👉 YOU FILL THIS IN (step 4.3)
│   │   ├── firebase.js         ← data layer (Firebase or demo fallback)
│   │   ├── app.js              ← game controller (homepage)
│   │   ├── admin.js            ← admin controller
│   │   ├── game-engine.js      ← core engine (clues, guesses, sessions)
│   │   ├── game-modes.js       ← the 6 mode definitions
│   │   ├── scoring.js          ← scoring rules
│   │   ├── challenge.js        ← daily challenges & share links
│   │   ├── leaderboard.js      ← leaderboard helpers
│   │   ├── storage.js          ← local (device) storage
│   │   ├── ui.js               ← toasts, modals, share sheet
│   │   ├── sound.js            ← tiny WebAudio sound effects
│   │   └── defaults.js         ← default game settings
│   ├── data/
│   │   └── players.sample.json ← 96 real footballers (starter database)
│   ├── icons/icon.svg
│   ├── images/  sounds/
│
├── firebase/
│   ├── firestore.rules         ← security rules (paste into console)
│   └── firestore.indexes.json  ← index definitions
│
└── tests/
    ├── engine.test.mjs         ← 124 unit tests
    └── e2e_smoke.py            ← 68 browser tests (Playwright)
```

---

## 4. Firebase setup — step by step (no terminal!)

Everything below is done in your browser at **[console.firebase.google.com](https://console.firebase.google.com)**.

### 4.1 Create the project

1. Go to Firebase Console → **Add project**.
2. Name it e.g. `guess-the-footballer` → **Continue**.
3. Google Analytics is optional → **Continue** → **Create project** → wait → **Continue**.

### 4.2 Create the web app

1. On the project overview, click the **</> (Web)** icon → **Register app**.
2. Name it e.g. `web` → **Register app**.
3. Firebase shows a `firebaseConfig` object like:

```js
const firebaseConfig = {
  apiKey: "AIzaSy...",
  authDomain: "your-project.firebaseapp.com",
  projectId: "your-project",
  storageBucket: "your-project.appspot.com",
  messagingSenderId: "123456789",
  appId: "1:123456789:web:abc..."
};
```

4. Copy **only the values** into `assets/js/firebase-config.js`, replacing the
   placeholders (`YOUR_API_KEY`, etc.). Keep the quotes.
5. Scroll down and dismiss the "Next steps" (you don't need the CLI).

> 🔒 **Is this secret?** No — and that's normal. This web config ships inside every
> browser app you use (it identifies your project, nothing more). Real security comes
> from the **security rules** (step 4.6) and the **admin allowlist** (step 4.7).
> Never paste a *service account JSON* or Admin SDK private key into any file in this project.

### 4.3 Enable Authentication

1. Left menu → **Build → Authentication → Get started**.
2. **Sign-in method** tab → **Email/Password** → toggle **Enable** → **Save**.
   *(This is for optional player accounts and for your admin login.)*

### 4.4 Create your admin account

1. Still in Authentication → **Users** tab → **Add user**.
2. Enter an email and password you'll remember (e.g. `you@yourdomain.com`).
   This is your **admin account** — registration is deliberately NOT open to the public.
3. After the user is created, click it and **copy the UID** (a long string like
   `kX3y...9pQ`). You'll need it in step 4.7. *(You can also copy it later from the
   admin login screen — it shows your UID if access is denied.)*

### 4.5 Create the database

1. Left menu → **Build → Firestore Database → Create database**.
2. Choose **Start in production mode** (the rules you paste next secure it) → **Next**.
3. Pick the location closest to your audience → **Enable**.

### 4.6 Paste the security rules

1. Firestore → **Rules** tab → select everything in the box → paste the **entire contents**
   of [`firebase/firestore.rules`](firebase/firestore.rules) → **Publish**.
2. If the console warns about syntax, double-check you pasted the whole file.

### 4.7 Create the admin allowlist (the important bit!)

The game only treats someone as an administrator if their UID is in one tiny document:

1. Firestore → **Start collection**:
   * Collection ID: `admins`
   * Document ID: `config`
   * Field: `uids` → Type: **array**
   * Value: add **one item** → choose **string** → paste your UID from step 4.4 → **Save**

That's it — you are now the admin. To grant someone else later, add their UID to the
same array. **Never** put a password or secret in this file; it's just a list of UIDs.

### 4.8 Publish the indexes

1. Firestore → **Indexes** tab → **Composite indexes** → **Create index** (one at a time),
   OR use the faster path: play/deploy once and watch the **browser console** —
   any missing index makes Firestore print a **one-click link** that creates it for you.
2. The full list lives in [`firebase/firestore.indexes.json`](firebase/firestore.indexes.json)
   if you prefer to paste values manually (collection, fields, order → Create).

> The game detects missing indexes and shows a friendly error — it never breaks silently.

### 4.9 You're connected 🎉

Reload `index.html`. The yellow **DEMO MODE** banner disappears, the pill in
`admin.html` turns green **● FIREBASE**, and the leaderboard/Accounts unlock.

---

## 5. GitHub Pages deployment

The game is 100% static — no server, no build.

### Option A — inside your existing website (subdirectory)

1. Open your website's repository on **github.com**.
2. Create a folder, e.g. `guess-the-footballer/`.
3. Upload **all files and folders of this project** into that folder
   (drag & drop in the GitHub web UI works; keep the structure).
4. Commit. Your game will be live at:

```text
https://YOUR-DOMAIN/YOUR-GUESS-FOLDER/
```

Every asset path in the project is **relative**, so subdirectory hosting works
(verified by automated tests). `index.html` is the entry point — visiting the folder
URL opens the game directly.

### Option B — standalone repository

1. Create a new repository (e.g. `guess-the-footballer`).
2. Upload all project files to the repository root.
3. **Settings → Pages** → Source: **Deploy from a branch** → Branch: `main` / `(root)` → **Save**.
4. Your game will be live at `https://YOUR-USERNAME.github.io/guess-the-footballer/`.

### After deploying

* Re-check that the demo banner is gone (Firebase connected).
* If you changed `firebase-config.js`, remember GitHub may take a minute to refresh.
* Hard-refresh (Ctrl+Shift+R) if an old version seems cached.

---

## 6. Admin account setup

| Step | Where | What |
|---|---|---|
| Create user | Firebase Console → Authentication → Users | Email + password (no public sign-up!) |
| Grant admin | Firebase Console → Firestore → `admins/config` | Add the user's UID to the `uids` array |
| Open panel | Your site + `/admin.html` | Sign in with that email/password |

**There is no self-service admin registration and no password check hidden in the
JavaScript** — even if someone edits the page, Firestore rules deny every admin write
unless the UID is in `admins/config`.

If you sign in with a non-admin account, the panel shows an **Access denied** screen
with your UID and copy-paste instructions.

---

## 7. Using the admin panel

Open `…/admin.html` and sign in.

* **Dashboard** — footballer counts, sessions, users, daily participation, difficulty chart, quick actions.
* **Footballers** — search (matches anywhere in name/aliases/clubs), filter by nationality / club / position / difficulty / status, add, edit, preview, activate/deactivate, delete (with confirmation).
* **Import / Export** — bulk JSON in/out (see §8).
* **Settings** — every live game value (see §9).
* **Daily Challenge** — see today's generated sequence, pin specific players, publish, review history.
* **Users** — list accounts, disable leaderboard access, suspend, delete suspicious scores.
* **Announcements** — publish messages that appear on the homepage.
* **Activity log** — append-only trail of admin actions (who did what, when).

In **demo mode** the panel is fully browsable but stores data in your browser only —
the header pill always says `● DEMO (local)`.

---

## 8. JSON — import / export

### Export

**Import / Export → Export JSON** → choose a scope (all / active / by difficulty / by
nationality) → **Download JSON**. The file is round-trip safe: re-importing it works.

### Import

1. **Choose a .json file** (drag & drop also works). A preview shows:
   valid records, duplicates (matched by name), and any validation errors.
2. Pick a strategy:
   * **Add new + update existing** (recommended)
   * **Add new only**
   * **Update existing only**
   * **Skip duplicates**
3. **Run import** → progress bar → `added / updated / skipped / failed` counts.

Records are written in Firestore batches (300 per batch — safely under Firestore's
500-op limit). One bad record never corrupts the rest.

### File format

```json
[
  {
    "id": "player_001",
    "name": "Lionel Messi",
    "nationality": "Argentina",
    "position": "Forward",
    "clubs": ["Barcelona", "Paris Saint-Germain", "Inter Miami"],
    "currentClub": "Inter Miami",
    "birthYear": 1987,
    "shirtNumber": 10,
    "preferredFoot": "Left",
    "playingStyle": "Left-footed playmaker with extraordinary close control",
    "careerAchievements": ["FIFA World Cup Winner 2022", "Ballon d'Or winner (8 times)"],
    "difficulty": "easy",
    "aliases": ["Messi", "Leo Messi", "La Pulga"],
    "imageUrl": "",
    "isActive": true,
    "tags": ["legend", "argentina", "forward"]
  }
]
```

* `name`, `nationality`, `position`, `difficulty` are required.
* `aliases` must be **≥ 3 characters** (`R9`-style digit aliases ≥ 2). Aliases shared by
  two players are automatically ignored so no guess can match multiple footballers.
* A ready-made starter file ships at **`assets/data/players.sample.json`** (96 players) —
  import it as-is for an instant database. There's also an empty template download button.

---

## 9. Game settings you can change

All stored in Firestore (`settings/gameConfig`) and applied **live** — no redeployment:

* Game title, hero heading, subtitle, maintenance mode toggle
* Which of the 6 modes are enabled
* Attempts per question (per mode)
* Scoring: points per attempt, hint penalty, skip points, endless difficulty bonuses, negative-score toggle
* Questions per session
* Daily challenge: on/off, question count, difficulty
* Endless ramp lengths (easy / medium rounds)
* Leaderboard mode: `off` (default) or `community`

---

## 10. How the daily challenge works

* **Date = UTC day** (`YYYY-MM-DD`) → everyone on Earth gets the same challenge, resetting at 00:00 UTC.
* Resolution order:
  1. If the admin **pinned** `dailyChallenges/YYYY-MM-DD` → that exact sequence wins;
  2. otherwise a **deterministic seed** (`gtf-daily-DATE`) shuffles the active player pool —
     identical for every player with the same pool.
* **One attempt per day:** the result is stored on-device (LocalStorage) *and* in Firestore
  when signed in. Refreshing cannot reset it, and the button switches to "View result".
* Admins can preview, pin, publish and review participation per date — with a confirmation
  warning if that date already has completed results.

---

## 11. Leaderboards & security model (read this!)

**Be aware of the honest limitations of a static site:**

1. **No cheat-proof client scores.** A browser game receives its data and logic locally —
   a determined player can alter their own score. This project reduces abuse but cannot
   eliminate it without a server:
   * leaderboard entries require a **real account**,
   * entries are **immutable** (rules reject updates/deletes by users),
   * fields are **type-validated** (score/accuracy ranges),
   * admins can **delete** suspicious entries,
   * and the UI always labels community scores **"unverified"**.
2. **Default = OFF.** The leaderboard is shipped switched off (`leaderboard.mode: "off"`),
   shown as clearly unavailable — never as "verified". Enable **community** mode in
   Settings if you accept the trade-off above.
3. **For fully trusted rankings** you'd add a server (e.g. Cloud Functions) that recomputes
   scores from a server-authoritative session — out of scope for a GitHub Pages site, but
   the rules are structured so that upgrade path is possible.
4. **Admin security** = Firestore rules + `admins/config` UID allowlist. No secrets in
   frontend files, no client-side "if admin" checks used as protection.
5. **Answers** live only inside the running page's memory (never in the DOM before reveal),
   but — again — a purely client-side game cannot be fully cheat-proof. Play fair! 🤝

---

## 12. Testing checklist

### Automated (already run — all green)

```bash
# Unit tests (engine, scoring, daily determinism, challenge links, typeahead search) — 141 assertions
node tests/engine.test.mjs

# End-to-end browser tests (needs: pip install playwright && playwright install chromium)
python3 -m http.server 8123 &          # from the project folder
python3 tests/e2e_smoke.py             # 70 assertions
```

Covered: homepage load, all modes, answer/alias validation, **typeahead search
(minimum 2 characters → list → select & submit, including keyboard navigation)**,
attempts, hints, scoring, daily solve + refresh persistence, challenge URLs, share
sheet, stats, mobile layout (no horizontal overflow), admin login (demo), CRUD,
search, settings persistence, JSON import/export, announcements, activity logs,
zero console errors.

### Manual QA after your Firebase setup

- [ ] `index.html` opens the game directly (no extra landing page)
- [ ] Demo banner disappears when `firebase-config.js` is filled in
- [ ] Admin sign-in works; wrong account gets **Access denied**
- [ ] Player added in admin appears in the game after reload
- [ ] Settings change (e.g. title) is visible on the homepage without redeploying
- [ ] JSON import of `players.sample.json` reports `added / updated` counts
- [ ] Daily challenge is identical in two different browsers
- [ ] Completing the daily challenge locks it after refresh
- [ ] Leaderboard shows the correct state for your chosen mode
- [ ] Sound toggle: off by default, on after click, no autoplay
- [ ] Phone width (≈360–430px): no sideways scrolling, buttons comfortable to tap
- [ ] Creator credit **Fahmid Islam Fahad** visible: splash, footer, game, results, admin

---

## 13. Troubleshooting

| Symptom | Fix |
|---|---|
| "Demo mode" banner won't go away | `firebase-config.js` still has placeholders — check step 4.2 (all values replaced?) |
| `permission-denied` in console | You're not signed in as an admin, or rules weren't published (step 4.6) / allowlist missing (step 4.7) |
| `failed-precondition` or "index missing" | Click the link Firestore prints in the console — it creates the index in one click (step 4.8) |
| `unavailable` network errors | Check the Firestore location/region, or try again — rules and database both must be deployed |
| Admin says access denied | Copy the UID shown on that screen → paste into `admins/config → uids` (step 4.7) |
| Old version shows after deploy | Hard refresh (Ctrl+Shift+R); GitHub Pages caches a few minutes |
| Sounds don't play | They're off by default — click the 🔊 icon (browsers require a click before audio) |
| Firestore "The caller does not have permission" on first run | You pasted rules but created `admins/config` after — re-check collection/document IDs (`admins` / `config`) |

---

## 14. Credits

**Game design, engineering & production: Fahmid Islam Fahad**

> Crafted with passion by **Fahmid Islam Fahad**

Player data is factual public information about real footballers (name, nationality,
clubs, achievements). Images are optional and set by the administrator via URL —
the game works fully without any images.

*Built with vanilla JavaScript, HTML5, CSS3 and Firebase. No frameworks were harmed.*
