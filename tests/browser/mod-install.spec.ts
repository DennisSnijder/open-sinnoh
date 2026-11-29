/**
 * Installing a mod from a file on the fixture (no ROM): Options › DATA's INSTALL A MOD takes the original test mod's
 * .zip (tests/fixtures/mod.ts), refuses one made for another mod API with the reason, lists the installed mod with its
 * version, author and origin, turns it on (the room's helper becomes the mod's turning 3D character, its glTF and
 * buffer served from the browser's storage), and removes it again, turning it off first.
 */
import { Buffer } from 'node:buffer';
import { expect, test, type Page } from '@playwright/test';
import { modFiles, modManifest, modZip } from '../fixtures/mod.ts';
import { openOptionsData, saveGame } from './save.ts';

const SHOTS = process.env.OPENSINNOH_MOD_SHOTS ?? 'test-artifacts/mod-install';
const data = (page: Page) => page.locator('[data-screen="options"]');
/** The DATA rows; INSTALL A MOD FOLDER is listed where the browser picks folders (not on phones), so it is left out here. */
const rows = (page: Page) => data(page).locator('[data-setting]').evaluateAll((r) => r.map((e) => e.getAttribute('data-setting')).filter((id) => id !== 'installModFolder'));
const status = (page: Page) => data(page).locator('.options-desc.is-status');

/** Clicks INSTALL A MOD and gives the file dialog `zip`. */
async function install(page: Page, zip: Uint8Array, name = 'lantern-folk.zip'): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), data(page).locator('[data-setting="installMod"] .options-value').click()]);
  await chooser.setFiles({ name, mimeType: 'application/zip', buffer: Buffer.from(zip) });
}

test('installs a mod from a .zip, turns it on and removes it', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?packs=fixture');
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 20_000 });
  await page.keyboard.press('z');
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave());
  await saveGame(page);
  await openOptionsData(page);
  expect(await rows(page)).toEqual(['exportSave', 'importSave', 'suspend', 'installMod', 'mod/demo-mod']);

  // A mod for another mod API is refused, with the reason.
  await install(page, modZip(modFiles(modManifest({ engine: '^0.1.0' }))));
  await expect(status(page)).toHaveText("The mod was not installed. Lantern folk needs OpenSinnoh's mod version ^0.1.0, and this OpenSinnoh has 1.0.0. Look for a version of the mod made for it.");
  expect(await rows(page)).not.toContain('mod/lantern-folk');

  // The good one (zipped in its folder) is installed and listed with its version, author and origin.
  await install(page, modZip(modFiles(), 'lantern-folk'));
  await expect(status(page)).toHaveText('Installed Lantern folk 1.2.0. Turn it on below.');
  expect(await rows(page)).toEqual(['exportSave', 'importSave', 'suspend', 'installMod', 'mod/lantern-folk', 'mod-remove/lantern-folk', 'mod/demo-mod']);
  const row = data(page).locator('[data-setting="mod/lantern-folk"]');
  await expect(row.locator('.desc')).toHaveText('1.2.0 by The OpenSinnoh tests, installed. The helper in the room as a 3D character, and a new table.');
  await expect(data(page).locator('[data-setting="mod/demo-mod"] .desc')).toHaveText('0.1.0 by OpenSinnoh, from the dev server. Swaps a starter and adds a new guide line.');
  // Its row says what it is in the description box too, once the cursor is on it.
  await row.locator('.options-label').click();
  await expect(data(page).locator('.options-desc')).toHaveText('1.2.0 by The OpenSinnoh tests, installed. The helper in the room as a 3D character, and a new table.');
  await page.waitForTimeout(3000); // typed at the Text speed
  await expect(data(page).locator('.options-desc')).toHaveText(/\.$/);
  await page.screenshot({ path: `${SHOTS}/data-installed-${test.info().project.name}.png` });

  // On: the game restarts at the save with it; the helper is the mod's 3D character, read from the browser's storage.
  await row.locator('.options-value').click();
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
  await data(page).locator('[data-setting="mod-remove/lantern-folk"] .options-value').click();
  await expect(page.locator('.options-question')).toContainText('Remove Lantern folk from this browser? It is turned off first');
  await page.locator('[data-tap="settings:answer:yes"]').click();
  await expect(page.locator('.ui-notice').last()).toContainText('Removed Lantern folk. Back at your last save.', { timeout: 60_000 });
  expect(await page.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id))).toEqual(['fixture']);
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave());
  await openOptionsData(page);
  expect(await rows(page)).not.toContain('mod/lantern-folk');
  expect(errors).toEqual([]);
});
