/**
 * Installing a mod from a file on the fixture (no ROM): Options › Data's INSTALL A MOD takes the original test mod's
 * .zip (tests/fixtures/mod.ts), refuses one made for another mod API with the reason, lists the installed mod with its
 * version, author and origin, turns it on from its row's sheet (the room's helper becomes the mod's turning 3D
 * character, its glTF and buffer served from the browser's storage), and removes it again from the sheet, turning it
 * off first. A mod whose picture the browser cannot decode is refused by the file's name, and one with the longest name
 * and one-word texts stays inside the window. The sheet works with the keys too: the d-pad moves between its actions and B closes it.
 */
import { Buffer } from 'node:buffer';
import { expect, test, type Page } from '@playwright/test';
import { strToU8 } from 'fflate';
import { ENGINE_VERSION } from '@opensinnoh/game';
import { encodePng } from '@opensinnoh/g3d';
import { readPack } from '../../packages/game/test/packs.ts';
import { modFiles, modManifest, modZip } from '../fixtures/mod.ts';
import { fileChooser, inWebKit } from './engine.ts';
import { openOptionsData, saveGame, sheetIn } from './save.ts';
import { fastOpening } from './intro.ts';

const SHOTS = process.env.OPENSINNOH_MOD_SHOTS ?? 'test-artifacts/mod-install';
const data = (page: Page) => page.locator('[data-screen="options"]');
/** The DATA rows; INSTALL A MOD FOLDER is listed where the browser picks folders (not on phones), so it is left out here. */
const rows = (page: Page) => data(page).locator('[data-setting]').evaluateAll((r) => r.map((e) => e.getAttribute('data-setting')).filter((id) => id !== 'installModFolder'));
const status = (page: Page) => data(page).locator('.options-desc.is-status');
const sheet = (page: Page) => data(page).locator('.options-sheet');
/** The sheet's action under the cursor. */
const sheetCursor = (page: Page) => sheet(page).locator('.options-sheet-action.is-cursor');

/** Clicks INSTALL A MOD and gives the file dialog `zip`. */
async function install(page: Page, zip: Uint8Array, name = 'lantern-folk.zip'): Promise<void> {
  const [chooser] = await Promise.all([fileChooser(page), data(page).locator('[data-setting="installMod"] .options-value').click()]);
  await chooser.setFiles({ name, mimeType: 'application/zip', buffer: Buffer.from(zip) });
}

test('installs a mod from a .zip, turns it on and removes it', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 20_000 });
  await page.keyboard.press('z');
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave());
  await saveGame(page);
  await openOptionsData(page);
  expect(await rows(page)).toEqual(['exportSave', 'importSave', 'suspend', 'installMod', 'mod/demo-mod']);

  // A mod for another mod API is refused, with the reason.
  await install(page, modZip(modFiles(modManifest({ engine: '^0.1.0' }))));
  await expect(status(page)).toContainText(`The mod was not installed. Lantern folk needs OpenSinnoh's mod version ^0.1.0, and this OpenSinnoh has ${ENGINE_VERSION}. Look for a version of the mod made for it.`);
  expect(await rows(page)).not.toContain('mod/lantern-folk');

  // A picture with a good header and damaged pixels: only decoding it tells. WebKit draws what is left of it instead.
  if (!inWebKit(page)) {
    const hero = readPack('fixture').registries.sprites!.find((r) => r.id === 'fixture:SPRITE_HERO')!;
    const png = encodePng(16, 16, Uint8Array.from({ length: 1024 }, (_, i) => (i * 37) % 251));
    png.fill(0, 50, 120);
    const plain = modFiles();
    delete plain['patches.json'];
    await install(page, modZip({ ...plain, 'data.json': strToU8(JSON.stringify({ sprites: [{ ...hero, atlas: 'lantern-folk:hero.png' }] })), 'hero.png': png }));
    await expect(status(page)).toContainText('The mod was not installed. hero.png: the picture is damaged and cannot be read.');
    expect(await rows(page)).not.toContain('mod/lantern-folk');
  }

  // The good one (zipped in its folder) is installed and listed with its version, author and origin.
  await install(page, modZip(modFiles(), 'lantern-folk'));
  await expect(status(page)).toContainText('Installed Lantern folk 1.2.0. Turn it on below.');
  expect(await rows(page)).toEqual(['exportSave', 'importSave', 'suspend', 'installMod', 'mod/lantern-folk', 'mod/demo-mod']);
  const row = data(page).locator('[data-setting="mod/lantern-folk"]');
  await expect(row.locator('.desc')).toHaveText('Installed by you. Version 1.2.0 by The OpenSinnoh tests. The helper in the room as a 3D character, and a new table.');
  await expect(data(page).locator('[data-setting="mod/demo-mod"] .desc')).toHaveText('From the dev server. Version 0.1.0 by OpenSinnoh. Swaps a starter and adds a new guide line.');
  // Its row says what it is in the description box too, once the cursor is on it.
  await row.locator('.options-label').click();
  // While it types, the box holds the whole text for screen readers beside the typed part: contained, not equal.
  await expect(data(page).locator('.options-desc')).toContainText('Installed by you. Version 1.2.0 by The OpenSinnoh tests. The helper in the room as a 3D character, and a new table.');
  if (test.info().project.name !== 'phone') await expect(data(page).locator('.options-desc')).toHaveText(/a new table\..*a new table\.$/, { timeout: 20_000 }); // typed at the Text speed; on a phone there at once
  await page.screenshot({ path: `${SHOTS}/data-installed-${test.info().project.name}.png` });

  // It says whether it is on, and its button opens the rest.
  await expect(row.locator('.options-state')).toHaveText('OFF');
  await expect(row.locator('.options-value')).toHaveText('MANAGE');
  // The row's A opens its sheet: TURN ON and REMOVE, the cursor on the first. The d-pad moves it; B closes the sheet.
  await page.keyboard.press('z');
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).locator('.os-tab')).toContainText('Lantern folk');
  await expect(sheet(page).locator('.options-sheet-action')).toHaveText(['TURN ON', 'REMOVE']);
  await expect(sheetCursor(page)).toHaveText('TURN ON');
  await page.keyboard.press('ArrowRight');
  await expect(sheetCursor(page)).toHaveText('REMOVE');
  await sheetIn(page);
  await page.screenshot({ path: `${SHOTS}/data-mod-sheet-${test.info().project.name}.png` });
  await page.keyboard.press('x');
  await expect(sheet(page)).toHaveCount(0);
  await expect(data(page)).toBeVisible();
  // Its close button closes it too.
  await row.locator('.options-value').click();
  await sheetIn(page);
  await sheet(page).locator('[data-tap="settings:choose:close"].os-btn').click();
  await expect(sheet(page)).toHaveCount(0);

  // On: the game restarts at the save with it; the helper is the mod's 3D character, read from the browser's storage.
  await row.locator('.options-value').click();
  await sheetIn(page);
  await sheet(page).locator('[data-tap="settings:choose:0"]').click();
  await page.locator('[data-tap="settings:answer:yes"]').click();
  await expect(page.locator('.ui-notice.is-info')).toContainText('Enabled Lantern folk. Back at your last save.', { timeout: 60_000 });
  expect(await page.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id))).toEqual(['fixture', 'lantern-folk']);
  await page.waitForFunction(() => {
    const stats = (globalThis as { openSinnohRenderStats?: { actors: { sprite: string; object: string | null }[] } }).openSinnohRenderStats;
    return stats?.actors.some((a) => a.sprite === 'fixture:SPRITE_HELPER' && a.object !== null);
  });
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.sceneLoading());
  await page.waitForTimeout(1000); // the field fades in after the restart
  await page.screenshot({ path: `${SHOTS}/field-character-${test.info().project.name}.png` });

  // Removed: it is turned off first (the save does not use it), then its files go.
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave());
  await openOptionsData(page);
  await data(page).locator('[data-setting="mod/lantern-folk"] .options-value').click();
  await expect(sheet(page).locator('.options-sheet-action')).toHaveText(['TURN OFF', 'REMOVE']);
  await sheetIn(page);
  await sheet(page).locator('[data-tap="settings:choose:1"]').click();
  await expect(page.locator('.options-question')).toContainText('It is turned off first');
  await page.locator('[data-tap="settings:answer:yes"]').click();
  await expect(page.locator('.ui-notice').last()).toContainText('Removed Lantern folk. Back at your last save.', { timeout: 60_000 });
  expect(await page.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id))).toEqual(['fixture']);
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave());
  await openOptionsData(page);
  expect(await rows(page)).not.toContain('mod/lantern-folk');
  expect(errors).toEqual([]);
});

test('a mod with the longest name and texts of one word stays inside the window', async ({ page }) => {
  test.setTimeout(120_000);
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 20_000 });
  await page.keyboard.press('z');
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave());
  await openOptionsData(page);
  const name = 'W'.repeat(40);
  await install(page, modZip(modFiles(modManifest({ name, author: 'M'.repeat(40), description: 'w'.repeat(300) }))));
  await expect(status(page)).toContainText(`Installed ${name} 1.2.0.`);
  const row = data(page).locator('[data-setting="mod/lantern-folk"]');
  await row.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/data-long-${test.info().project.name}.png` });
  await row.locator('.options-value').click();
  await sheetIn(page);
  await page.screenshot({ path: `${SHOTS}/data-long-sheet-${test.info().project.name}.png` });
  // No text of the window is wider than its box, and no box leaves the window.
  const wide = await data(page).evaluate((root) => {
    const window = root.querySelector('.os-panel')!.getBoundingClientRect();
    return ['[data-setting="mod/lantern-folk"]', '.options-desc', '.options-sheet', '.options-sheet .os-tab', '.options-sheet-text'].filter((q) => {
      const e = root.querySelector(q)!;
      const box = e.getBoundingClientRect();
      return e.scrollWidth > e.clientWidth + 1 || box.left < window.left - 1 || box.right > window.right + 1;
    });
  });
  expect(wide).toEqual([]);
});
