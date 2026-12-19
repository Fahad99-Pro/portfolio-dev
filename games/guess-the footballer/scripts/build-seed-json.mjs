// Generates public/seed-players.json from src/data/seed.js.
// Run: npm run seed:json
import { writeFileSync } from 'node:fs';
import { seedPlayers } from '../src/data/seed.js';

writeFileSync('public/seed-players.json', JSON.stringify(seedPlayers, null, 2));
console.log(`Wrote ${seedPlayers.length} players to public/seed-players.json`);
