/**
 * A mod's items that run the mod's own script (`Item.useLabel`), on the fixture (no ROM), desktop and phone: the original
 * test mod (tests/fixtures/item-mod.ts) installed from its .zip and turned on, its Bell used from the bag in the Original
 * and in the Modern menus and with Y, and refused in the bag on the Bicycle; its Cracker gone after its one use.
 * Screenshots go to test-artifacts/mod-items (original art only).
 */
import { Buffer } from 'node:buffer';
import { expect, test, type Page } from '@playwright/test';
import { BELL, CRACKER, ITEM_MOD, itemModFiles, POPS, RINGS } from '../fixtures/item-mod.ts';
import { modZip } from '../fixtures/mod.ts';
import { fileChooser } from './engine.ts';
import { fastOpening } from './intro.ts';
import { openOptionsData, saveGame, sheetIn } from './save.ts';

const SHOTS = 'test-artifacts/mod-items';
const data = (page: Page) => page.locator('[data-screen="options"]');
const bag = (page: Page) => page.locator('[data-screen="bag"]');
const row = (page: Page) => data(page).locator(`[data-setting="mod/${ITEM_MOD}"] .options-value`);
const variable = (page: Page, id: string) => page.evaluate((id) => window.openSinnohApp!.game.state.vars[id as never] ?? 0, id);
const idle = (page: Page) => page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.sceneLoading());

/** The bag open on `item`'s pocket, its menu up. */
async function pick(page: Page, item: string): Promise<void> {
  await page.getByRole('button', { name: 'Start menu', exact: true }).click();
  await page.locator('[data-screen="start-menu"] [data-entry="bag"]').click();
  await expect(bag(page)).toBeVisible();
  const { pocket, at } = await page.evaluate((item) => {
    const pockets = Object.values(window.openSinnohApp!.game.state.bag);
    const pocket = pockets.findIndex((p) => p.some((s) => s.item === item));
    return { pocket, at: pockets[pocket]!.findIndex((s) => s.item === item) };
  }, item);
  await bag(page).locator(`[data-tap="pocket:${pocket}"]`).first().click();
  await bag(page).locator(`[data-tap="row:${at}"]`).first().click();
  await expect(bag(page).getByText('USE', { exact: true }).first()).toBeVisible();
}
const use = (page: Page) => bag(page).getByText('USE', { exact: true }).first().click();

/** Closes the open screens. */
async function toField(page: Page): Promise<void> {
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-screen]')).toHaveCount(0, { timeout: 500 });
  }).toPass();
}

/** The script's line on the field, then dismissed. */
async function reads(page: Page, line: string, shot: string): Promise<void> {
  await page.waitForFunction(() => window.openSinnohApp!.game.scripts.view().message?.waitingForInput === true);
  expect(await page.evaluate(() => [window.openSinnohApp!.game.scripts.view().message!.text, window.openSinnohApp!.game.app()])).toEqual([line, null]);
  await page.screenshot({ path: `${SHOTS}/${shot}-${test.info().project.name}.png` });
  await page.keyboard.press('z');
  await idle(page);
}

test("a mod's items run its script from the bag, Original and Modern, and with Y", async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 20_000 });
  await page.keyboard.press('z');
  await idle(page);
  await saveGame(page);
  await openOptionsData(page);
  const [chooser] = await Promise.all([fileChooser(page), data(page).locator('[data-setting="installMod"] .options-value').click()]);
  await chooser.setFiles({ name: 'small-tools.zip', mimeType: 'application/zip', buffer: Buffer.from(modZip(itemModFiles())) });
  await expect(data(page).locator('.options-desc.is-status')).toContainText('Installed Small tools 1.0.0.');
  await row(page).click();
  await sheetIn(page);
  await data(page).locator('.options-sheet [data-tap="settings:choose:0"]').click();
  await page.locator('[data-tap="settings:answer:yes"]').click();
  await expect(page.locator('.ui-notice.is-info')).toContainText('Enabled Small tools.', { timeout: 60_000 });
  await idle(page);
  await page.evaluate(([bell, cracker]) => {
    const { bag } = window.openSinnohApp!.game.state;
    bag.key_items!.push({ item: bell as never, count: 1 });
    bag.items!.push({ item: cracker as never, count: 1 });
  }, [BELL, CRACKER]);

  // The Original bag: refused on the Bicycle in the bag itself, used on foot; then registered and used with Y.
  await page.evaluate(() => void (window.openSinnohApp!.game.state.playerState = 'cycle'));
  await pick(page, BELL);
  await expect(page.locator('.mm')).toHaveCount(0);
  await use(page);
  await expect(bag(page)).toContainText('the time for that.');
  await page.waitForTimeout(1500); // it prints at the Text speed
  await page.screenshot({ path: `${SHOTS}/refused-${test.info().project.name}.png` });
  await page.keyboard.press('z');
  await toField(page);
  expect(await variable(page, RINGS)).toBe(0);
  await page.evaluate(() => void (window.openSinnohApp!.game.state.playerState = 'walk'));
  await pick(page, BELL);
  await page.screenshot({ path: `${SHOTS}/bag-original-${test.info().project.name}.png` });
  // The fixture's word for REGISTER.
  await bag(page).getByText('PIN', { exact: true }).first().click();
  await page.waitForFunction((id) => window.openSinnohApp!.game.state.registeredItem === id, BELL);
  await toField(page);
  await idle(page);
  await pick(page, BELL);
  await use(page);
  await reads(page, 'The bell rings clear.', 'used-original');
  await page.keyboard.press('v');
  await reads(page, 'The bell rings clear.', 'used-y');
  expect(await variable(page, RINGS)).toBe(2);

  // The Modern bag: the Bell again, and the Cracker, which its one use takes away.
  await page.getByRole('button', { name: 'Start menu', exact: true }).click();
  await page.locator('[data-screen="start-menu"] [data-entry="options"]').click();
  await expect(async () => {
    await data(page).locator('[role="tab"][data-section="device"]').click();
    await expect(data(page).locator('[role="tab"][data-section="device"]')).toHaveAttribute('aria-selected', 'true', { timeout: 1500 });
  }).toPass();
  await data(page).locator('[data-setting="menuStyle"]').getByRole('button', { name: 'MODERN' }).click();
  await toField(page);
  await pick(page, BELL);
  await expect(page.locator('.mm')).not.toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/bag-modern-${test.info().project.name}.png` });
  await use(page);
  await reads(page, 'The bell rings clear.', 'used-modern');
  await pick(page, CRACKER);
  await use(page);
  await reads(page, 'The cracker pops!', 'cracker');
  expect([await variable(page, RINGS), await variable(page, POPS)]).toEqual([3, 1]);
  expect(await page.evaluate((c) => JSON.stringify(window.openSinnohApp!.game.state.bag).includes(c), CRACKER)).toBe(false);
  expect(errors).toEqual([]);
});
