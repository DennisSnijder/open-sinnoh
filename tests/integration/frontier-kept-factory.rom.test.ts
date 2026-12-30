/** A Battle Factory challenge that the page is closed in, at every place it can be (frontier-kept.ts). */
import { describe } from 'vitest';
import { keptChallenge } from './frontier-kept.ts';

const SETUP = `party 0 platinum:SPECIES_GARCHOMP 60 platinum:MOVE_EARTHQUAKE
warp platinum:MAP_HEADER_BATTLE_FACTORY 21 7 up`;

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('Battle Factory, kept (OPENSINNOH_NDS_ROM)', () => {
  keptChallenge('singles', SETUP, [
    { menu: 0 },
    { menu: 0 },
    { yes: true },
    { yes: true },
    { app: 'factory', keys: [60, 'ball:3', 'entry:1', 'ball:4', 'entry:1', 'ball:5', 'entry:1', 'entry:0'] },
    { battle: 'win' },
    { menu: 0 },
    { yes: true },
    { app: 'factory', keys: [60, 'ball:0', 'entry:1', 'ball:0', 'entry:1', 'entry:0'] },
    { battle: 'forfeit' },
    { yes: false },
  ], 'c001a4fd');
  keptChallenge('singles with a REST', SETUP, [
    { menu: 0 },
    { menu: 0 },
    { yes: true },
    { yes: true },
    { app: 'factory', keys: [60, 'ball:3', 'entry:1', 'ball:4', 'entry:1', 'ball:5', 'entry:1', 'entry:0'] },
    { battle: 'win' },
    // REST: the save, the title, and on from the lobby to the same menu.
    { menu: 2 },
    { yes: true },
    { menu: 0 },
    { yes: true },
    { app: 'factory', keys: [60, 'ball:0', 'entry:1', 'ball:0', 'entry:1', 'entry:0'] },
    { battle: 'forfeit' },
    { yes: false },
  ]);
});
