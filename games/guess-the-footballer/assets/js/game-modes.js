/**
 * Game mode registry. Each mode reuses the same engine — only the clue
 * sequence, attempts, question count and reveal policy differ.
 *
 * reveal: "auto"   → a clue unlocks automatically after every wrong guess
 *          "manual" → the player presses "Reveal clue" (costs nothing, but
 *                     fewer clues are available before attempts run out)
 */

export const MODES = [
  {
    id: "classic",
    num: "01",
    title: "Classic Guess",
    tagline: "A mystery footballer. Progressive clues. Get it right before your attempts run out.",
    icon: "classic",
    attemptsKey: "classic",
    questionCount: 10,
    difficulty: null, // random from full pool
    reveal: "auto",
    hint: true,
    skip: true,
    clueKeys: ["nationality", "position", "club", "shirtNumber", "achievement"],
    accent: "var(--accent)"
  },
  {
    id: "who",
    num: "02",
    title: "Who Am I?",
    tagline: "Career facts appear one by one. Reveal as many as you need — each guess counts.",
    icon: "who",
    attemptsKey: "who",
    questionCount: 8,
    difficulty: null,
    reveal: "manual",
    hint: true,
    skip: true,
    clueKeys: ["achievement", "clubJourney", "birthYear", "position", "nationality"],
    accent: "#4cc9f0"
  },
  {
    id: "journey",
    num: "03",
    title: "Club Journey",
    tagline: "Follow the path of clubs through a player's career and name the traveller.",
    icon: "journey",
    attemptsKey: "journey",
    questionCount: 8,
    difficulty: null,
    reveal: "auto",
    hint: true,
    skip: true,
    clueKeys: ["clubJourneyStep", "shirtNumber", "nationality"],
    accent: "#f4a261"
  },
  {
    id: "nationality",
    num: "04",
    title: "Nationality Challenge",
    tagline: "Nationality first, then the supporting hints. Rep your country, find your player.",
    icon: "nationality",
    attemptsKey: "nationality",
    questionCount: 8,
    difficulty: null,
    reveal: "auto",
    hint: true,
    skip: true,
    clueKeys: ["nationality", "position", "club", "birthYear"],
    accent: "#e76f51"
  },
  {
    id: "position",
    num: "05",
    title: "Position & Clues",
    tagline: "Position, playing style and silverware — decode the profile, name the star.",
    icon: "position",
    attemptsKey: "position",
    questionCount: 8,
    difficulty: null,
    reveal: "auto",
    hint: true,
    skip: true,
    clueKeys: ["position", "playingStyle", "achievement", "club"],
    accent: "#9b5de5"
  },
  {
    id: "endless",
    num: "06",
    title: "Endless Mode",
    tagline: "One life. Difficulty ramps from easy to hard. How long can your streak survive?",
    icon: "endless",
    attemptsKey: "endless",
    questionCount: Infinity,
    difficulty: "ramp",
    reveal: "auto",
    hint: true,
    skip: false,
    clueKeys: ["nationality", "position", "club"],
    accent: "#ffd166",
    endless: true
  }
];

export const MODE_MAP = Object.fromEntries(MODES.map((m) => [m.id, m]));

export function getMode(id) {
  return MODE_MAP[id] || MODE_MAP.classic;
}

export function enabledModes(settings) {
  const en = (settings && settings.enabledModes) || {};
  return MODES.filter((m) => en[m.id] !== false);
}

export const MODE_ICONS = {
  classic: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/><path d="M8.5 11h5M11 8.5v5"/></svg>`,
  who: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5"/><path d="M18 3.5c1.5.8 2.5 2.2 2.5 4"/></svg>`,
  journey: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18h5a3.5 3.5 0 0 0 0-7h-3a3.5 3.5 0 0 1 0-7h5"/></svg>`,
  nationality: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9S14.5 18.3 12 21c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/></svg>`,
  position: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M12 3v4M9 11h6M9 15h6"/></svg>`,
  endless: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 8.5a5 5 0 0 0-7 0L8.5 10a3.5 3.5 0 0 0 0 5l1.5 1.5a5 5 0 0 0 7 0l2-2a5 5 0 0 0 0-7l-1.5-1.5z"/><path d="M6.5 15.5a5 5 0 0 0 7 0L15 14a3.5 3.5 0 0 0 0-5l-1.5-1.5a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 0 7l1.5 1.5z"/></svg>`
};
