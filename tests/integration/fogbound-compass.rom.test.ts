/**
 * The Fogbound Valley's Mist Compass (packs/fogbound-valley/poketch/compass.ts, a mod Pokétch app run in the sandbox),
 * headless (OPENSINNOH_NDS_ROM): the elder lends it at the quest's start (on the Pokétch after the Digital Watch, app
 * 26). Its needle seeks what the quest needs next in each zone: Corwin's lost notebook, then the cave; the nearest
 * carving not yet copied, then the Hollow's north door; the Fogwood's true path turn by turn, then the glade (or back
 * to the Hollow for a missing verse), then the lake; the next shrine stone; the jetty, then the waiting dragon; the
 * way out; the elder. The elder takes it back in the epilogue, its saved state with it. Replays run from one
 * seed with a save round trip.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { readPackFolder, type PackData } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { createGame, gameDriver } from '@opensinnoh/game';
import { DETERMINISM, runReplay } from '../replay.ts';
import { createApp, createPoketch } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { loadSandboxEngine } from '@opensinnoh/sandbox';
import { HGSS_STAND_IN } from '../hgss-stand-in.ts';
import { romSlice } from '../rom.ts';

const romPath = process.env.OPENSINNOH_NDS_ROM;
const MOD = 'fogbound-valley';
const ROUTE = 'platinum:MAP_HEADER_ROUTE_210_NORTH';
const QUEST = `${MOD}:VAR_FOGBOUND_QUEST`;
const COMPASS = `${MOD}:MIST_COMPASS`;
const WATCH = 'platinum:POKETCH_APPID_DIGITALWATCH';

type Dir = 'up' | 'down' | 'left' | 'right';
const walk = (...legs: [Dir, number, number][]) => legs.map(([d, x, z]) => `+0 press ${d}\nuntil position ${x} ${z} 300\n+0 release ${d}\nuntil idle 300`).join('\n');
const talk = '+1 press a\n+1 release a\nuntil message';
/** The Pokétch's DOWN half (decomp sMainPoketchButtons): the next app, shown once the screen has closed and opened. */
const NEXT_APP = '+1 touch 240 128\n+2 untouch\n+20 assert state poketchView.cover 0';
const needle = (target: string, bearing: number, steps: number) =>
  `+1 assert state poketchView.info.target "${target}"\n+0 assert state poketchView.info.bearing ${bearing}\n+0 assert state poketchView.info.steps ${steps}`;
const POKETCH = `set state poketch.enabled true
set state poketch.apps ["${WATCH}"]
set state poketch.current "${WATCH}"`;
/** In `zone` at (x, z) with the Compass lent and on the screen, the quest at `quest`, `more` setup lines first. */
const at = (zone: string, x: number, z: number, quest: number, ...more: string[]) => `set var ${QUEST} ${quest}
set var ${MOD}:VAR_FOGBOUND_ARRIVED 1
set flag ${MOD}:FLAG_HAS_COMPASS true
${more.join('\n')}
${POKETCH}
set state poketch.apps ["${WATCH}","${COMPASS}"]
set state poketch.current "${COMPASS}"
warp ${zone.includes(':') ? zone : `${MOD}:${zone}`} ${x} ${z} up
+0 wild flee
until idle`;
const verses = ['DUSK', 'NOON', 'DAWN'].map((v) => `set flag ${MOD}:FLAG_VERSE_${v} true`);

// Each walks a whole area (the replay and its round trip): over the usual minute on a busy machine.
describe.skipIf(!romPath)('the Mist Compass (OPENSINNOH_NDS_ROM)', { timeout: 180_000 }, () => {
  let base: PackData;
  const modDir = join(import.meta.dirname, `../../packs/${MOD}`);
  const mod = readPackFolder((p) => (existsSync(join(modDir, p)) ? readFileSync(join(modDir, p), 'utf8') : undefined), `packs/${MOD}`);
  beforeAll(() => {
    ({ pack: base } = romSlice());
  }, 60_000);

  const play = async (replay: string) => {
    const g = createGame({
      packs: [base, HGSS_STAND_IN, mod],
      createWorld,
      createScriptRunner,
      createBattle,
      createApp,
      createPoketch,
      seed: 1,
      now: () => '2026-01-01T00:00:00.000Z',
      modFiles: async (ref) => readFileSync(join(modDir, ref.slice(`${MOD}:`.length)), 'utf8'),
      modSandbox: loadSandboxEngine,
      modAppFailed: (app, e) => {
        throw new Error(`${app.id} failed: ${e.message}`);
      },
    });
    await g.loadModCode();
    const result = await runReplay(gameDriver(g), replay, { registries: g.registries, seed: 1 });
    expect(result.error).toBeUndefined();
    expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
    return g;
  };

  it('is lent at the start; on the Mistward Path it finds the lost notebook, then the cave', async () => {
    const g = await play(`
set var platinum:VAR_CELESTIC_TOWN_STATE 2
${POKETCH}
warp ${ROUTE} 548 525 left
+0 wild flee
until idle
${talk}
advance message
until yesno
+1 press a
+1 release a
until message
+0 assert text ${MOD}:Text_CompassLend 0
advance text
until idle
+0 assert map ${MOD}:MISTWARD_PATH
+0 assert var ${QUEST} 1
+0 assert state poketch.apps ["${WATCH}","${COMPASS}"]
+0 assert state poketch.current "${WATCH}"
${NEXT_APP}
+0 assert state poketch.current "${COMPASS}"
+0 assert position ${MOD}:MISTWARD_PATH 59 48
${needle('A LOST PAGE', 225, 24)}
${walk(['left', 51, 48], ['down', 51, 60], ['left', 48, 60])}
${needle('A LOST PAGE', 270, 1)}
+0 assert state poketchView.info.here true
+0 press left
+2 release left
until idle
${talk}
+0 assert text ${MOD}:Text_NotesFound 0
advance message
until idle
${needle('THE CAVE', 315, 26)}
`);
    expect(Object.keys(g.state.poketch.appState ?? {})).toEqual([COMPASS]);
  });

  it('in the Echo Hollow it seeks the nearest carving not yet copied, then the north door', async () => {
    await play(`${at('ECHO_HOLLOW', 11, 15, 1)}\n${needle('A CARVING', 0, 2)}\n`);
    await play(`${at('ECHO_HOLLOW', 11, 15, 1, ...verses)}\n${needle('THE NORTH DOOR', 0, 14)}\n`);
  });

  it('in the Fogwood it points down the true path turn by turn, then to the glade, the Hollow or the lake', async () => {
    const woods = (quest: number, ...more: string[]) => at('FOGWOOD', 33, 54, quest, ...more);
    await play(`
${woods(1)}
${needle('THE TRUE PATH', 22.5, 32)}
${walk(['right', 43, 54], ['up', 43, 33])}
+0 press up
until position 33 54 300
+0 release up
until idle
+0 assert var ${MOD}:VAR_WOODS_STEP 1
${needle('THE TRUE PATH', 0, 15)}
`);
    await play(`${woods(2)}\n${needle('THE HOLLOW', 315, 2)}\n`);
    await play(`${woods(2, ...verses)}\n${needle('THE GLADE', 22.5, 32)}\n`);
    await play(`${woods(5, ...verses)}\n${needle('THE LAKE', 45, 42)}\n`);
  });

  it('in the glade it points at the next stone, or back for its verse; at Mistmere the jetty, then the dragon; then home', async () => {
    await play(`${at('FOGBOUND_VALLEY', 16, 20, 2)}\n${needle('THE HOLLOW', 180, 1)}\n`);
    await play(`${at('FOGBOUND_VALLEY', 16, 20, 2, ...verses)}\n${needle('DUSK STONE', 315, 12)}\n`);
    await play(`${at('FOGBOUND_VALLEY', 16, 20, 5, ...verses)}\n${needle('THE LAKE', 180, 1)}\n`);
    await play(`${at('MISTMERE', 22, 11, 5)}\n${needle('THE JETTY', 157.5, 29)}\n`);
    await play(`${at('MISTMERE', 22, 11, 5, `set flag ${MOD}:FLAG_HIDE_DRAGONITE false`)}\n${needle('THE DRAGON', 157.5, 29)}\n`);
    await play(`
${at('MISTMERE', 22, 11, 6)}
${needle('THE WAY OUT', 270, 1)}
+0 press left
until state player.zone "${ROUTE}"
+0 release left
until idle
+0 assert position ${ROUTE} 548 525
+0 assert state poketch.current "${COMPASS}"
${needle('THE ELDER', 270, 1)}
`);
  });

  it('is taken back in the epilogue, with its state; the Pokétch goes back to the watch', async () => {
    const g = await play(`
set var platinum:VAR_CELESTIC_TOWN_STATE 2
set var ${QUEST} 6
set flag ${MOD}:FLAG_HAS_COMPASS true
${POKETCH}
set state poketch.apps ["${WATCH}","${COMPASS}"]
set state poketch.current "${COMPASS}"
warp ${ROUTE} 548 525 left
until idle
${needle('THE ELDER', 270, 1)}
${talk}
+0 assert text ${MOD}:Text_ElderThanks 0
advance message
until yesno
+0 assert state poketch.apps ["${WATCH}"]
+0 assert state poketch.appState {}
+0 assert flag ${MOD}:FLAG_HAS_COMPASS false
+1 press b
+1 release b
advance text
until idle
+0 assert var ${QUEST} 7
+0 assert map ${ROUTE}
+20 assert state poketch.current "${WATCH}"
+0 assert state poketchView.app "${WATCH}"
`);
    expect(g.state.poketch.apps).toEqual([WATCH]);
  });
});
