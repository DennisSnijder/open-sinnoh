/**
 * The system replays: constructed starts, each run on the run's seeds (tests/soak.ts) with a
 * save round trip. The ops under test may log no stub. Seed-dependent outcomes are checked here, not in the replays.
 */
import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { createApp } from '@opensinnoh/menus';
import { CountingStubLog, createGame, gameDriver, type Game } from '@opensinnoh/game';
import { DETERMINISM, runReplay } from '../replay.ts';
import { BATTLEGROUND_GYM_LEADERS, BATTLEGROUND_STAT_TRAINERS, BATTLEGROUND_TRAINER_NONE, createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { romPacks, romSlice } from '../rom.ts';
import { readReplay, resolveReplay } from '../rom-replays/sys-replays.ts';
import { SEEDS } from '../soak.ts';

const OPS = ['init_turnback_cave', 'get_random_battleground_trainers', 'activate_regi_ruins_dot', 'check_should_show_ghost', 'pokemon_preview'];
const v = (game: Game, name: string) => game.state.vars[`platinum:${name}` as Id];

const CHECKS: Record<string, (game: Game, logged: string[]) => void> = {
  'sys-battleground': (game) => {
    const [a, b, c, s] = [1, 2, 3, 4].map((n) => v(game, `VAR_BATTLEGROUND_TRAINER_${n}`)!);
    expect(BATTLEGROUND_GYM_LEADERS).toContain(a);
    const leaders = [a, b, c].filter((x) => x !== BATTLEGROUND_TRAINER_NONE);
    for (const x of leaders) expect(BATTLEGROUND_GYM_LEADERS).toContain(x);
    expect(new Set(leaders).size).toBe(leaders.length);
    expect([...BATTLEGROUND_STAT_TRAINERS, BATTLEGROUND_TRAINER_NONE]).toContain(s);
    for (const n of [1, 2, 3, 4]) expect(v(game, `VAR_OBJ_GFX_ID_${n}`)).toBe(v(game, `VAR_BATTLEGROUND_TRAINER_${n}`));
  },
  // The out-of-scope systems: the five facilities' lobby ops are all real.
  'sys-frontier-boundary': (_game, logged) => {
    expect(logged.filter((k) => /^stub:call_battle_\w+_function$/.test(k))).toEqual([]);
  },
};

const FILES = ['sys-turnback-routing', 'sys-turnback-timeout', 'sys-turnback-reload', 'sys-battleground', 'sys-survival-barry-weekend', 'sys-frontier-boundary', 'sys-snowpoint-temple', 'sys-fight-area-blockade', 'sys-regi-ruins-dots', 'sys-first-arrival'];

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('system replays', () => {
  for (const file of FILES)
    for (const seed of SEEDS)
      it(`${file} on seed ${seed}, save round trip`, async () => {
        const log = new CountingStubLog(() => {});
        const game = createGame({ packs: romPacks(romSlice().pack), createWorld, createScriptRunner, createBattle, createApp, seed, log, now: () => '2009-03-22T12:00:00Z' });
        const result = await runReplay(gameDriver(game), readReplay(`${file}.replay`), { name: `${file}.replay`, registries: game.registries, resolve: resolveReplay, seed });
        expect(result.error).toBeUndefined();
        expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
        CHECKS[file]?.(game, [...log.counts.keys()]);
        expect([...log.counts.keys()].filter((k) => OPS.some((op) => k.includes(op)))).toEqual([]);
      }, 300_000);
});
