/**
 * A mod that needs an add-on this game does not have, on the fixture (no ROM): Options › Data's INSTALL A MOD takes the
 * original test mod (tests/fixtures/mod.ts) made to need the HGSS asset pack (`"hgss": "^1.0.0"`). It installs, saying it
 * needs the asset pack first; its row is muted and says so; its sheet offers only REMOVE, which removes it.
 * Screenshots of the muted row go to OPENSINNOH_ADDON_SHOTS, else test-artifacts/mod-addon (original art only).
 */
import { Buffer } from 'node:buffer';
import { expect, test, type Page } from '@playwright/test';
import { modFiles, modManifest, modZip } from '../fixtures/mod.ts';
import { fileChooser } from './engine.ts';
import { openOptionsData, saveGame, sheetIn } from './save.ts';
import { fastOpening } from './intro.ts';

const SHOTS = process.env.OPENSINNOH_ADDON_SHOTS ?? 'test-artifacts/mod-addon';
const data = (page: Page) => page.locator('[data-screen="options"]');
const sheet = (page: Page) => data(page).locator('.options-sheet');
const NEEDS = 'Needs your HeartGold or SoulSilver ROM. Add it under Data › Johto ROM.';

test('a mod that needs the HGSS asset pack installs, is muted with how to add it, and can only be removed', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 20_000 });
  await page.keyboard.press('z');
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave());
  await saveGame(page);
  await openOptionsData(page);

  const zip = modZip(modFiles(modManifest({ dependencies: { fixture: '^0.1.0', hgss: '^1.0.0' } })));
  const [chooser] = await Promise.all([fileChooser(page), data(page).locator('[data-setting="installMod"] .options-value').click()]);
  await chooser.setFiles({ name: 'lantern-folk.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) });
  await expect(data(page).locator('.options-desc.is-status')).toContainText('Installed Lantern folk 1.2.0. It needs your HeartGold or SoulSilver ROM before it can be turned on.');

  // The row is muted and says what it needs and where to add it, there and in the description box.
  const row = data(page).locator('[data-setting="mod/lantern-folk"]');
  await expect(row).toHaveClass(/is-muted/);
  await expect(row.locator('.desc')).toHaveText(NEEDS);
  await row.locator('.options-label').click();
  await expect(data(page).locator('.options-desc')).toContainText(NEEDS);
  await row.scrollIntoViewIfNeeded();
  // Typed at the Text speed; on a phone there at once.
  await expect(data(page).locator(test.info().project.name === 'phone' ? '.options-desc' : '.options-desc span[aria-hidden]')).toHaveText(NEEDS, { timeout: 15_000 });
  await page.screenshot({ path: `${SHOTS}/data-needs-addon-${test.info().project.name}.png` });

  // Its sheet only removes it.
  await row.locator('.options-value').click();
  await expect(sheet(page).locator('.options-sheet-action')).toHaveText(['REMOVE']);
  await sheetIn(page);
  await sheet(page).locator('[data-tap="settings:choose:0"]').click();
  await page.locator('[data-tap="settings:answer:yes"]').click();
  await expect(data(page).locator('.options-desc.is-status')).toContainText('Removed Lantern folk.');
  await expect(row).toHaveCount(0);
  expect(await page.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id))).toEqual(['fixture']);
  expect(errors).toEqual([]);
});
