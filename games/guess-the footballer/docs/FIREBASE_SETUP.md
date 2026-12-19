# Firebase Setup Guide — Guess The Footballer

**Created by Fahmid Islam Fahad**

This guide is 100% browser-based. You do **not** need a terminal, Node.js, npm, or the Firebase CLI.
Every step uses the Firebase Console website. Estimated time: 15–20 minutes.

---

## What you need

- A Google account (to create a Firebase project).
- This game already built and running (you can test it in **Local Demo Mode** first).

---

## Step 1 — Create a Firebase project

1. Go to <https://console.firebase.google.com> and sign in with your Google account.
2. Click **Add project** (or **Create a project**).
3. Enter a project name, e.g. `guess-the-footballer`.
4. Turn **off** "Enable Google Analytics" (optional, saves setup time).
5. Click **Create project** and wait for it to finish.

---

## Step 2 — Register a Web App

1. On the project home screen, click the **Web icon** (`</>`).
2. Enter an app nickname, e.g. `guess-the-footballer-web`.
3. Leave **"Also set up Firebase Hosting"** unchecked (we use GitHub Pages or the built-in preview).
4. Click **Register app**.
5. You will see a `firebaseConfig` object that looks like this:

```js
const firebaseConfig = {
  apiKey: "AIza...",
  authDomain: "guess-the-footballer.firebaseapp.com",
  projectId: "guess-the-footballer",
  storageBucket: "guess-the-footballer.appspot.com",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abcdef123456"
};
```

6. **Copy this whole object.** You will paste it into the game in Step 9.
   (Never invent or guess these values — always copy them from the Console.)

---

## Step 3 — Create the Firestore database

1. In the left menu, click **Firestore Database**.
2. Click **Create database**.
3. Choose **Start in production mode** (NOT test mode — test mode expires and is insecure).
4. Select a location close to you (e.g. `asia-south1 (Mumbai)` or `europe-west1`).
5. Click **Enable**.

---

## Step 4 — Enable Email/Password Authentication

1. In the left menu, click **Authentication**.
2. Click **Get started** if prompted.
3. Go to the **Sign-in method** tab.
4. Click **Email/Password**, toggle **Enable**, and click **Save**.

> There is no public registration in the game. You will create your single admin
> account manually in Step 7.

---

## Step 5 — Deploy the security rules

1. In the left menu, click **Firestore Database** → **Rules** tab.
2. Delete everything in the editor.
3. Open the file **`firestore.rules`** from this project (or Admin Dashboard → Firebase Setup → **Download firestore.rules**).
4. Paste its entire contents into the editor.
5. Click **Publish**.

What these rules do:

- Players can read **only published** footballers and published daily challenges.
- Only signed-in users with an `admins/{uid}` document can create/edit/delete anything.
- The `admins` collection **cannot be written from the browser at all** — you create the first admin document by hand in Step 7.
- The `settings/game` document is publicly readable (scoring, modes) but only admins can change it.

> ⚠️ Never use the default test-mode rules (`allow read, write: if true;`) in production.

---

## Step 6 — Indexes

No composite indexes are needed for this app (all queries use a single equality filter).
The file `firestore.indexes.json` is included for completeness; you do not need to deploy it.
If Firebase ever shows an "index required" error link, click it and create the index — the game will keep working meanwhile.

---

## Step 7 — Create your admin account and authorize it

1. Go to **Authentication → Users** tab.
2. Click **Add user**.
3. Enter your admin email and a strong password → **Add user**.
4. Click on the user you just created and **copy the User UID** (a long string of letters/numbers).
5. Go to **Firestore Database → Data** tab.
6. Click **Add collection** → name it `admins` → **Next**.
7. Set the **Document ID** to the exact UID you copied (not a random ID!).
8. Add one field: `role` = `admin` (string). Click **Save**.

> The document ID **must** equal your Authentication UID. That is how the security
> rules know you are an admin. No custom claims or scripts are needed.

---

## Step 8 — Import the 66-player seed dataset

You do this **inside the game** — no scripts needed:

1. Open the game and go to **Admin** (`#/admin`).
2. Before connecting Firebase, the game runs in **Local Demo Mode** with all 66 players already loaded.
3. After connecting Firebase (Step 9), go to **Admin → Import / Export**.
4. Click **Export JSON** — this downloads all 66 seed players as a JSON file.
   (Alternatively, download `public/seed-players.json` from the project.)
5. Choose that JSON file in the **Import** picker, review the preview, and click **Import**.
6. Existing players are never overwritten.

> The seed file is also available at `/seed-players.json` on the deployed site.

---

## Step 9 — Connect the game to Firebase

Two options (pick one):

### Option A — Paste the config in the Admin Dashboard (easiest, no rebuild)

1. Open the game → **Admin → Firebase Setup**.
2. Paste the `firebaseConfig` object from Step 2 as JSON into the text box.
3. Click **Save & Reload**.
4. Click **Test Connection** — you should see "✅ Connection OK".

### Option B — Environment variables (for GitHub Pages deploys)

1. Copy `.env.example` values into **GitHub → Repository → Settings → Secrets and variables → Actions → New repository secret**, one per `VITE_FIREBASE_*` variable.
2. Push a new commit (or re-run the workflow) so the site rebuilds with the new values.

---

## Step 10 — Verify everything works

Run through this checklist:

1. **Game reads players:** open the game home — the demo banner should be gone, and Practice mode should load footballers.
2. **Admin login:** go to `#/admin`, sign in with the email/password from Step 7. You should reach the dashboard (not "unauthorized").
3. **Add a player:** Admin → Players → **Add Footballer** → fill the form → Save. Check it appears in the list.
4. **Edit/publish:** toggle Publish on a player, then open Practice mode — published players appear, drafts do not.
5. **Daily challenge:** Admin → Daily Challenges → pick today + a player → Schedule. Open the game → Daily Challenge shows that player.
6. **Unauthorized access test:** open the game in a private/incognito window, go to `#/admin`, try signing in with a **non-admin** email (create one in Authentication → Users *without* an `admins` document). You should be signed out with an unauthorized message, and Firestore writes must fail.
7. **Database connectivity:** Firestore → Data should show `players`, `dailyChallenges`, `settings`, `admins`, and `auditLog` collections after you use the admin panel.

---

## Common errors and fixes

| Symptom | Cause | Fix |
|---|---|---|
| "permission-denied" in the browser console | Rules not published, or you're not an admin | Publish `firestore.rules`; check the `admins/{uid}` document ID matches your Auth UID exactly |
| Admin login says unauthorized | No `admins` document for that UID | Repeat Step 7 — the document ID must be the UID, not an email |
| Game shows "Demo data mode" banner | No Firebase config saved | Admin → Firebase Setup → paste config → Save & Reload |
| "No published footballers yet" | Players imported as drafts, or import not done | Admin → Players → Publish, or re-import the seed JSON |
| Daily Challenge shows a different player than scheduled | Challenge is unpublished, or player was deleted | Check Daily Challenges list — publish it and ensure the player exists |
| Firebase: "API key not valid" | Config pasted incorrectly | Re-copy the config from Project settings → General → Your apps |
| Site works locally but not on GitHub Pages | Wrong base path or missing secrets | See `docs/DEPLOYMENT.md` |

---

## Security notes

- Never put Firebase **Admin SDK** credentials or service-account JSON in the browser. This app only uses the public web config, which is safe to ship.
- Admin authorization is enforced by Firestore Security Rules + the `admins` allowlist — not by hiding buttons.
- The creator credit **Fahmid Islam Fahad** is hardcoded in the app and cannot be changed from settings.
- As with any static browser game, determined players can inspect the page source. Treat scores as casual, not competitive-verified. A future Cloud Functions layer can validate daily results server-side (see `docs/DATABASE_SCHEMA.md`).

---

*Guess The Footballer — Created by Fahmid Islam Fahad*
