/**
 * The Fogbound Valley's Mist Compass (packs/fogbound-valley/poketch/compass.ts, a mod Pokétch app run in the sandbox),
 * headless (OPENSINNOH_NDS_ROM): the elder lends it at the quest's start (on the Pokétch after the Digital Watch, app
 * 26), its needle points at the next shrine stone as the stones are read, then at the pond, and the elder takes it back
 * in the epilogue, its saved state with it. Replays run twice from one seed with a save round trip.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { readPackFolder, type PackData } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { createGame, gameDriver, runReplay } from '@opensinnoh/game';
import { createApp, createPoketch } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { loadSandboxEngine } from '@opensinnoh/sandbox';
import { HGSS_STAND_IN } from '../hgss-stand-in.ts';
import { romSlice } from '../rom.ts';

const romPath = process.env.OPENSINNOH_NDS_ROM;
const MOD = 'fogbound-valley';
const VALLEY = `${MOD}:FOGBOUND_VALLEY`;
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

describe.skipIf(!romPath)('the Mist Compass (OPENSINNOH_NDS_ROM)', () => {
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
    expect(result).toMatchObject({ ok: true, determinism: 'identical', roundTrip: 'identical' });
    return g;
  };

  it('is lent at the start and points at the next shrine stone as the stones are read', async () => {
    const g = await play(`
set var platinum:VAR_CELESTIC_TOWN_STATE 2
${POKETCH}
warp ${ROUTE} 548 525 left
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
+0 assert map ${VALLEY}
+0 assert var ${QUEST} 2
+0 assert state poketch.apps ["${WATCH}","${COMPASS}"]
+0 assert state poketch.current "${WATCH}"
${NEXT_APP}
+0 assert state poketch.current "${COMPASS}"
+0 assert position ${VALLEY} 16 20
${needle('DUSK STONE', 315, 12)}
${walk(['up', 16, 17], ['left', 12, 17], ['up', 12, 14])}
${needle('DUSK STONE', 270, 2)}
+0 assert state poketchView.info.here false
${walk(['left', 11, 14])}
+0 assert state poketchView.info.here true
${talk}
+0 assert text ${MOD}:Text_StoneDuskTitle 0
advance text
until idle
+0 assert var ${QUEST} 3
${needle('NOON STONE', 45, 9)}
${walk(['right', 16, 14], ['up', 16, 11])}
${needle('NOON STONE', 0, 1)}
${talk}
+0 assert text ${MOD}:Text_StoneNoonTitle 0
advance text
until idle
+0 assert var ${QUEST} 4
${needle('DAWN STONE', 112.5, 7)}
`);
    expect(Object.keys(g.state.poketch.appState ?? {})).toEqual([COMPASS]);
  });

  it('points at the pond once the stones are read, then the way out, and at the elder on Route 210', async () => {
    const at = (quest: number) => `set var ${QUEST} ${quest}
set flag ${MOD}:FLAG_HAS_COMPASS true
${POKETCH}
set state poketch.apps ["${WATCH}","${COMPASS}"]
set state poketch.current "${COMPASS}"
warp ${VALLEY} 16 18 up
until idle`;
    await play(`${at(5)}\n${needle('THE POND', 0, 3)}\n`);
    await play(`
${at(6)}
${needle('THE WAY OUT', 180, 3)}
${walk(['down', 16, 20])}
+0 press down
until state player.zone "${ROUTE}"
+0 release down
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
