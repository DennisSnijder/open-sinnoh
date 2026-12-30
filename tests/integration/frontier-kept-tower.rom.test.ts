/** A Battle Tower challenge that the page is closed in, at every place it can be (frontier-kept.ts). */
import { describe } from 'vitest';
import { keptChallenge } from './frontier-kept.ts';

const SETUP = `party 0 platinum:SPECIES_GARCHOMP 60 platinum:MOVE_EARTHQUAKE platinum:MOVE_DRAGON_CLAW
party 1 platinum:SPECIES_LUCARIO 55 platinum:MOVE_AURA_SPHERE
party 2 platinum:SPECIES_STARAPTOR 52 platinum:MOVE_BRAVE_BIRD
warp platinum:MAP_HEADER_BATTLE_TOWER 15 6 up`;

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('Battle Tower, kept (OPENSINNOH_NDS_ROM)', () => {
  keptChallenge('singles', SETUP, [
    { menu: 0 },
    { menu: 0 },
    { app: 'party', keys: ['slot:0', 'menu:0', 'slot:1', 'menu:0', 'slot:2', 'menu:0', 'confirm'] },
    { yes: true },
    { yes: true },
    { battle: 'win' },
    { menu: 0 },
    { battle: 'win' },
    { menu: 0 },
    { battle: 'forfeit' },
    { yes: false },
  ], 'f248f1f4');
  keptChallenge('singles with a REST', SETUP, [
    { menu: 0 },
    { menu: 0 },
    { app: 'party', keys: ['slot:0', 'menu:0', 'slot:1', 'menu:0', 'slot:2', 'menu:0', 'confirm'] },
    { yes: true },
    { yes: true },
    { battle: 'win' },
    // REST: the save, the title, and on from the lobby to the same menu.
    { menu: 2 },
    { yes: true },
    { menu: 0 },
    { battle: 'forfeit' },
    { yes: false },
  ]);
  keptChallenge(
    'doubles',
    `${SETUP.split('\n').slice(0, 3).join('\n')}
party 3 platinum:SPECIES_GYARADOS 55 platinum:MOVE_WATERFALL
warp platinum:MAP_HEADER_BATTLE_TOWER 15 6 up`,
    [
      { menu: 0 },
      { menu: 1 },
      { app: 'party', keys: ['slot:0', 'menu:0', 'slot:1', 'menu:0', 'slot:2', 'menu:0', 'slot:3', 'menu:0', 'confirm'] },
      { yes: true },
      { yes: true },
      { battle: 'win' },
      { menu: 3 },
      { yes: true },
    ],
  );
  // The Battle Salon is walked in: the challenge is kept there too, with the partner still to be picked.
  keptChallenge(
    'multi with a partner',
    `party 0 platinum:SPECIES_GARCHOMP 60 platinum:MOVE_EARTHQUAKE platinum:MOVE_DRAGON_CLAW
party 1 platinum:SPECIES_LUCARIO 55 platinum:MOVE_AURA_SPHERE
set flag platinum:FLAG_TRAVELED_WITH_MIRA true
warp platinum:MAP_HEADER_BATTLE_TOWER 11 6 up`,
    [
      { menu: 0 },
      { yes: false },
      { app: 'party', keys: ['slot:0', 'menu:0', 'slot:1', 'menu:0', 'confirm'] },
      { yes: true },
      { yes: true },
      { walk: 'left', to: [5, 4] },
      { walk: 'down', to: [5, 6] },
      { talk: 'left' },
      { yes: true },
      { battle: 'win' },
      { menu: 3 },
      { yes: true },
    ],
  );
  // Palmer, the seventh of a third round carried on from REST: his words and the cut-in before him.
  keptChallenge(
    'against Palmer',
    `${SETUP.split('\n').slice(0, 3).join('\n')}
set state frontier {"bp":0,"towerFlags":256,"towerRooms":[2,0,0,0,0,0],"towerStreaks":[{"record":14,"latest":14},{"record":0,"latest":0},{"record":0,"latest":0},{"record":0,"latest":0},{"record":0,"latest":0}],"towerSave":{"inProgress":true,"mode":0,"nextOpponent":7,"slots":[0,1,2,255],"trainers":[100,101,102,103,104,105,305,65535,65535,65535,65535,65535,65535,65535],"seed":12345,"partner":0}}
set var platinum:VAR_BATTLE_TOWER_LOBBY_LOAD_ACTION 2
warp platinum:MAP_HEADER_BATTLE_TOWER 15 6 up`,
    [{ menu: 0 }, { battle: 'forfeit' }, { yes: false }],
  );
});
