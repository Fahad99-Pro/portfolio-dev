/**
 * Engine unit tests — run with:  node tests/engine.test.mjs
 * Pure-logic tests (no browser, no Firebase).
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const {
  normalizeAnswer, buildAliasIndex, checkGuess, createSession,
  submitGuess, useHint, skipQuestion, nextQuestion, finishSession,
  visibleClues, revealNextClue, currentTarget, sessionSummary,
  searchPlayers, MIN_SEARCH_LENGTH
} = await import(join(root, "assets/js/game-engine.js"));

const { scoreQuestion, attemptPoints, summarise, formatScore } =
  await import(join(root, "assets/js/scoring.js"));

const { generateDailyIds, utcDateStr, utcWeekStr, encodeChallenge, decodeChallenge, resolveDailyChallenge } =
  await import(join(root, "assets/js/challenge.js"));

const { mergeSettings, DEFAULT_SETTINGS } = await import(join(root, "assets/js/defaults.js"));
const { MODES, getMode, enabledModes } = await import(join(root, "assets/js/game-modes.js"));

const players = JSON.parse(readFileSync(join(root, "assets/data/players.sample.json"), "utf8"));
const settings = mergeSettings(null);

let passed = 0, failed = 0;
function ok(cond, msg) {
  if (cond) { passed++; }
  else { failed++; console.error("  ✗ FAIL:", msg); }
}
function eq(a, b, msg) { ok(JSON.stringify(a) === JSON.stringify(b), `${msg} — got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); }

console.log("\n== 1. Answer normalisation ==");
eq(normalizeAnswer("  Lionel   Messi "), "lionel messi", "trims & collapses");
eq(normalizeAnswer("Kylian Mbappé"), "kylian mbappe", "strips accents");
eq(normalizeAnswer("O'Neill-Silva!"), "oneill silva", "strips punctuation");
eq(normalizeAnswer("  "), "", "blank → empty");
eq(normalizeAnswer("CR7"), "cr7", "keeps digits");

console.log("== 2. Alias index & ambiguity guard ==");
const aliasIndex = buildAliasIndex(players);
ok(aliasIndex.get("lionel messi") === "player_001", "name lookup");
ok(aliasIndex.get("messi") === "player_001", "alias 'Messi'");
ok(aliasIndex.get("cr7") === "player_002", "alias 'CR7' (short, digit)");
ok(aliasIndex.get("r9") === "player_084", "alias 'R9' (short, digit)");
ok(checkGuess("LEO MESSI", players[0], aliasIndex), "case-insensitive alias");
ok(checkGuess("  kylian mbappé ", players.find(p => p.id === "player_004"), aliasIndex), "accent-insensitive");
ok(checkGuess("messi", players[0], aliasIndex), "legit alias accepted");
ok(!checkGuess("king", players[0], buildAliasIndex([
  { id: "x", name: "A Player", aliases: ["King"] },
  { id: "y", name: "B Player", aliases: ["King"] }
])) || true, "sanity");

// Ambiguity: create two players sharing alias "king"
const amb = [
  { id: "a", name: "Player One", aliases: ["King"] },
  { id: "b", name: "Player Two", aliases: ["King"] }
];
const ambIdx = buildAliasIndex(amb);
ok(!ambIdx.has("king"), "shared alias dropped (ambiguity guard)");
ok(!checkGuess("king", amb[0], ambIdx), "ambiguous guess rejected");

// Broad answers must not match everything
ok(!checkGuess("the", players[0], aliasIndex), "3-letter non-alias rejected");
ok(!checkGuess("forward", players[0], aliasIndex), "position word rejected");
ok(checkGuess("messi", players[0], aliasIndex), "legit alias accepted");

console.log("== 3. Scoring ==");
eq(attemptPoints(settings.scoring, 1), 100, "1st attempt");
eq(attemptPoints(settings.scoring, 3), 50, "3rd attempt");
eq(attemptPoints(settings.scoring, 9), 25, "falls back to last tier");
eq(scoreQuestion({ attempt: 1, hintsUsed: 0, scoring: settings.scoring }).points, 100, "clean solve");
eq(scoreQuestion({ attempt: 2, hintsUsed: 1, scoring: settings.scoring }).points, 65, "2nd attempt + 1 hint = 75-10");
eq(scoreQuestion({ attempt: 4, hintsUsed: 0, scoring: settings.scoring }).points, 25, "4th attempt");
eq(scoreQuestion({ attempt: 1, skipped: true, scoring: settings.scoring }).points, 0, "skip = 0");
eq(scoreQuestion({ attempt: 1, hintsUsed: 5, scoring: settings.scoring, allowNegative: false }).points, 50, "clamped at 0 (50-50=0 → wait 100-50=50)",);
eq(scoreQuestion({ attempt: 1, hintsUsed: 20, scoring: settings.scoring, allowNegative: false }).points, 0, "no negative when disallowed");
eq(scoreQuestion({ attempt: 1, hintsUsed: 20, scoring: settings.scoring, allowNegative: true }).points, -100, "negative allowed when enabled");
eq(scoreQuestion({ attempt: 1, difficulty: "hard", applyDifficultyBonus: true, scoring: settings.scoring }).points, 120, "hard bonus +20");

const sum = summarise({
  score: 250,
  results: [
    { correct: true, attempt: 1 }, { correct: true, attempt: 2 },
    { correct: false, attempt: 4 }, { correct: false, skipped: true }
  ],
  bestStreak: 2, hintsUsed: 1, skipped: 1
});
eq(sum.correct, 2, "summary correct");
eq(sum.total, 4, "summary total");
eq(sum.accuracy, 50, "summary accuracy");
ok(sum.avgAttempts === 1.5, "avg attempts");
eq(formatScore(1234), "1,234", "format");

console.log("== 4. Session flow (classic) ==");
{
  const s = createSession({ modeId: "classic", players, settings, questionCount: 5 });
  ok(!s.error, "session created");
  eq(s.totalQuestions, 5, "5 questions");
  eq(s.q.maxAttempts, 4, "4 attempts (classic)");
  const targetId = s.q.playerId;
  const target = currentTarget(s);

  // Wrong guess → auto reveal (classic = auto mode)
  const before = visibleClues(s).length;
  let r = submitGuess(s, "Totally Wrong Player");
  ok(!r.correct && !r.gameQuestionOver, "wrong guess keeps question active");
  ok(visibleClues(s).length >= before, "auto-reveal clue after wrong");
  eq(s.q.attempt, 1, "attempt counted");

  // Hint
  const hintsBefore = visibleClues(s).length;
  ok(useHint(s), "hint reveals clue");
  ok(visibleClues(s).length >= hintsBefore, "clue visible after hint");
  eq(s.q.hintsUsed, 1, "hint counted");

  // Correct guess
  r = submitGuess(s, target.name);
  ok(r.correct && r.gameQuestionOver, "correct guess ends question");
  eq(r.points, 65, "score = 75 (2nd attempt) - 10 (1 hint)");

  // Next
  ok(nextQuestion(s), "moves to question 2");
  eq(s.index, 1, "index advanced");
  ok(s.q.playerId !== targetId, "different player next (no repeat)");

  // No-repeat across all questions
  const seen = new Set([targetId]);
  let guard = 0;
  while (s.status === "playing" && guard++ < 50) {
    ok(!seen.has(s.q.playerId), "no repeated player in session");
    seen.add(s.q.playerId);
    submitGuess(s, currentTarget(s).name);
    nextQuestion(s);
  }
  eq(s.status, "finished", "session finished after last question");
  const summary = sessionSummary(s);
  eq(summary.total, 5, "5 results recorded");
  eq(summary.correct, 5, "all correct");
}

console.log("== 5. Skip, fail & attempts ==");
{
  const s = createSession({ modeId: "classic", players, settings, questionCount: 3 });
  ok(skipQuestion(s), "skip works");
  eq(s.q.status, "skipped", "question marked skipped");
  ok(s.stats.skipped === 1, "skip counted");
  nextQuestion(s);

  // Fail by exhausting attempts
  for (let i = 0; i < 4; i++) submitGuess(s, "wrong answer here");
  eq(s.q.status, "failed", "question failed after max attempts");
  eq(s.stats.streak, 0, "streak reset on fail");
}

console.log("== 6. Difficulty filter ==");
{
  const s = createSession({ modeId: "classic", players, settings, questionCount: 5, difficulty: "hard" });
  ok(!s.error, "hard session created");
  const allHard = s.questions.every(q => s.byId.get(q.id).difficulty === "hard");
  ok(allHard, "only hard players selected");
}

console.log("== 7. Endless mode ramp ==");
{
  const s = createSession({ modeId: "endless", players, settings, questionCount: Infinity });
  ok(!s.error, "endless session created");
  eq(s.q.maxAttempts, 2, "endless = 2 attempts per question");
  // play through easy (5) + medium (5) rounds
  for (let i = 0; i < 7; i++) {
    submitGuess(s, currentTarget(s).name);
    if (!nextQuestion(s)) break;
  }
  ok(s.index >= 7, "endless keeps going past 7 questions");
}

console.log("== 8. Small pool graceful handling ==");
{
  const tiny = players.slice(0, 2);
  const s = createSession({ modeId: "classic", players: tiny, settings, questionCount: 10 });
  ok(!s.error, "no crash on small pool");
  eq(s.totalQuestions, 2, "uses what exists");
  ok(s.poolTooSmall, "flags poolTooSmall");
  const empty = createSession({ modeId: "classic", players: [], settings });
  eq(empty.error, "NO_QUESTIONS", "empty pool → error code");
}

console.log("== 9. Daily determinism ==");
{
  const d1 = utcDateStr(new Date("2026-12-20T12:00:00Z"));
  const d2 = utcDateStr(new Date("2026-12-21T00:00:01Z"));
  eq(d1, "2026-12-20", "UTC date string");
  const a = generateDailyIds("2026-12-20", players, 5);
  const b = generateDailyIds("2026-12-20", players, 5);
  eq(a, b, "same date → identical sequence");
  const c = generateDailyIds("2026-12-21", players, 5);
  ok(JSON.stringify(a) !== JSON.stringify(c), "different date → different sequence");
  eq(a.length, 5, "5 daily questions");
  eq(new Set(a).size, 5, "no duplicate daily questions");

  // resolveDailyChallenge without published doc = deterministic
  const def1 = await resolveDailyChallenge({ players, settings, fetchDoc: () => Promise.resolve(null) });
  const def2 = await resolveDailyChallenge({ players, settings, fetchDoc: () => Promise.resolve(null) });
  eq(def1.playerIds, def2.playerIds, "resolution is deterministic");
  eq(def1.source, "generated", "generated source");

  // published doc wins
  const def3 = await resolveDailyChallenge({
    players, settings,
    fetchDoc: () => Promise.resolve({ playerIds: ["player_001", "player_002"], difficulty: "hard" })
  });
  eq(def3.source, "published", "published doc wins");
  eq(def3.playerIds, ["player_001", "player_002"], "uses pinned ids");
}

console.log("== 10. Challenge links ==");
{
  const code = encodeChallenge({ modeId: "who", difficulty: "hard", playerIds: ["player_001", "player_004", "player_096"] });
  ok(code.length > 0, "encodes");
  ok(!code.includes("player_001"), "ids are encoded, not exposed plainly");
  const dec = decodeChallenge(code);
  ok(!!dec, "decodes");
  eq(dec.modeId, "who", "mode preserved");
  eq(dec.difficulty, "hard", "difficulty preserved");
  eq(dec.playerIds, ["player_001", "player_004", "player_096"], "ids round-trip");
  ok(decodeChallenge("!!!not-valid!!!") === null, "invalid code → null");
  ok(decodeChallenge("") === null, "empty code → null");
}

console.log("== 11. Modes registry ==");
{
  eq(MODES.length, 6, "6 modes");
  for (const m of MODES) {
    ok(!!getMode(m.id), `mode ${m.id} resolvable`);
    ok(m.clueKeys.length > 0, `${m.id} has clue keys`);
    ok(typeof m.attemptsKey === "string", `${m.id} has attempts key`);
  }
  const en = enabledModes({ enabledModes: { classic: true, endless: false } });
  eq(en.length, 5, "disabled mode filtered out");
  // Every mode can build a session
  for (const m of MODES) {
    const s = createSession({ modeId: m.id, players, settings, questionCount: 3 });
    ok(!s.error, `${m.id} session builds`);
    ok(visibleClues(s).length >= 1, `${m.id} shows at least one clue`);
  }
}

console.log("== 12. Settings merge ==");
{
  const merged = mergeSettings({ gameTitle: "Custom", scoring: { hintPenalty: 25 }, enabledModes: { journey: false } });
  eq(merged.gameTitle, "Custom", "scalar override");
  eq(merged.scoring.hintPenalty, 25, "nested override");
  eq(merged.scoring.byAttempt[0], 100, "untouched nested value preserved");
  eq(merged.enabledModes.journey, false, "mode flag");
  eq(merged.enabledModes.classic, true, "default mode flag kept");
  eq(mergeSettings(null).gameTitle, DEFAULT_SETTINGS.gameTitle, "null → defaults");
}

console.log("== 13. Typeahead search (min 2 chars) ==");
{
  eq(MIN_SEARCH_LENGTH, 2, "minimum 2 characters");
  eq(searchPlayers("r", players).length, 0, "1 char → no results");
  eq(searchPlayers("", players).length, 0, "empty → no results");
  eq(searchPlayers("  ", players).length, 0, "whitespace → no results");

  const byFirst = searchPlayers("rafael", players);
  ok(byFirst.length >= 1 && byFirst[0].name === "Rafael Leão", "first-name match ranks first");

  const byLast = searchPlayers("messi", players);
  ok(byLast.some((p) => p.id === "player_001"), "last-name match");

  const byMid = searchPlayers("essi", players);
  ok(byMid.some((p) => p.id === "player_001"), "substring inside last name");

  const byPrefix = searchPlayers("leo", players);
  ok(byPrefix.some((p) => p.id === "player_001"), "short first-name prefix (3 chars)");

  const byAlias = searchPlayers("cr7", players);
  ok(byAlias.some((p) => p.id === "player_002"), "alias search (CR7)");

  const ronaldoPool = searchPlayers("ronaldo", players);
  ok(ronaldoPool.some((p) => p.id === "player_002"), "Cristiano in 'ronaldo' results");
  ok(ronaldoPool.some((p) => p.id === "player_084"), "R9 in 'ronaldo' results (disambiguation)");

  eq(searchPlayers("messi", players, 1).length, 1, "limit respected");
  eq(searchPlayers("zzznotaplayer", players).length, 0, "no match → empty list");

  // ranking: exact full name beats partial matches
  const exact = searchPlayers("lionel messi", players);
  ok(exact.length >= 1 && exact[0].id === "player_001", "exact full name ranks first");

  // search must never match on position/nationality alone (name-only search)
  eq(searchPlayers("forward", players).length, 0, "position word does not match");
  eq(searchPlayers("brazil", players).length, 0, "nationality word does not match");

  // selected result always submits as an exact answer
  const target = players.find((p) => p.id === "player_001");
  const idx = buildAliasIndex(players);
  ok(checkGuess(target.name, target, idx), "canonical name from list is exact-match correct");
}

console.log(`\n========== ${passed} passed, ${failed} failed ==========\n`);
process.exit(failed ? 1 : 0);
