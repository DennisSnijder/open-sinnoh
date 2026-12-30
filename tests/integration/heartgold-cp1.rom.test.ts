/**
 * HeartGold checkpoint 1 on the real ROM (OPENSINNOH_HGSS_ROM; docs/research/heartgold-1.md, H2): from the new game in
 * the bedroom (Oak's intro's result) to Route 29 with the starter, on the run's seeds (tests/soak.ts) (determinism), ending with a save
 * round trip. The stubs met on the way are exactly the allowlist below.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CountingStubLog, createGame, gameDriver } from '@opensinnoh/game';
import { DETERMINISM, runReplay } from '../replay.ts';
import { createBattle } from '@opensinnoh/battle';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { HEARTGOLD_ROM, hgssSlice } from '../hgss-rom.ts';
import { SEEDS } from '../soak.ts';

const replay = readFileSync(join(import.meta.dirname, '../hgss-replays/hg-cp1.replay'), 'utf8');

/**
 * The stubs on hg-cp1's path (docs/research/heartgold-1.md "H2: the hg-cp1 stub allowlist"), none a script command
 * (the scripts' sounds, fanfares and music play HeartGold's own sequences since H4):
 * - `game-records:none`: HeartGold's game stats (game_stats.c) are not read yet, so steps and the first catch keep no
 *   records or trainer score.
 * - `duplicate-local-id`: New Bark's Elm (object 5) has no hide flag and is always loaded off to the east; ShowPerson
 *   adds him again at the lab door, as on the DS. The world gives the id to the one the script adds.
 */
/** fldeff: HeartGold's import alone has no records for Platinum's step effects (landing dust, the exit mats' arrow). */
const STUBS = ['duplicate-local-id', 'fldeff:0x17', 'fldeff:0xe', 'game-records:none'];

describe.skipIf(!HEARTGOLD_ROM)('HeartGold checkpoint 1 (OPENSINNOH_HGSS_ROM)', () => {
  it.each(SEEDS)('hg-cp1.replay passes from seed %i and round-trips its save', async (seed) => {
    const { pack } = hgssSlice();
    const log = new CountingStubLog(() => {});
    const game = createGame({ packs: [pack], createWorld, createScriptRunner, createBattle, createApp, seed, log, now: () => '2026-01-01T00:00:00.000Z' });
    const result = await runReplay(gameDriver(game), replay, { registries: game.registries, seed, name: 'hg-cp1.replay' });
    console.log(`hg-cp1 seed ${seed}: ${result.ticks} ticks, ${result.assertions} asserts; stubs ${log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
    expect(result.error).toBeUndefined();
    expect(result.ok).toBe(true);
    expect(result.determinism).toBe(DETERMINISM);
    expect(result.roundTrip).toBe('identical');
    expect(log.report().map((s) => s.key).sort()).toEqual(STUBS);
  }, 300_000);
});
