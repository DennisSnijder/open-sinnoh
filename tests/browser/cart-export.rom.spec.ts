/**
 * Our save as a Platinum cartridge file and back at Options › Data (OPENSINNOH_NDS_ROM; docs/research/cartridge-save.md):
 * the sheet says what stays here before the file is made; the file updates the save it came from, or takes its place, and
 * the save that was here stays as the earlier one.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { SUPPORTED_ROMS } from '@opensinnoh/nds';
import { midGame, resealed } from '../fixtures/cart-save.ts';
import { romSha1 } from '../rom.ts';
import { fileChooser } from './engine.ts';
import { fastTitle } from './intro.ts';
import { resetRomDevice, romContext } from './rom-context.ts';
import { sheetIn } from './save.ts';
import { appStrings } from './words.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

const board = (page: Page) => page.locator('[data-screen="options"]');
const sheet = (page: Page) => board(page).locator('.options-sheet');
const action = (page: Page, label: string) => sheet(page).locator('.options-sheet-action', { hasText: label });
const LANGUAGE = () => (SUPPORTED_ROMS[romSha1()]!.language === 'de' ? 5 : 2);

async function toData(page: Page): Promise<void> {
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 60_000 });
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  await page.locator('#title').click();
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu');
  await page.locator('.tm-options').click();
  await board(page).locator('[role="tab"][data-section="data"]').click();
}

async function pick(page: Page, bytes: Uint8Array): Promise<void> {
  const [chooser] = await Promise.all([fileChooser(page), board(page).locator('[data-setting="importSave"] .options-value').click()]);
  await chooser.setFiles({ name: 'platinum.sav', mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) });
  await sheetIn(page);
}

/** Yes to the question over the sheet, and the title again. */
async function yes(page: Page, title: string): Promise<void> {
  await expect(board(page).locator('.options-question [role="alertdialog"]')).toContainText(title);
  await board(page).locator('[data-tap="settings:answer:yes"]').click();
  await page.waitForFunction(() => window.openSinnohTitle?.phase !== 'menu', undefined, { timeout: 60_000 });
  await toData(page);
}

const slot = (page: Page, name = 'main') =>
  page.evaluate(
    (name) =>
      new Promise<{ money: number; cards: number; seed: number } | null>((resolve, reject) => {
        const open = indexedDB.open('lantern-nds-saves');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const get = open.result.transaction('saves').objectStore('saves').get(name);
          get.onerror = () => reject(get.error);
          get.onsuccess = () => {
            open.result.close();
            const s = get.result === undefined ? null : (JSON.parse(get.result as string) as { state: { money: number; seed: number; mysteryGift?: { cards: unknown[] } } }).state;
            resolve(s && { money: s.money, seed: s.seed, cards: s.mysteryGift?.cards.filter((c) => c).length ?? 0 });
          };
        };
      }),
    name,
  );

test('a save goes out as a .sav and comes back into itself, or in its place', async ({ browser }, info) => {
  test.setTimeout(300_000);
  const S = appStrings();
  const context = await romContext(browser, info.project.use);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await resetRomDevice(page);
  await fastTitle(page);
  await page.goto('/?title');
  await toData(page);

  // No save yet: said, no file.
  await board(page).locator('[data-setting="exportCart"] .options-value').click();
  await expect(sheet(page).locator('.options-sheet-text')).toHaveText(S.game.saveFirst);
  await sheetIn(page);
  await sheet(page).locator('.options-sheet-action').click();
  await expect(sheet(page)).toHaveCount(0);

  // A game some way on, given a Wonder Card, which no file of ours can hold.
  await pick(page, midGame().player({ language: LANGUAGE() }).file());
  await action(page, S.cartSave.use).click();
  await yes(page, S.game.replaceSaved.title);
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('lantern-nds-saves');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const saves = open.result.transaction('saves', 'readwrite').objectStore('saves');
          const get = saves.get('main');
          get.onsuccess = () => {
            const env = JSON.parse(get.result as string) as { state: { tick: number; mysteryGift: unknown } };
            env.state.tick += 1000;
            env.state.mysteryGift = { unlocked: true, received: ['darkrai'], cards: [{ gift: 'darkrai', received: '2009-06-01' }, null, null], deliveries: Array.from({ length: 8 }, () => null) };
            const put = saves.put(JSON.stringify(env), 'main');
            put.onsuccess = () => (open.result.close(), resolve());
          };
        };
      }),
  );
  const before = await slot(page);
  expect(before).toMatchObject({ money: 48210, cards: 1 });

  // Out: who, how far, where it goes on, and what stays.
  await board(page).locator('[data-setting="exportCart"] .options-value').click();
  await expect(sheet(page)).toContainText(S.cartExport.title);
  await expect(sheet(page).locator('dd')).toHaveCount(4);
  await expect(sheet(page).locator('dd').nth(0)).toHaveText('Ari');
  await expect(sheet(page).locator('li')).toHaveText([S.cartExport.left.wonderCards(1), S.cartExport.left.start()]);
  await sheetIn(page);
  const [download] = await Promise.all([page.waitForEvent('download'), action(page, S.cartExport.download).click()]);
  expect(download.suggestedFilename()).toMatch(/^opensinnoh-save-\d{4}-\d\d-\d\d\.sav$/);
  const file = new Uint8Array(readFileSync(await download.path()));
  expect(file).toHaveLength(0x80000);

  // Edited, and back: into the save, which keeps its Wonder Card and seed.
  const edited = resealed(file, (general) => general.u32(0x68 + 20, 123456));
  await pick(page, edited);
  await expect(sheet(page).locator('.options-sheet-text')).toHaveText(S.cartUpdate.text);
  await expect(sheet(page)).toContainText(S.cartUpdate.kept);
  await expect(sheet(page).locator('li').first()).toHaveText(S.cartExport.left.wonderCards(1));
  await action(page, S.cartUpdate.update).click();
  await yes(page, S.cartUpdate.askSaved.title);
  expect(await slot(page)).toEqual({ ...before!, money: 123456 });
  // The save as it was is the earlier one.
  expect(await slot(page, 'before-mods')).toEqual(before);

  // The file alone, in its place: no Wonder Card, a seed of its own.
  await pick(page, file);
  await action(page, S.cartUpdate.replace).click();
  await yes(page, S.game.replaceSaved.title);
  expect(await slot(page)).toMatchObject({ money: 48210, cards: 0 });
  await expect(board(page).locator('[data-setting^="earlierSave"]').first()).toBeVisible();

  // Another trainer's file has no save here to go into.
  await pick(page, midGame('Bea').player({ language: LANGUAGE(), id: 0x7777 }).file());
  await expect(action(page, S.cartUpdate.update)).toHaveCount(0);
  await expect(sheet(page).locator('.options-sheet-text')).toHaveText(S.cartSave.text);
  await page.keyboard.press('x');
  await expect(sheet(page)).toHaveCount(0);
  expect(errors).toEqual([]);
  await page.close();
});
