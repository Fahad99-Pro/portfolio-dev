// Combined seed dataset (66 footballers). Also exported as public/seed-players.json.
import { seedA } from './seedA.js';
import { seedB } from './seedB.js';

export const seedPlayers = [...seedA, ...seedB];
