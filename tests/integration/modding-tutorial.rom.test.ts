/**
 * docs/modding-tutorial.md, followed to the letter on the player's game (OPENSINNOH_NDS_ROM): the mod checks clean after
 * part 2 and at the end, its own replay plays the clubhouse and the battle, its texts fit the message box, and `pack`
 * makes a .zip the game installs. The examples in docs/modding.md that are marked as files join it at the end.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { printIR, type Id } from '@opensinnoh/core';
import { ENGINE_VERSION, loadGamePacks } from '@opensinnoh/game';
import { checkMod as install, zipFiles } from '../../packages/app/src/mod-install.ts';
import { checkMod } from '../../packages/cli/src/check.ts';
import { loadEngine } from '../../packages/cli/src/engine.ts';
import { packMod, packWarning } from '../../packages/cli/src/pack-command.ts';
import { testPack } from '../../packages/cli/src/test-command.ts';
import { CHECKOUT, readPackDir } from '../../packages/cli/src/workspace.ts';
import { layoutMessage, measureWith, overflow } from '../../packages/text/src/layout.ts';
import { addGuideExamples, writeTutorialMod } from '../fixtures/tutorial.ts';
import { ROM, romSlice } from '../rom.ts';

describe.skipIf(!ROM)('the modding tutorial (OPENSINNOH_NDS_ROM)', () => {
  const root = join(CHECKOUT, '.opensinnoh-cache/test-mods');
  mkdirSync(root, { recursive: true });
  const runDir = mkdtempSync(join(root, 'tutorial-'));
  afterAll(() => rmSync(runDir, { recursive: true, force: true }));

  /** The imported game as the commands find it: a pack folder (the shared slice import; the mod names no file of it). */
  const game = join(runDir, 'platinum');
  const dependencies = { platinum: game };
  beforeAll(() => {
    const { manifest, registries, scripts } = romSlice().pack;
    mkdirSync(game);
    writeFileSync(join(game, 'pack.json'), JSON.stringify(manifest));
    writeFileSync(join(game, 'data.json'), JSON.stringify(registries));
    writeFileSync(join(game, 'scripts.ir'), printIR(scripts));
  });

  it('part 2: the place, its people and the battle check clean', async () => {
    const dir = join(runDir, 'part-2');
    writeTutorialMod(dir, 2);
    expect((await checkMod(dir, dependencies)).diagnostics).toEqual([]);
  });

  it('the whole mod checks clean, plays its replay, fits the message box, and packs to a .zip the game installs', async () => {
    const dir = join(runDir, 'my-mod');
    writeTutorialMod(dir);
    expect((await checkMod(dir, dependencies)).diagnostics).toEqual([]);
    const played = await testPack({ packDir: dir, dependencies, engine: loadEngine, output: join(runDir, 'results') });
    expect(played.results.map((r) => ({ ok: r.ok, error: r.error }))).toEqual([{ ok: true, error: undefined }, { ok: true, error: undefined }]);

    const mod = readPackDir(dir);
    const { pack } = romSlice();
    const font = loadGamePacks([pack, mod]).registries.fonts.get('platinum:FONT_MESSAGE' as Id)!;
    const measure = measureWith({ cellWidth: font.cellWidth, glyph: new Map([...font.chars].map((c, i) => [c, { index: i, width: font.widths[i]! }])) });
    const said = (mod.registries.texts as unknown as { id: Id; text: string }[]).filter((t) => !t.id.endsWith('Info'));
    expect(said.flatMap((t) => overflow(layoutMessage(t.text, [], measure)).map((o) => `${t.id}: ${o}`))).toEqual([]);

    const packed = await packMod(dir, dependencies);
    expect(packWarning(packed)).toBeNull();
    expect(packed.files).toEqual(['data.json', 'items/lamp-oil.png', 'pack.json', 'patches.json', 'pokemon/glimlet-icon.png', 'pokemon/glimlet-shiny.png', 'pokemon/glimlet.png', 'scripts.ir']);
    expect(install(zipFiles(new Uint8Array(readFileSync(packed.file))), { packs: [pack], engine: ENGINE_VERSION, bundled: [] }).pack.manifest.id).toBe('my-mod');
  });

  it("the guide's examples of music, windows, weather, levels and the start check clean and play beside the tutorial's", async () => {
    const dir = join(runDir, 'examples');
    writeTutorialMod(dir);
    addGuideExamples(dir);
    // The shared import holds no files of the game: a record that names one (the start's scenes, a weather's picture) says so here.
    expect((await checkMod(dir, dependencies)).diagnostics.filter((d) => !d.message.startsWith('missing asset platinum:'))).toEqual([]);
    expect((await testPack({ packDir: dir, dependencies, engine: loadEngine, output: join(runDir, 'results') })).ok).toBe(true);
  });
});
