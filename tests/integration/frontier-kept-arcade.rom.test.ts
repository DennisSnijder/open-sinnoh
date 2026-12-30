/** A Battle Arcade challenge that the page is closed in, at every place it can be (frontier-kept.ts). */
import { describe } from 'vitest';
import { keptChallenge } from './frontier-kept.ts';

const SETUP = `party 0 platinum:SPECIES_GARCHOMP 100 platinum:MOVE_EARTHQUAKE platinum:MOVE_DRAGON_CLAW platinum:MOVE_FIRE_FANG platinum:MOVE_CRUNCH
party 1 platinum:SPECIES_METAGROSS 100 platinum:MOVE_METEOR_MASH platinum:MOVE_EARTHQUAKE platinum:MOVE_ZEN_HEADBUTT platinum:MOVE_BULLET_PUNCH
party 2 platinum:SPECIES_SALAMENCE 100 platinum:MOVE_DRAGON_CLAW platinum:MOVE_EARTHQUAKE platinum:MOVE_FLAMETHROWER platinum:MOVE_AERIAL_ACE
warp platinum:MAP_HEADER_BATTLE_ARCADE 14 6 up`;

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('Battle Arcade, kept (OPENSINNOH_NDS_ROM)', () => {
  keptChallenge('singles', SETUP, [
    { menu: 0 },
    { app: 'party', keys: ['slot:0', 'menu:0', 'slot:1', 'menu:0', 'slot:2', 'menu:0', 'confirm'] },
    { yes: true },
    { yes: true },
    { app: 'arcade', keys: [{ stop: 37 }] },
    { battle: 'win' },
    { menu: 0 },
    { app: 'arcade', keys: [{ stop: 53 }] },
    { battle: 'forfeit' },
    { yes: false },
  ], '63acfd0f');
  keptChallenge('singles with a REST', SETUP, [
    { menu: 0 },
    { app: 'party', keys: ['slot:0', 'menu:0', 'slot:1', 'menu:0', 'slot:2', 'menu:0', 'confirm'] },
    { yes: true },
    { yes: true },
    { app: 'arcade', keys: [{ stop: 37 }] },
    { battle: 'win' },
    // REST: the save, the title, and on from the lobby to the same menu.
    { menu: 2 },
    { yes: true },
    { menu: 0 },
    { app: 'arcade', keys: [{ stop: 53 }] },
    { battle: 'forfeit' },
    { yes: false },
  ]);
});
