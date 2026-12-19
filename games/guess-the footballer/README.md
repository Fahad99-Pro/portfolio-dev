# Guess The Footballer ⚽

**One player. Five clues. Can you name him?**

A free, fast, shareable football guessing game. Identify mystery footballers from
progressively revealed clues — the fewer clues you need, the higher your score.

**Created by Fahmid Islam Fahad**

## Features

- 📅 **Daily Challenge** — same footballer for everyone, every day (UTC), with streaks and a next-challenge countdown
- 🎲 **Unlimited Practice** — Easy / Medium / Hard / Expert / Random difficulty, no repeats of recent players
- 👥 **Challenge a Friend** — shareable seeded links; friends get the identical footballer and clues
- 🔎 Searchable guesses with autocomplete, nickname/alias support, ambiguity protection
- 🏆 Scoring, personal records, accuracy, average clues, daily streaks (localStorage)
- 📤 Share results to WhatsApp, Facebook, native share sheet, or copy text
- 🔐 **Admin Dashboard** (`#/admin`) — player CRUD, clue editor, daily scheduler, bulk JSON/CSV import-export, settings, audit log
- 🔥 **Firebase Firestore + Auth** with strict security rules and an `admins` allowlist
- 📱 Fully responsive, dark premium UI, accessible, reduced-motion friendly
- 🧪 **Local Demo Mode** — fully playable + manageable before Firebase is connected (clearly labelled)

## Quick start (zero terminal)

1. Open the game — it runs in Local Demo Mode with **66 seed footballers** preloaded.
2. Play Daily / Practice / Friend Challenge right away.
3. To go live with Firebase, follow [`docs/FIREBASE_SETUP.md`](docs/FIREBASE_SETUP.md)
   (all browser-based, ~15 minutes), then paste your config in **Admin → Firebase Setup**.
4. Import the seed players via **Admin → Import / Export** (JSON download included).
5. Deploy via GitHub Pages — see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Project structure

```
/src
  /components        (shared UI helpers)
  /pages             Public pages (Home, Modes, Stats, How to Play, About)
  /game              Game engine component (clues, guesses, scoring, results)
  /firebase          Firebase initialization + config resolution
  /services          Data layer (Firestore + Local Demo backends)
  /admin             Admin dashboard (shell, players, daily, import/export, audit)
  /data              Seed dataset (66 footballers)
/public              favicon, seed-players.json
/scripts             seed JSON generator
/firebase           firestore.rules + firestore.indexes.json (also at repo root)
/docs                FIREBASE_SETUP, ADMIN_SETUP, DEPLOYMENT, DATABASE_SCHEMA
/.github/workflows  GitHub Pages deploy
```

## Local development (optional, for developers)

```bash
npm install
npm run dev        # dev server
npm run build      # production build to dist/
npm run seed:json  # regenerate public/seed-players.json
```

## Documentation

- [`docs/FIREBASE_SETUP.md`](docs/FIREBASE_SETUP.md) — step-by-step Firebase Console guide
- [`docs/ADMIN_SETUP.md`](docs/ADMIN_SETUP.md) — creating and managing admins
- [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) — GitHub Pages + Firebase Hosting
- [`docs/DATABASE_SCHEMA.md`](docs/DATABASE_SCHEMA.md) — Firestore data model

## Security

- Public users can only read published players/challenges and the public settings doc.
- All writes require Firebase Auth + an `admins/{uid}` allowlist document.
- No Admin SDK credentials in the browser. No test-mode rules in production.

---

*Guess The Footballer — Created by Fahmid Islam Fahad*
