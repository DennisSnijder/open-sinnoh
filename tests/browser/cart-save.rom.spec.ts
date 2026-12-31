/**
 * A Platinum cartridge save at the title's Options › Data (OPENSINNOH_NDS_ROM; docs/research/cartridge-save.md): the
 * file, made by our own writer, is shown before it is kept, asks before it replaces, and CONTINUE goes on from it.
 */
import { expect, test, type Page } from '@playwright/test';
import { KOREAN } from '@opensinnoh/core';
import { GAME_LANGUAGES } from '@opensinnoh/importer';
import { SUPPORTED_ROMS } from '@opensinnoh/nds';
import { blankFlash, dsv, midGame, otherGame } from '../fixtures/cart-save.ts';
import { romSha1 } from '../rom.ts';
import { fileChooser } from './engine.ts';
import { fastTitle } from './intro.ts';
import { resetRomDevice, romContext } from './rom-context.ts';
import { hasSave, sheetIn } from './save.ts';
import { appStrings } from './words.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

const board = (page: Page) => page.locator('[data-screen="options"]');
/** The game language byte of the ROM's own cartridge. */
const LANGUAGE = () => GAME_LANGUAGES[SUPPORTED_ROMS[romSha1()]!.language];

async function toMenu(page: Page): Promise<void> {
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 60_000 });
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  await page.locator('#title').click();
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu');
}

async function pick(page: Page, name: string, bytes: Uint8Array): Promise<void> {
  const [chooser] = await Promise.all([fileChooser(page), board(page).locator('[data-setting="importSave"] .options-value').click()]);
  await chooser.setFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) });
}

test('a cartridge save is shown, asked about and continued; a file that cannot be used says why', async ({ browser }, info) => {
  test.setTimeout(240_000);
  const S = appStrings();
  const context = await romContext(browser, info.project.use);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await resetRomDevice(page);
  await fastTitle(page);
  await page.goto('/?title');
  await toMenu(page);
  await page.locator('.tm-options').click();
  await board(page).locator('[role="tab"][data-section="data"]').click();

  // Each file that cannot be used: its reason on a sheet, nothing kept.
  const writer = midGame().player({ language: LANGUAGE() });
  const damaged = writer.file();
  for (const at of [0x100, 0x40100]) damaged[at]! ^= 1;
  const sheet = board(page).locator('.options-sheet');
  // 0x40bf: VAR_BATTLE_ARCADE_LOBBY_LOAD_ACTION.
  const refused: [keyof typeof S.cartSave.refused, Uint8Array][] = [
    ['size', damaged.slice(0, 0x20000)],
    ['diamond-pearl', otherGame(0xc100)],
    ['heartgold', otherGame(0xf628)],
    ['not-platinum', blankFlash().map((_, i) => (i * 31 + (i >> 8)) & 0xff)],
    ['unused', blankFlash()],
    ['damaged', damaged],
    // A Korean save goes with the Korean game alone.
    ...(LANGUAGE() === KOREAN ? [] : [['language', midGame().player({ language: KOREAN }).file()] as [keyof typeof S.cartSave.refused, Uint8Array]]),
    ['challenge', midGame().player({ language: LANGUAGE() }).var(0x40bf, 1).file()],
  ];
  for (const [code, bytes] of refused) {
    await pick(page, 'platinum.sav', bytes);
    await expect(sheet.locator('.options-sheet-text'), code).toHaveText(S.cartSave.refused[code]);
    await sheetIn(page);
    await sheet.locator('.options-sheet-action').click();
    await expect(sheet).toHaveCount(0);
  }
  expect(await hasSave(page)).toBe(false);

  // One damaged Pokémon, and saved in the Union Room: the sheet says who, how far, and what stays behind.
  writer.location(0, { map: 466, x: 7, z: 7, facing: 0 });
  writer.storage.u8(4 + 40, writer.storage.bytes[4 + 40]! ^ 1);
  await pick(page, 'platinum.dsv', dsv(writer.file()));
  await expect(sheet).toContainText(S.cartSave.title);
  await expect(sheet.locator('dd').nth(0)).toHaveText('Ari');
  await expect(sheet.locator('dd').nth(1)).toHaveText('5');
  await expect(sheet.locator('dd').nth(2)).toHaveText('31:07');
  await expect(sheet.locator('dd').nth(3).locator('div')).toHaveCount(4);
  await expect(sheet.locator('dd').nth(3)).toContainText('Moos (');
  await expect(sheet.locator('dd').nth(4)).toHaveText(S.cartSave.boxed(11));
  await expect(sheet.locator('li')).toHaveText([S.cartSave.dropped.badEggs(1), S.cartSave.dropped.place(), S.cartSave.dropped.link()]);
  await expect(sheet.locator('.options-sheet-action')).toBeInViewport({ ratio: 1 });
  // B is no: nothing is kept.
  await page.keyboard.press('x');
  await expect(sheet).toHaveCount(0);
  expect(await hasSave(page)).toBe(false);

  // Taken, then the question every import asks, which opens on its safe answer.
  await pick(page, 'platinum.dsv', dsv(writer.file()));
  await sheetIn(page);
  await sheet.locator('.options-sheet-action').click();
  await expect(board(page).locator('.options-question [role="alertdialog"]')).toContainText(S.game.replaceSaved.title);
  await board(page).locator('[data-tap="settings:answer:yes"]').click();
  await page.waitForFunction(() => window.openSinnohTitle?.phase !== 'menu', undefined, { timeout: 60_000 });
  await toMenu(page);
  await expect(page.locator('.tm-continue')).toContainText('Ari');
  // The cartridge's play time, not what was played here.
  await expect(page.locator('.tm-continue')).toContainText(/31[:：]07/);
  await page.locator('.tm-continue').click();
  await page.waitForFunction(() => window.openSinnohApp?.game.state.player.zone === 'platinum:MAP_HEADER_HEARTHOME_CITY' && window.openSinnohApp.game.canSave(), undefined, { timeout: 90_000 });
  expect(await page.evaluate(() => { const s = window.openSinnohApp!.game.state; return [s.names.player, s.badges.length, s.party.length, s.flags['platinum:FLAG_HAS_POKEDEX']]; })).toEqual(['Ari', 5, 4, true]);
  expect(errors).toEqual([]);
  await page.close();
});
