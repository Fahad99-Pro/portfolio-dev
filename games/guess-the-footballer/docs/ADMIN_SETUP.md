# Admin Setup Guide — Guess The Footballer

**Created by Fahmid Islam Fahad**

## How admin access works

Admin access is **not** a hidden route or a password in the code. It is enforced by:

1. **Firebase Authentication** (email/password sign-in), and
2. An **allowlist document** in Firestore: `admins/{your-uid}`.

The Firestore Security Rules only allow writes (players, daily challenges, settings,
audit log) when the signed-in user's UID has a matching `admins` document.
The `admins` collection itself is **not writable from the browser**, so nobody can
promote themselves — you create the document manually in the Firebase Console.

## Create the first (and only) admin

1. Firebase Console → **Authentication → Sign-in method** → enable **Email/Password**.
2. **Authentication → Users → Add user** → create your admin email + password.
3. Copy the new user's **User UID**.
4. **Firestore Database → Data → Add collection** → `admins` → document ID = the UID → add field `role: "admin"` → Save.
5. Open the game → **Admin** (`#/admin`) → sign in with that email/password.

## Add more admins later

Repeat steps 2–4 for each additional admin. To revoke access, delete their
`admins/{uid}` document in the Console.

## Password reset

On the admin login screen, enter your email and click **Forgot password?** —
Firebase emails you a reset link.

## Local Demo Mode (before Firebase is connected)

Until a Firebase config is saved (Admin → Firebase Setup), the admin panel runs in
**Local Demo Mode**: data is stored in your browser's localStorage only, seeded with
66 players. Use it to explore the dashboard. It is clearly labelled and is **not**
shared with other visitors. Connect Firebase to go live.

## What admins can do

- **Players:** add, edit, delete, publish/unpublish, feature, set difficulty, manage
  aliases/accepted answers, edit the 5 clues (category, text, order, enable/disable,
  reorder with ↑/↓), preview the player as it appears in-game.
- **Daily Challenges:** schedule by date (UTC), preview clues, publish/unpublish, remove.
  If a date has no scheduled challenge, the game auto-assigns one deterministically.
- **Import/Export:** JSON/CSV import with validation + preview (never overwrites),
  JSON/CSV export, sample templates.
- **Settings:** scoring table, max attempts, clues per round, mode toggles,
  maintenance mode, default difficulty. The creator credit is permanent and locked.
- **Audit Log:** every create/edit/delete/publish/schedule/settings change is recorded
  with timestamp and admin UID.

## Security reminders

- Never share your admin email/password.
- Never publish test-mode Firestore rules.
- The game never exposes admin controls to public players.
