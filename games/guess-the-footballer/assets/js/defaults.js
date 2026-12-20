/**
 * Default game settings. The live values live in Firestore (settings/gameConfig)
 * and are merged over these defaults at runtime, so a fresh install works instantly
 * and every value can later be changed from the admin panel without redeploying.
 */

export const DEFAULT_SETTINGS = {
  gameTitle: "GUESS THE FOOTBALLER",
  heroHeading: "HOW WELL DO YOU KNOW FOOTBALL?",
  subtitle: "Think you know every football legend, rising star, and hidden gem? Prove it.",

  // Which game modes are available on the homepage.
  enabledModes: {
    classic: true,
    who: true,
    journey: true,
    nationality: true,
    position: true,
    endless: true
  },

  // Attempts per question, per mode.
  modeAttempts: {
    classic: 4,
    who: 5,
    journey: 3,
    nationality: 4,
    position: 4,
    endless: 2
  },

  hintsEnabled: true,
  skipEnabled: true,
  allowNegative: false,

  // Scoring (see README for the formula).
  scoring: {
    byAttempt: [100, 75, 50, 25], // points for 1st, 2nd, 3rd, 4th correct attempt
    hintPenalty: 10,              // deducted per hint used
    skip: 0,                      // points awarded for a skipped question
    difficultyBonus: { easy: 0, medium: 10, hard: 20 } // endless-mode bonus
  },

  questionsPerSession: 10,

  daily: {
    enabled: true,
    questionCount: 5,
    difficulty: "medium" // easy | medium | hard | mixed
  },

  endless: {
    easyRounds: 5,   // first N questions are easy
    mediumRounds: 5  // next N are medium, then hard
  },

  soundDefault: false, // sound is OFF unless the player turns it on

  // "off"        → leaderboard shown as unavailable (default, safest)
  // "community"  → authenticated community leaderboard, clearly labelled "unverified"
  leaderboard: { mode: "off" },

  maintenanceMode: false,
  announcement: null // { title, body, active, createdAt }
};

/** Deep-merge a stored settings object over the defaults (arrays are replaced, objects merged). */
export function mergeSettings(stored) {
  const out = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  if (!stored || typeof stored !== "object") return out;
  for (const key of Object.keys(stored)) {
    const v = stored[key];
    if (v === undefined || v === null) continue;
    if (typeof v === "object" && !Array.isArray(v) && typeof out[key] === "object" && out[key] !== null && !Array.isArray(out[key])) {
      out[key] = { ...out[key], ...v };
    } else {
      out[key] = v;
    }
  }
  return out;
}

export const DIFFICULTIES = ["easy", "medium", "hard"];
export const POSITIONS = ["Goalkeeper", "Defender", "Midfielder", "Forward"];
