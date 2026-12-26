/**
 * The mod of docs/modding-tutorial.md in the built game, on the real ROM (OPENSINNOH_NDS_ROM; skipped without it):
 * installed from its .zip under Options › DATA, turned on, and played by the page's own replays, the visit to the
 * clubhouse and the battle. Screenshots go to test-artifacts/modding-tutorial (gitignored: ROM content, never commit).
 */
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { zipSync } from 'fflate';
import { loadGamePacks } from '@opensinnoh/game';
import { pageDriver } from '../../packages/cli/src/browser.ts';
import { readPackDir } from '../../packages/cli/src/workspace.ts';
import { writeTutorialMod } from '../fixtures/tutorial.ts';
import { romSlice } from '../rom.ts';
import { fileChooser } from './engine.ts';
import { runReplay } from './replay.ts';
import { openData } from './save.ts';
import { seedRomImport } from './seed.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

const SHOTS = 'test-artifacts/modding-tutorial';

test("the tutorial's mod: installed from its .zip, turned on and played", async ({ page }, info) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const root = mkdtempSync(join(tmpdir(), 'opensinnoh-tutorial-'));
  const dir = join(root, 'my-mod');
  writeTutorialMod(dir);
  execFileSync('pnpm', ['-s', 'opensinnoh', 'build', dir], { stdio: 'pipe' });
  const mod = readPackDir(dir);
  const file = (path: string) => [path, new Uint8Array(readFileSync(join(dir, path)))] as const;
  const zip = zipSync(Object.fromEntries(['pack.json', 'data.json', 'patches.json', 'scripts.ir', 'items/lamp-oil.png', 'pokemon/glimlet.png', 'pokemon/glimlet-shiny.png', 'pokemon/glimlet-icon.png'].map(file)));

  await seedRomImport(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
  await openData(page);
  const data = page.locator('[data-screen="options"]');
  const advance = () => page.evaluate(() => window.openSinnohGame!.advance(2));
  const [chooser] = await Promise.all([fileChooser(page), data.locator('[data-setting="installMod"] .options-value').click().then(advance)]);
  await chooser.setFiles({ name: 'my-mod-0.1.0.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) });
  const row = data.locator('[data-setting="mod/my-mod"]');
  await expect(async () => {
    await advance();
    await expect(row).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 60_000 });
  await row.locator('.options-value').click();
  await advance();
  await data.locator('.options-sheet [data-tap="settings:choose:0"]').click();
  await advance();
  await page.locator('[data-tap="settings:answer:yes"]').click();
  await advance();
  await expect.poll(() => page.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id)), { timeout: 60_000 }).toEqual(['platinum', 'my-mod']);

  const { registries } = loadGamePacks([romSlice().pack, mod]);
  const play = async (name: string, edit: (replay: string) => string = (r) => r) => {
    const r = await runReplay(pageDriver(page, SHOTS, `${info.project.name}-${name}`), edit(readFileSync(join(dir, `replays/${name}.replay`), 'utf8')), { registries, repeat: false, seed: 1 });
    expect(r.error, name).toBeUndefined();
  };
  await play('visit', (r) => r.replace('# To the host', '+30 screenshot clubhouse\n# To the host'));
  await play('battle', (r) => r.replace('battle auto', '+30 screenshot glimlet\nbattle auto'));
  rmSync(root, { recursive: true, force: true });
  expect(errors).toEqual([]);
});
