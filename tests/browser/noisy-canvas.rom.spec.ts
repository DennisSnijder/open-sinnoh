/**
 * NEW GAME on the real ROM (OPENSINNOH_NDS_ROM; skipped without it) in a browser that changes what a canvas reads back
 * (noise.ts): Rowan's intro read its backdrop's edges and stopped the game. `OPENSINNOH_TEST_NOISE=1` runs any other spec so.
 */
import { expect, test } from '@playwright/test';
import { fastTitle, press, TitleScreens } from './intro.ts';
import { noisyCanvas } from './noise.ts';
import { seedRomImport } from './seed.ts';
import { appStrings } from './words.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

test('a browser that adds noise to canvas reads plays NEW GAME', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(noisyCanvas);
  await seedRomImport(page);
  await fastTitle(page);
  await page.goto('/');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title' && !window.openSinnohTitle.inputBlocked, undefined, { timeout: 60_000 });
  await press(page, 'Enter');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu', undefined, { timeout: 30_000 });
  await press(page, 'KeyZ');
  const screens = new TitleScreens(page, false, appStrings());
  expect((await screens.menu(screens.flow('New game'))).length).toBeGreaterThan(1);
  expect(errors).toEqual([]);
});
