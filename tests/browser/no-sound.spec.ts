/**
 * Sound and pictures the browser does not give, on the fixture pack: the game starts and plays without an AudioWorklet and
 * says so once, a synth that did not load is there after the next key, and a menu picture that did not load is there the
 * next time its screen opens. Who waits for what: packages/app/src/audio.test.ts, ui/art.test.ts.
 */
import { expect, test, type Page } from '@playwright/test';
import type { Id } from '@opensinnoh/core';
import { fastOpening, skipSetup } from './intro.ts';

const message = (page: Page) => page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 60_000 });
const idle = (page: Page) => page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running());
const notice = (page: Page, text: string) => page.locator('.ui-notice', { hasText: text });

for (const missing of ['AudioContext', 'AudioWorklet'] as const)
  test(`without ${missing} the game plays on in silence and says so once`, async ({ page }) => {
    await skipSetup(page);
    await fastOpening(page);
    await page.addInitScript((missing) => {
      if (missing === 'AudioContext') delete (window as { AudioContext?: unknown }).AudioContext;
      else delete (BaseAudioContext.prototype as { audioWorklet?: unknown }).audioWorklet;
    }, missing);
    await page.goto('/?packs=fixture');
    await expect(notice(page, 'This browser cannot play the sound here')).toHaveCount(1, { timeout: 30_000 });
    await message(page);
    await page.keyboard.press('KeyZ');
    await idle(page);
    await expect(page.locator('.crash-copy')).toHaveCount(0);
  });

test('a synth that did not load is tried again at the next key', async ({ page }) => {
  await skipSetup(page);
  await fastOpening(page);
  // Playwright's routes do not see a worklet's own request: the first two asked for fail in the page.
  await page.addInitScript(() => {
    const load = AudioWorklet.prototype.addModule;
    let asked = 0;
    AudioWorklet.prototype.addModule = function (this: AudioWorklet, ...args) {
      return ++asked <= 2 ? Promise.reject(new Error('no connection')) : load.apply(this, args);
    };
  });
  await page.goto('/?packs=fixture');
  await expect(notice(page, 'The sound did not load.')).toHaveCount(1, { timeout: 30_000 });
  await message(page);
  await page.keyboard.press('KeyZ');
  await expect.poll(() => page.evaluate(() => window.openSinnohApp!.audio.status().then((s) => s.speed, () => null))).toBe(1);
  await idle(page);
});

test('a picture that did not load is told once and is there when its screen opens again', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'the same on both');
  await skipSetup(page);
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await message(page);
  await page.keyboard.press('KeyZ');
  await idle(page);
  await page.evaluate(() => void (window.openSinnohApp!.game.state.bag.items = [{ item: 'fixture:ITEM_LAMP_OIL' as Id, count: 3 }]));
  const icon = await page.evaluate(() => window.openSinnohApp!.game.registries.items.get('fixture:ITEM_LAMP_OIL' as Id)!.icon.split(':')[1]!);
  let fail = true;
  await page.route((url) => url.pathname.endsWith(icon), (route) => (fail ? route.abort() : route.continue()));
  const shown = () => page.locator('[data-screen="bag"] .item-icon').evaluateAll((es) => es.some((e) => (e as HTMLElement).style.backgroundImage.startsWith('url("blob:')));
  const bag = page.locator('[data-screen="bag"]');
  const open = async () => {
    await page.keyboard.press('KeyC');
    await page.locator('[data-screen="start-menu"] [data-entry="bag"]').click();
    await expect(bag).toBeVisible();
  };
  await open();
  await expect(notice(page, 'A picture could not be loaded.')).toHaveCount(1);
  expect(await shown()).toBe(false);
  fail = false;
  await page.keyboard.press('KeyX');
  await expect(bag).toHaveCount(0);
  await page.keyboard.press('KeyX');
  await expect(page.locator('[data-screen]')).toHaveCount(0);
  await open();
  await expect.poll(shown).toBe(true);
});
