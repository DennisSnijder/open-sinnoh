/**
 * Several buttons in one tick (two fingers, two keys in 33 ms): the screens take one of them, on the title's menu, in Options
 * and in the start menu. The keys go down in one task, so no tick falls between them.
 */
import { expect, test, type Page } from '@playwright/test';
import { fastOpening, fastTitle, skipSetup } from './intro.ts';

const together = (page: Page, ...codes: string[]) =>
  page.evaluate((keys) => {
    for (const type of ['keydown', 'keyup']) for (const code of keys) window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
  }, codes);
const screen = (page: Page) => page.evaluate(() => window.openSinnohApp!.game.app()?.app ?? null);

test('A and B on the title’s OPTIONS open it and stay on the menu; in it a question is asked, not answered', async ({ page }) => {
  await skipSetup(page);
  await fastTitle(page);
  await page.goto('/?packs=fixture&title');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title');
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  await page.locator('#title').click();
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.tm-options')).toHaveClass(/is-focus/);
  await together(page, 'KeyZ', 'KeyX');
  await expect(page.locator('[data-screen="options"]')).toBeVisible();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.openSinnohTitle?.phase)).toBe('menu');
  await expect(page.locator('[data-screen="options"]')).toBeVisible();
  // Down, A and B on the first row: the cursor moves on, and the screen stays.
  const row = () => page.locator('.options-row.is-cursor').getAttribute('data-slot');
  const from = Number(await row());
  await together(page, 'ArrowDown', 'KeyZ', 'KeyX');
  await expect.poll(row).toBe(String(from + 1));
  await expect(page.locator('[data-screen="options"]')).toBeVisible();
});

test('A and B on SAVE ask to save: the game goes on', async ({ page }) => {
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 60_000 });
  await page.keyboard.press('KeyZ');
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave());
  await page.keyboard.press('KeyC');
  await expect.poll(() => screen(page)).toBe('start-menu');
  for (let i = 0; i < 9 && !(await page.locator('[data-entry="save"].is-cursor, [data-entry="save"][aria-current]').count()); i++) {
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(80);
  }
  await together(page, 'KeyZ', 'KeyX');
  await expect.poll(() => screen(page)).toBe('save');
  await page.waitForTimeout(500);
  expect(await screen(page)).toBe('save');
});
