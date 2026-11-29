/**
 * The Fogbound Valley expansion (packs/fogbound-valley), headless (OPENSINNOH_NDS_ROM): its records check
 * clean against the imported base; on Route 210 north its elder only hints before the Celestic Town story is
 * over, and after it the player walks into the valley (the expansion's own zone of ROM chunks) and back out.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { readPackFolder, type PackData } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { checkReferences, createGame, gameDriver, loadGamePacks, PackMismatchError, runReplay } from '@opensinnoh/game';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { romSlice } from '../rom.ts';

const romPath = process.env.OPENSINNOH_NDS_ROM;
const MOD = 'fogbound-valley';

describe.skipIf(!romPath)('Fogbound Valley expansion (OPENSINNOH_NDS_ROM)', () => {
  let base: PackData;
  const modDir = join(import.meta.dirname, `../../packs/${MOD}`);
  const mod = readPackFolder((p) => (existsSync(join(modDir, p)) ? readFileSync(join(modDir, p), 'utf8') : undefined), `packs/${MOD}`);
  beforeAll(() => {
    ({ pack: base } = romSlice());
  }, 60_000);

  const play = async (replay: string) => {
    const g = createGame({ packs: [base, mod], createWorld, createScriptRunner, createBattle, seed: 1, now: () => '2026-01-01T00:00:00.000Z' });
    const result = await runReplay(gameDriver(g), replay, { registries: g.registries, seed: 1 });
    expect(result.error).toBeUndefined();
    expect(result.ok).toBe(true);
    expect(result.roundTrip).toBe('identical');
    return g;
  };
  /** The game's save once the field is idle (the elder turns about). */
  const saved = (g: ReturnType<typeof createGame>) => {
    for (let i = 0; i < 300 && !g.canSave(); i++) g.advance(1);
    return g.save();
  };

  it('checks clean against the base: every ref of its records and labels resolves', () => {
    const game = loadGamePacks([base, mod]);
    expect(game.loaded.order.map((p) => p.id)).toEqual(['platinum', MOD]);
    expect(game.loaded.overrides).toEqual([]);
    // The base's own diagnostics (unreachable ROM labels) are not the expansion's.
    expect(checkReferences(game).filter((d) => `${d.location} ${d.message}`.includes(`${MOD}:`))).toEqual([]);
  });

  it('before the Celestic Town story is over the elder only hints', async () => {
    const g = await play(`
warp platinum:MAP_HEADER_ROUTE_210_NORTH 548 525 left
until idle
+1 press a
+1 release a
until message
+0 assert text ${MOD}:Text_ElderNotYet 0
advance message
until idle
+0 assert map platinum:MAP_HEADER_ROUTE_210_NORTH
+0 assert position platinum:MAP_HEADER_ROUTE_210_NORTH 548 525
`);
    expect(g.state.player.zone).toBe('platinum:MAP_HEADER_ROUTE_210_NORTH');
    // Saved beside the elder, the save loads without the expansion (nothing in it is the expansion's): the elder's
    // saved place goes with it. And back with it on, the save takes it again.
    const save = saved(g);
    expect(save.state.objects.some((o) => o.localId === 100)).toBe(true);
    const vanilla = createGame({ packs: [base], createWorld, createScriptRunner, createBattle, seed: 1, now: () => '2026-01-01T00:00:00.000Z' });
    expect(vanilla.load(structuredClone(save))).toMatchObject({ removed: [`${MOD}@0.1.0`] });
    expect(vanilla.state.objects.some((o) => o.localId === 100)).toBe(false);
    const again = createGame({ packs: [base, mod], createWorld, createScriptRunner, createBattle, seed: 1, now: () => '2026-01-01T00:00:00.000Z' });
    expect(again.load(saved(vanilla))).toMatchObject({ added: [`${MOD}@0.1.0`] });
  });

  it('after it the player walks into the valley and back out beside the elder', async () => {
    const g = await play(`
set var platinum:VAR_CELESTIC_TOWN_STATE 2
warp platinum:MAP_HEADER_ROUTE_210_NORTH 548 525 left
until idle
+1 press a
+1 release a
until message
+0 assert text ${MOD}:Text_ElderAsk 0
+0 press a
+1 release a
until yesno
+0 assert text ${MOD}:Text_ElderAsk 1
+1 press a
+1 release a
until idle
+0 assert map ${MOD}:FOGBOUND_VALLEY
+0 assert position ${MOD}:FOGBOUND_VALLEY 16 20
+0 assert facing player up
+1 press down
+6 release down
until idle
+0 assert map platinum:MAP_HEADER_ROUTE_210_NORTH
+0 assert position platinum:MAP_HEADER_ROUTE_210_NORTH 548 525
+0 assert facing player right
`);
    expect(g.state.weather).toBe('platinum:OVERWORLD_WEATHER_FOG');
    // The valley is the zone the player came from: a save here still uses the expansion and does not load without it.
    const vanilla = createGame({ packs: [base], createWorld, createScriptRunner, createBattle, seed: 1, now: () => '2026-01-01T00:00:00.000Z' });
    const save = saved(g);
    expect(() => vanilla.load(structuredClone(save))).toThrow(PackMismatchError);
    expect(() => vanilla.load(structuredClone(save))).toThrow(/the save still uses fogbound-valley$/);
  });
});
