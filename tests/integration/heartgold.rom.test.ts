/**
 * HeartGold H1 on the real ROM (OPENSINNOH_HGSS_ROM; docs/research/heartgold-1.md): the import's records resolve and New
 * Bark Town plays from a new game: the walking replay (tests/hgss-replays), seeds 1–3, with the runner's save round trip.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { checkReferences, CountingStubLog, createGame, gameDriver, loadGamePacks, runReplay } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { importHeartGold } from '@opensinnoh/importer';
import { HGSS_ROM, hgssSlice } from '../hgss-rom.ts';

const replay = readFileSync(join(import.meta.dirname, '../hgss-replays/hg-h1-new-bark.replay'), 'utf8');

describe.skipIf(!HGSS_ROM)('HeartGold H1 (OPENSINNOH_HGSS_ROM)', () => {
  it('imports every map header with its matrix, chunks, area, camera, sprites and music, and every reference resolves', () => {
    const { pack, report } = hgssSlice();
    expect(report.rom).toBe('heartgold-us-rev0');
    expect(report.counts).toMatchObject({ zones: 540, matrices: 288, chunks: 676, areas: 106, cameras: 17, textBanks: 829, newGame: 1 });
    const game = loadGamePacks([pack]);
    // The slice converts New Bark's models only: references to the others' models and texture sets are the only misses.
    const errors = checkReferences(game).filter((d) => d.severity === 'error' && !/unknown models heartgold:MODEL_(LAND|BUILD)_/.test(d.message));
    expect(errors).toEqual([]);
    for (const z of game.registries.zones.values()) {
      expect(game.registries.matrices.has(z.matrix)).toBe(true);
      expect(z.music.day).not.toBeNull();
      for (const o of z.events.objects) if (typeof o.sprite === 'string') expect(game.registries.sprites.has(o.sprite)).toBe(true);
    }
    // New Bark: the town, its houses and the lab, with day and night music and every model converted.
    const newBark = [...game.registries.zones.values()].filter((z) => /:MAP_NEW_BARK/.test(z.id));
    expect(newBark.map((z) => z.id.split(':')[1]).sort()).toEqual(['MAP_NEW_BARK', 'MAP_NEW_BARK_ELMS_LAB_1F', 'MAP_NEW_BARK_ELMS_LAB_2F', 'MAP_NEW_BARK_PLAYER_HOUSE_1F', 'MAP_NEW_BARK_PLAYER_HOUSE_2F', 'MAP_NEW_BARK_RIVAL_HOUSE_1F', 'MAP_NEW_BARK_RIVAL_HOUSE_2F', 'MAP_NEW_BARK_SOUTHWEST_HOUSE']);
    for (const z of newBark) {
      expect(z.music.day && z.music.night).toBeTruthy();
      const matrix = game.registries.matrices.get(z.matrix)!;
      const chunks = matrix.chunks.filter((c, k) => c && (!matrix.zones || matrix.zones[k] === z.id)) as Id[];
      for (const c of chunks) {
        const chunk = game.registries.chunks.get(c)!;
        expect(game.registries.models.has(chunk.model)).toBe(true);
        for (const p of chunk.props) expect(game.registries.models.has(game.registries.props.get(p.prop)!.model)).toBe(true);
      }
      for (const o of z.events.objects) if (typeof o.sprite === 'string') expect('model' in game.registries.sprites.get(o.sprite)!).toBe(false);
    }
  });

  it('the full import: every model, texture set, sprite atlas, font and sound a record names is a file of the import', async () => {
    const { pack, assets, report } = await importHeartGold(new Uint8Array(readFileSync(HGSS_ROM!)), () => {}, {});
    const game = loadGamePacks([pack]);
    expect(checkReferences(game, (ref) => assets.has(ref.slice(ref.indexOf(':') + 1)) || assets.has(`${ref.slice(ref.indexOf(':') + 1)}/index.json`)).filter((d) => d.severity === 'error')).toEqual([]);
    console.log(`HeartGold full import: ${assets.size} files, ${[...assets.values()].reduce((n, b) => n + b.length, 0)} bytes; ${JSON.stringify(report.counts)}`);
  }, 120_000);

  it.each([1, 2, 3])('walks New Bark from a new game: the house, the lab and a blocked edge (seed %i, with a save round trip)', async (seed) => {
    const { pack } = hgssSlice();
    const log = new CountingStubLog(() => {});
    const game = createGame({ packs: [pack], createWorld, createScriptRunner, createApp, seed, log, now: () => '2026-01-01T00:00:00.000Z' });
    const result = await runReplay(gameDriver(game), replay, { registries: game.registries, seed });
    expect(result.error).toBeUndefined();
    expect(result.ok).toBe(true);
  });

  it('the start menu opens: the menus find every message they check in the heartgold namespace', () => {
    const { pack } = hgssSlice();
    const game = createGame({ packs: [pack], createWorld, createScriptRunner, createApp, seed: 1, log: new CountingStubLog(() => {}), now: () => '2026-01-01T00:00:00.000Z' });
    game.advance(30);
    game.press('start');
    game.advance(2);
    game.release('start');
    game.advance(10);
    expect(game.app()?.app).toBe('start-menu');
  });

  it('talking to an object logs once that its script is not decoded, and counts it', () => {
    const { pack } = hgssSlice();
    const lines: string[] = [];
    const log = new CountingStubLog((l) => lines.push(l));
    const game = createGame({ packs: [pack], createWorld, createScriptRunner, createApp, seed: 1, log, now: () => '2026-01-01T00:00:00.000Z' });
    // The woman at (683, 399) looks about; step beside her (outdoors: the new game starts in the bedroom) and talk, twice.
    game.load({ format: 'lantern-nds-save', version: 1, savedAt: '2026-01-01T00:00:00.000Z', state: { ...game.state, player: { ...game.state.player, zone: 'heartgold:MAP_NEW_BARK' as Id, x: 684, z: 399, facing: 'left' } } }, 'arrival');
    // Past the arrival's fade.
    game.advance(20);
    for (let i = 0; i < 2; i++) {
      game.press('a');
      game.advance(1);
      game.release('a');
      game.advance(4);
    }
    expect(log.counts.get('script:not-decoded')).toBe(2);
    expect(lines.filter((l) => l.includes('script:not-decoded'))).toHaveLength(1);
  });
});
