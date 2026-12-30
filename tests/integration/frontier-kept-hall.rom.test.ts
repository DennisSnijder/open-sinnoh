/** A Battle Hall challenge that the page is closed in, at every place it can be (frontier-kept.ts). */
import { describe } from 'vitest';
import { keptChallenge } from './frontier-kept.ts';

const SETUP = `party 0 platinum:SPECIES_GARCHOMP 100 platinum:MOVE_EARTHQUAKE platinum:MOVE_DRAGON_CLAW platinum:MOVE_FIRE_FANG platinum:MOVE_CRUNCH
warp platinum:MAP_HEADER_BATTLE_HALL 7 9 left`;

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('Battle Hall, kept (OPENSINNOH_NDS_ROM)', () => {
  keptChallenge('singles', SETUP, [
    { menu: 0 },
    { app: 'party', keys: ['slot:0', 'menu:0', 'confirm'] },
    { yes: true },
    { yes: true },
    { app: 'hall-board', keys: [10, 'cell:0', 10, 'entry:0'] },
    { battle: 'win' },
    { menu: 0 },
    { app: 'hall-board', keys: [10, 'cell:1', 10, 'entry:0'] },
    { battle: 'win' },
    { menu: 3 },
    { yes: true },
  ], '8b778658');
  keptChallenge('singles with a REST', SETUP, [
    { menu: 0 },
    { app: 'party', keys: ['slot:0', 'menu:0', 'confirm'] },
    { yes: true },
    { yes: true },
    { app: 'hall-board', keys: [10, 'cell:0', 10, 'entry:0'] },
    { battle: 'win' },
    // REST: the save, the title, and on from the lobby to the same menu.
    { menu: 2 },
    { yes: true },
    { menu: 0 },
    { app: 'hall-board', keys: [10, 'cell:1', 10, 'entry:0'] },
    { battle: 'forfeit' },
    { yes: false },
  ]);
});
