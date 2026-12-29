/**
 * The keys a new keyboard player is told (packages/app/src/key-hint.ts), on the fixture pack in normal play: A on the
 * intro's first message, typing on an empty naming screen, the arrow keys on a player who stands still, then the menu's key; each gone once used, and
 * none of them by touch or on a pad.
 */
import { expect, test, type Page } from '@playwright/test';
import { fastOpening, fastTitle, skipSetup, TitleScreens } from './intro.ts';
import { installPads, PAD, press as padPress } from './pad.ts';

/** The field, idle after its opening message. */
async function field(page: Page, goOn: () => Promise<void>): Promise<void> {
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 60_000 });
  await goOn();
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running());
}

/** Lets `n` ticks of the game pass. */
async function ticks(page: Page, n: number): Promise<void> {
  const from = await page.evaluate(() => window.openSinnohApp!.ticks);
  await page.waitForFunction((to) => window.openSinnohApp!.ticks >= to, from + n, { timeout: 60_000 });
}

/** The toast on screen: the game's, or the title's over it. */
const toast = (page: Page) => page.locator('.ui-toast').last();

test('the intro: the first message names A until it is pressed', async ({ page }, info) => {
  const touch = info.project.name === 'phone';
  await skipSetup(page);
  await fastTitle(page);
  await page.goto('/?packs=fixture&title');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title' && !window.openSinnohTitle.inputBlocked);
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  if (touch) await page.locator('#title').tap();
  else await page.keyboard.press('Enter');
  const newGame = page.locator('.tm-new-game');
  if (touch) await newGame.tap();
  else await newGame.click();
  const flow = new TitleScreens(page, touch).flow('New game');
  await expect(flow.locator('.msg-box.waiting')).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => (window.titleSpeed = 1));
  if (touch) {
    await page.waitForTimeout(3000);
    await expect(toast(page)).toHaveText('');
    return;
  }
  await expect(toast(page)).toHaveText('Press Z to go on');
  await page.keyboard.press('KeyZ');
  await expect(toast(page)).toHaveText('');
  // Once is enough: the next message does not say it again.
  await expect(flow.locator('.msg-box.waiting')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(3000);
  await expect(toast(page)).toHaveText('');
});

test('the naming screen: that the keyboard types, until it does', async ({ page }, info) => {
  const touch = info.project.name === 'phone';
  await skipSetup(page);
  await fastTitle(page);
  await page.goto('/?packs=fixture&title');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title' && !window.openSinnohTitle.inputBlocked);
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  if (touch) await page.locator('#title').tap();
  else await page.keyboard.press('Enter');
  const newGame = page.locator('.tm-new-game');
  if (touch) await newGame.tap();
  else await newGame.click();
  const screens = new TitleScreens(page, touch);
  const flow = screens.flow('New game');
  await screens.menu(flow);
  await screens.choose(flow, 1);
  await screens.openBall(flow);
  await screens.gender(flow, 'girl');
  await screens.menu(flow);
  await screens.choose(flow, 0);
  const board = page.locator('[data-screen="naming"]');
  await screens.advance(flow, () => board.isVisible());
  await page.evaluate(() => (window.titleSpeed = 1));
  if (touch) {
    // The board has the focus itself, so no soft keyboard opens.
    await expect.poll(() => board.evaluate((b) => b.contains(document.activeElement) && document.activeElement!.tagName)).toBe('BUTTON');
    await page.waitForTimeout(3000);
    await expect(toast(page)).toHaveText('');
    return;
  }
  await expect(toast(page)).toHaveText('Type the name, then press Enter');
  // Under the board's keys, not over the name.
  const hint = (await toast(page).locator('> *').boundingBox())!;
  expect(hint.y).toBeGreaterThan((await page.locator('.naming-entry').boundingBox())!.y + 100);
  await page.keyboard.type('K');
  await expect(toast(page)).toHaveText('');
  // Once is enough: an empty name again does not bring it back.
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(3000);
  await expect(toast(page)).toHaveText('');
});

test('the field: the arrow keys, then the menu, each until it is used', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'keyboard');
  test.setTimeout(120_000);
  await field(page, () => page.keyboard.press('KeyZ'));
  await expect(toast(page)).toHaveText('Walk with the arrow keys', { timeout: 15_000 });
  await ticks(page, 150);
  await expect(toast(page)).toHaveText('Walk with the arrow keys');
  await page.keyboard.down('ArrowDown');
  await ticks(page, 10);
  await page.keyboard.up('ArrowDown');
  await expect(toast(page)).toHaveText('');
  await expect(toast(page)).toHaveText('Press Enter for the menu. Its Options list every key.', { timeout: 45_000 });
  await expect(toast(page)).toHaveText('', { timeout: 15_000 });
});

test('the field by touch, and on a pad, names no key', async ({ page }, info) => {
  const touch = info.project.name === 'phone';
  if (!touch) await installPads(page);
  await field(page, () => (touch ? page.locator('#buttons [data-button="a"]').tap() : padPress(page, PAD.a)));
  await ticks(page, 200);
  await expect(toast(page)).toHaveText('');
});
