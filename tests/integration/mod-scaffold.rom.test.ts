/**
 * `opensinnoh new` on Platinum (OPENSINNOH_NDS_ROM): the new mod checks clean against the imported base, its person
 * stands on a free, walkable tile of Twinleaf Town, and talking to them (from where its dev.json starts the game) shows
 * the mod's line in the ROM's message box.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { checkReferences, createGame, gameDriver, loadGamePacks } from '@opensinnoh/game';
import { runReplay } from '../replay.ts';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { newMod } from '../../packages/cli/src/new-command.ts';
import { CHECKOUT, readDevStart, readPackDir } from '../../packages/cli/src/workspace.ts';
import { romSlice } from '../rom.ts';

const TWINLEAF = 'platinum:MAP_HEADER_TWINLEAF_TOWN';

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('a new Platinum mod (OPENSINNOH_NDS_ROM)', () => {
  const root = join(CHECKOUT, '.opensinnoh-cache/test-mods');
  mkdirSync(root, { recursive: true });
  const runDir = mkdtempSync(join(root, 'rom-'));
  afterAll(() => rmSync(runDir, { recursive: true, force: true }));

  it('checks clean, its person stands free in Twinleaf Town, and says hello', async () => {
    const { dir } = await newMod('hello-sinnoh', 'platinum', join(runDir, 'hello-sinnoh'));
    const base = romSlice().pack;
    const mod = readPackDir(dir);
    const game = loadGamePacks([base, mod]);
    expect(checkReferences(game).filter((d) => `${d.location} ${d.message}`.includes('hello-sinnoh:'))).toEqual([]);

    const zone = game.registries.zones.get(TWINLEAF as Id)!;
    const person = zone.events.objects.find((o) => o.label === 'hello-sinnoh:Greeter')!;
    const matrix = game.registries.matrices.get(zone.matrix)!;
    const chunk = game.registries.chunks.get(matrix.chunks[Math.floor(person.z / 32) * matrix.width + Math.floor(person.x / 32)]!)!;
    expect(chunk.tiles[(person.x % 32) + (person.z % 32) * 32]! & 0x8000).toBe(0);
    const taken = [...zone.events.objects.filter((o) => o !== person), ...zone.events.warps, ...zone.events.bgs].map((e) => `${e.x},${e.z}`);
    expect(taken).not.toContain(`${person.x},${person.z}`);
    expect(zone.events.objects.filter((o) => o.localId === person.localId)).toEqual([person]);
    // `opensinnoh dev`'s link (dev.json) starts the game where the replay below stands.
    expect(readDevStart(dir)).toBe(`${TWINLEAF},${person.x - 1},${person.z},right`);

    const g = createGame({ packs: [base, mod], createWorld, createScriptRunner, createBattle, seed: 1, now: () => '2026-01-01T00:00:00.000Z' });
    const replay = `warp ${TWINLEAF} ${person.x - 1} ${person.z} right
until idle
+1 press a
+1 release a
until message
+0 assert text hello-sinnoh:Text_Hello 0
+1 press a
+1 release a
until idle
+0 assert position ${TWINLEAF} ${person.x - 1} ${person.z}`;
    const r = await runReplay(gameDriver(g), replay, { registries: g.registries, seed: 1 });
    expect(r.error).toBeUndefined();
    expect(r.ok).toBe(true);
  });
});
