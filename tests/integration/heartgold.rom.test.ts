/**
 * HeartGold H1 on the real ROM (OPENSINNOH_HGSS_ROM; docs/research/heartgold-1.md): the import's records resolve, the
 * start menu opens and an object's script runs. The new game's walk through New Bark is hg-cp1 (heartgold-cp1.rom.test.ts).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { checkReferences, CountingStubLog, createGame, loadGamePacks } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { importHeartGold } from '@opensinnoh/importer';
import { HEARTGOLD_ROM, hgssSlice, keptHgssImport } from '../hgss-rom.ts';

describe.skipIf(!HEARTGOLD_ROM)('HeartGold H1 (OPENSINNOH_HGSS_ROM)', () => {
  it('imports every map header with its matrix, chunks, area, camera, sprites and music, and every reference resolves', () => {
    const { pack, report } = hgssSlice();
    expect(report.rom).toBe('heartgold-us-rev0');
    // 288 matrices, and the overworld's three with the Lake of Rage's low water or without Mahogany's antenna.
    expect(report.counts).toMatchObject({ zones: 540, matrices: 291, chunks: 676, areas: 106, cameras: 17, textBanks: 846, newGame: 1 });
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
    const { pack, files, report } = await keptHgssImport('files', async () => {
      const { pack, assets, report } = await importHeartGold(new Uint8Array(readFileSync(HEARTGOLD_ROM!)), () => {}, {});
      return { pack, files: new Map([...assets].map(([name, bytes]) => [name, bytes.length])), report };
    });
    const game = loadGamePacks([pack]);
    expect(checkReferences(game, (ref) => files.has(ref.slice(ref.indexOf(':') + 1)) || files.has(`${ref.slice(ref.indexOf(':') + 1)}/index.json`)).filter((d) => d.severity === 'error')).toEqual([]);
    console.log(`HeartGold full import: ${files.size} files, ${[...files.values()].reduce((n, b) => n + b, 0)} bytes; ${JSON.stringify(report.counts)}`);
  }, 120_000);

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

  it("talking to an object runs its script: New Bark's woman speaks, and no command is left unrun", () => {
    const { pack } = hgssSlice();
    const log = new CountingStubLog(() => {});
    const game = createGame({ packs: [pack], createWorld, createScriptRunner, createApp, seed: 1, log, now: () => '2026-01-01T00:00:00.000Z' });
    // The woman at (683, 399) looks about; step beside her (outdoors: the new game starts in the bedroom) and talk.
    game.load({ format: 'lantern-nds-save', version: 1, savedAt: '2026-01-01T00:00:00.000Z', state: { ...game.state, player: { ...game.state.player, zone: 'heartgold:MAP_NEW_BARK' as Id, x: 684, z: 399, facing: 'left' } } }, 'arrival');
    // Past the arrival's fade.
    game.advance(20);
    game.press('a');
    game.advance(1);
    game.release('a');
    game.advance(60);
    expect(game.scripts.view().message?.text).toBeTruthy();
    expect(log.report().filter((s) => s.key.startsWith('cmd:'))).toEqual([]);
  });
});
