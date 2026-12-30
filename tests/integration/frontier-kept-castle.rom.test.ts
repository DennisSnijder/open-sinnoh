/** A Battle Castle challenge that the page is closed in, at every place it can be (frontier-kept.ts). */
import { describe } from 'vitest';
import { keptChallenge } from './frontier-kept.ts';

const SETUP = `party 0 platinum:SPECIES_GARCHOMP 100 platinum:MOVE_EARTHQUAKE platinum:MOVE_DRAGON_CLAW platinum:MOVE_FIRE_FANG platinum:MOVE_CRUNCH
party 1 platinum:SPECIES_METAGROSS 100 platinum:MOVE_METEOR_MASH platinum:MOVE_EARTHQUAKE platinum:MOVE_ZEN_HEADBUTT platinum:MOVE_BULLET_PUNCH
party 2 platinum:SPECIES_SALAMENCE 100 platinum:MOVE_DRAGON_CLAW platinum:MOVE_EARTHQUAKE platinum:MOVE_FLAMETHROWER platinum:MOVE_AERIAL_ACE
warp platinum:MAP_HEADER_BATTLE_CASTLE 6 9 left`;

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('Battle Castle, kept (OPENSINNOH_NDS_ROM)', () => {
  keptChallenge('singles', SETUP, [
    { menu: 0 },
    { app: 'party', keys: ['slot:0', 'menu:0', 'slot:1', 'menu:0', 'slot:2', 'menu:0', 'confirm'] },
    { yes: true },
    { yes: true },
    // What each visit buys is paid for: the opponent's CHECK, its LEVEL +5, and a berry for the first Pokémon.
    { menu: 1 },
    { app: 'castle', keys: [40, 'a', 'a', 'a', 'a', 'b', 'a'] },
    { menu: 1 },
    { app: 'castle', keys: [40, 'a', 'down', 'a', 'a', 'a', 'a', 'b', 'a'] },
    { menu: 0 },
    { app: 'castle', keys: [40, 'a', 'down', 'a', 'a', 'a', 'a', 120, 'a', 'b', 'a'] },
    { menu: 2 },
    { battle: 'win' },
    { menu: 3 },
    { yes: true },
  ], '61e1dc4b');
  keptChallenge('singles with a REST', SETUP, [
    { menu: 0 },
    { app: 'party', keys: ['slot:0', 'menu:0', 'slot:1', 'menu:0', 'slot:2', 'menu:0', 'confirm'] },
    { yes: true },
    { yes: true },
    // What each visit buys is paid for: the opponent's CHECK, its LEVEL +5, and a berry for the first Pokémon.
    { menu: 1 },
    { app: 'castle', keys: [40, 'a', 'a', 'a', 'a', 'b', 'a'] },
    { menu: 1 },
    { app: 'castle', keys: [40, 'a', 'down', 'a', 'a', 'a', 'a', 'b', 'a'] },
    { menu: 0 },
    { app: 'castle', keys: [40, 'a', 'down', 'a', 'a', 'a', 'a', 120, 'a', 'b', 'a'] },
    { menu: 2 },
    { battle: 'win' },
    // REST: the save, the title, and on from the lobby to the same menu.
    { menu: 2 },
    { yes: true },
    { menu: 0 },
    { menu: 2 },
    { battle: 'forfeit' },
    { yes: false },
  ]);
});
