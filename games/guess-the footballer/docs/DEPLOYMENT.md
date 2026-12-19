# Deployment Guide — Guess The Footballer

**Created by Fahmid Islam Fahad**

The game is a **static site** — no server needs to run on your computer.
Two free hosting options are provided. Pick one.

---

## Option A — GitHub Pages (recommended, fully automated)

### 1. Create the repository

1. Go to <https://github.com/new> and sign in.
2. Repository name: `guess-the-footballer` (or any name — note it for step 3).
3. Choose **Public**, click **Create repository**.
4. GitHub will show push instructions — **you do not need them** if you upload via the web:
   - On the empty repo page, click **uploading an existing file**.
   - Drag in the project files (or use **Add file → Upload files**), then **Commit changes**.
   - Tip: zip the project first, upload the zip, then use GitHub's web editor — or simply
     upload folder by folder. (If you prefer, any Git client works too, but it is not required.)

### 2. Add Firebase secrets (only if using env-based config)

1. Repo → **Settings → Secrets and variables → Actions → New repository secret**.
2. Add each of these (values copied from Firebase Console → Project settings → General → Your apps):
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`

   > If you instead paste the config inside the game (Admin → Firebase Setup), you can skip this step.

### 3. Enable Pages and deploy

1. Repo → **Settings → Pages** → Source: **GitHub Actions**.
2. The included workflow (`.github/workflows/deploy.yml`) builds and deploys on every push to `main`.
3. Go to **Actions** — watch the workflow run. When green, your game is live at:
   `https://<your-username>.github.io/guess-the-footballer/`

### 4. Fix the base path if your repo name differs

In `.github/workflows/deploy.yml`, change:

```yaml
VITE_BASE_PATH: /guess-the-footballer/
```

to `VITE_BASE_PATH: /<your-repo-name>/` — or `/` if you use a custom domain or a
user site (`<username>.github.io`).

### 5. Authorize your domain in Firebase

1. Firebase Console → **Project settings → General → Your apps → Web app**.
2. Under **Authorized domains**, click **Add domain** and add your GitHub Pages domain
   (e.g. `your-username.github.io`). This is required for Auth to work on that domain.

---

## Option B — Firebase Hosting (alternative)

1. Firebase Console → **Hosting** → **Get started** → connect the project.
2. The built site is the `dist/` folder produced by `npm run build`.
3. If you cannot run commands, use Option A (GitHub Pages) — it needs no local tooling.
   (Firebase Hosting deploys normally use the Firebase CLI; GitHub Pages is the
   zero-terminal path.)

---

## After deployment — verify

1. Open the live URL — the game should load with the splash screen and creator credit.
2. Play a Practice round.
3. Go to `#/admin` and sign in — the dashboard should load (not "unauthorized").
4. Add a test player, publish it, and confirm it can appear in-game.
5. Schedule today's Daily Challenge and confirm it shows in the game.
6. Check Firestore → Data for `players`, `settings`, `auditLog` collections.

## Updating the game

- Edit files in the repo (web editor or your preferred tool), commit to `main`.
- GitHub Actions rebuilds and redeploys automatically.
- Firebase config changes via Admin → Firebase Setup take effect immediately (no rebuild).
- Firebase config changes via secrets require a new push/workflow run.

## Custom domain (optional)

- GitHub Pages: Repo → Settings → Pages → Custom domain. Then set `VITE_BASE_PATH: /` in the workflow.
- Add the domain in Firebase → Authorized domains as above.

---

*Guess The Footballer — Created by Fahmid Islam Fahad*
