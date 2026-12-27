/**
 * One tab plays at a time (packages/app/src/one-tab.ts), on the ROM page (no import needed): a second tab shows a plain
 * screen whose Play here stops the first, a reload is no second tab, and a tab that closed or crashed locks nobody out.
 */
import { expect, test, type Page } from '@playwright/test';
import { inWebKit } from './engine.ts';
import { strings } from '../../packages/app/src/strings/index.ts';
import { axe } from './axe.ts';
import { contrastFailures } from './contrast.ts';
import { skipSetup } from './intro.ts';

const screen = (page: Page, language: 'en' | 'de' = 'en') => page.getByRole('dialog', { name: strings(language).otherTab.title });
const romPage = (page: Page) => page.locator('#picker');

test('a second tab says so; Play here goes on there and stops the first, and back again', async ({ page, context }) => {
  await page.goto('/');
  await expect(romPage(page)).toBeVisible();
  const second = await context.newPage();
  await second.goto('/');
  const play = screen(second).getByRole('button', { name: 'Play here' });
  await expect(play).toBeFocused();
  await expect(romPage(second)).toBeHidden();
  // The first goes on until the player chooses.
  await expect(romPage(page)).toBeVisible();
  await play.click();
  await expect(romPage(second)).toBeVisible();
  await expect(screen(second)).toHaveCount(0);
  // The first has reloaded onto the same screen, and can take the game back.
  await screen(page).getByRole('button', { name: 'Play here' }).click();
  await expect(romPage(page)).toBeVisible();
  await expect(screen(second)).toBeVisible();
});

test('a reload, a closed tab and a crashed tab leave the game free', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop', 'the lock is the same everywhere');
  await page.goto('/');
  for (let i = 0; i < 3; i++) {
    await page.reload();
    await expect(romPage(page)).toBeVisible();
    await expect(screen(page)).toHaveCount(0);
  }
  await page.close();
  const next = await context.newPage();
  await next.goto('/');
  await expect(romPage(next)).toBeVisible();
  if (inWebKit(next)) return; // `chrome://crash`
  await Promise.all([next.waitForEvent('crash'), next.goto('chrome://crash').catch(() => undefined)]);
  const last = await context.newPage();
  await last.goto('/');
  await expect(romPage(last)).toBeVisible();
  await expect(screen(last)).toHaveCount(0);
});

test('it says what becomes of the place there: it comes along, or is to be saved first with the suspend point off', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop', 'the words are the same everywhere');
  await page.goto('/');
  await expect(romPage(page)).toBeVisible();
  const second = await context.newPage();
  await second.goto('/');
  await expect(screen(second)).toContainText('the other one stops and your place comes along');
  await second.evaluate(() => localStorage.setItem('lantern-nds:suspend', 'off'));
  await second.reload();
  await expect(screen(second)).toContainText('save there first if you can');
});

for (const language of ['en', 'de'] as const)
  test(`the screen reads well in both themes (${language})`, async ({ browser }, info) => {
    const { viewport, hasTouch, isMobile, deviceScaleFactor, baseURL } = info.project.use;
    const context = await browser.newContext({ viewport, hasTouch, isMobile, deviceScaleFactor, baseURL, locale: language === 'de' ? 'de-DE' : 'en-US' });
    const first = await context.newPage();
    await skipSetup(first);
    await first.goto('/');
    await expect(romPage(first)).toBeVisible();
    const page = await context.newPage();
    await page.goto('/');
    await expect(screen(page, language)).toBeVisible();
    for (const theme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      expect(await contrastFailures(page, '.other-tab')).toEqual([]);
      expect((await axe(page, '.other-tab')).violations).toEqual([]);
      await page.screenshot({ path: `test-artifacts/other-tab/${info.project.name}-${language}-${theme}.png` });
    }
    const play = (await page.getByRole('button', { name: strings(language).otherTab.play }).boundingBox())!;
    if (hasTouch) expect(play.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await context.close();
  });
