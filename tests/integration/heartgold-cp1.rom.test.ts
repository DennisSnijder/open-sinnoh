/**
 * HeartGold checkpoint 1 on the real ROM (OPENSINNOH_HGSS_ROM; docs/research/heartgold-1.md, H2): from the new game in
 * the bedroom (Oak's intro's result) to Route 29 with the starter, twice from seeds 1–3 (determinism), ending with a save
 * round trip. The stubs met on the way are exactly the allowlist below.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CountingStubLog, createGame, gameDriver, runReplay } from '@opensinnoh/game';
import { createBattle } from '@opensinnoh/battle';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { HGSS_ROM, hgssSlice } from '../hgss-rom.ts';

const replay = readFileSync(join(import.meta.dirname, '../hgss-replays/hg-cp1.replay'), 'utf8');

/**
 * The stubs on hg-cp1's path (docs/research/heartgold-1.md "H2: the hg-cp1 stub allowlist"), none a script command:
 * - `audio:sequence-missing`: HeartGold's sequences carry no Platinum source index (the engine's own sounds use
 *   Platinum's numbers), so the scripts' sound effects, fanfares and music changes are not played yet.
 * - `game-records:none`: HeartGold's game stats (game_stats.c) are not read yet, so steps and the first catch keep no
 *   records or trainer score.
 * - `duplicate-local-id`: New Bark's Elm (object 5) has no hide flag and is always loaded off to the east; ShowPerson
 *   adds him again at the lab door, as on the DS. The world gives the id to the one the script adds.
 */
const STUBS = ['audio:sequence-missing', 'duplicate-local-id', 'game-records:none'];

describe.skipIf(!HGSS_ROM)('HeartGold checkpoint 1 (OPENSINNOH_HGSS_ROM)', () => {
  it.each([1, 2, 3])('hg-cp1.replay passes, twice from seed %i, and round-trips its save', async (seed) => {
    const { pack } = hgssSlice();
    const log = new CountingStubLog(() => {});
    const game = createGame({ packs: [pack], createWorld, createScriptRunner, createBattle, createApp, seed, log, now: () => '2026-01-01T00:00:00.000Z' });
    const result = await runReplay(gameDriver(game), replay, { registries: game.registries, seed, name: 'hg-cp1.replay', repeat: true });
    console.log(`hg-cp1 seed ${seed}: ${result.ticks} ticks, ${result.assertions} asserts; stubs ${log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
    expect(result.error).toBeUndefined();
    expect(result.ok).toBe(true);
    expect(result.determinism).toBe('identical');
    expect(result.roundTrip).toBe('identical');
    expect(log.report().map((s) => s.key).sort()).toEqual(STUBS);
  }, 300_000);
});
