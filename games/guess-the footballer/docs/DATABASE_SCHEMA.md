# Database Schema — Guess The Footballer

**Created by Fahmid Islam Fahad**

Primary database: **Cloud Firestore**. All dates/times are ISO-8601 strings.
Daily challenges use **UTC** dates (`YYYY-MM-DD`).

## Collection: `players`

One document per footballer. Document ID = stable slug (e.g. `lionel-messi`).

| Field | Type | Notes |
|---|---|---|
| `name` | string | Full name (required) |
| `shortName` | string | Common short name |
| `aliases` | string[] | Nicknames / alternate names |
| `acceptedAnswers` | string[] | Extra accepted guesses (normalized at match time) |
| `nationality` | string | e.g. `Argentina` (required) |
| `nationalityCode` | string | ISO code, e.g. `ARG` |
| `flag` | string | Flag emoji |
| `dateOfBirth` | string | `YYYY-MM-DD` |
| `position` | string | Primary position (required) |
| `secondaryPositions` | string[] | |
| `currentClub` | string \| null | Null when retired / no club |
| `formerClubs` | string[] | |
| `achievements` | string[] | Shown on the results screen |
| `biography` | string | Short description |
| `imageUrl` | string \| null | Licensed image URL; null = initials avatar |
| `imageCredit` | string \| null | Attribution |
| `imageSource` | string \| null | Where the image came from |
| `difficulty` | string | `easy` \| `medium` \| `hard` \| `expert` |
| `tags` | string[] | |
| `clues` | object[] | Ordered clue objects (see below) |
| `isPublished` | boolean | Only published players are readable by the public |
| `isFeatured` | boolean | |
| `isRetired` | boolean | |
| `createdAt` / `updatedAt` | string | ISO timestamps |

### Clue object

| Field | Type | Notes |
|---|---|---|
| `clueId` | string | Stable per-clue ID |
| `category` | string | Nationality / Position / Club / Achievement / Career Fact / Custom |
| `text` | string | Clue text — must not contain the player's name |
| `order` | number | Reveal order (admin-configurable) |
| `enabled` | boolean | Disabled clues are skipped |

## Collection: `dailyChallenges`

Document ID = date (`YYYY-MM-DD`).

| Field | Type | Notes |
|---|---|---|
| `date` | string | `YYYY-MM-DD` (UTC) |
| `playerId` | string | References `players/{id}` |
| `title` | string | Display title |
| `difficulty` | string | Copied from the player at schedule time |
| `isPublished` | boolean | Only published challenges are readable by the public |
| `createdAt` / `updatedAt` | string | ISO timestamps |

If no published challenge exists for today, the game deterministically auto-assigns
one from published players (same for every visitor that day) instead of crashing.

## Collection: `settings`

Single document `settings/game`:

| Field | Type | Default |
|---|---|---|
| `gameName` | string | `Guess The Footballer` |
| `creatorCredit` | string | `Fahmid Islam Fahad` (permanent, locked in UI) |
| `scoring` | number[] | `[100, 80, 60, 40, 20]` |
| `maxAttempts` | number | `5` |
| `cluesPerRound` | number | `5` |
| `timezone` | string | `UTC` |
| `maintenanceMode` | boolean | `false` |
| `dailyChallengeEnabled` | boolean | `true` |
| `practiceModeEnabled` | boolean | `true` |
| `friendChallengeEnabled` | boolean | `true` |
| `defaultDifficulty` | string | `random` |

## Collection: `admins`

Document ID = **Firebase Auth UID**. Fields: `role: "admin"` (+ optional `email`, `createdAt`).
Created **manually in the Firebase Console only** — security rules deny all client writes.

## Collection: `auditLog`

Append-only admin activity log: `{ id, action, details, adminUid, at }`.
Admin-only read/write.

## Collection: `analytics` (optional, reserved)

Reserved for future privacy-conscious aggregates (total rounds, daily participation,
average score). **Not written from the browser** — intended for a future
Cloud Functions layer so public clients cannot forge data.

## Local storage (per-device, not Firestore)

| Key | Contents |
|---|---|
| `gtf_stats_v1` | Games, correct, scores, streaks, daily history |
| `gtf_recent` | Recently played practice players (avoid repeats) |
| `gtf_difficulty` | Chosen practice difficulty |
| `gtf_firebase_config` | Pasted Firebase web config (if Option A used) |
| `gtf_local_*` | Local Demo Mode data (players/daily/settings/audit) |

## Security model summary

See `firestore.rules`:

- Public read: `players` where `isPublished == true`, `dailyChallenges` where
  `isPublished == true`, `settings/game`.
- Admin write: requires Auth + `admins/{uid}` document.
- `admins`: read-own only, never writable from client.
- Player writes are additionally type-validated (name, clues list, difficulty enum).

## Game integrity note

This is a static browser game: the answer data must reach the client to render clues,
so scores are **casual, not verified**. For a future competitive version, add a
Cloud Functions endpoint that (a) serves clues without the answer, (b) validates
guesses server-side, and (c) writes verified daily results + analytics. The schema
above already supports that split.
