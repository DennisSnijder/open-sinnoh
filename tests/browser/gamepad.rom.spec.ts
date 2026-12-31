/**
 * A new game on the real ROM by pad alone (OPENSINNOH_NDS_ROM; skipped without it): the title, NEW GAME, Rowan's intro
 * and its naming keyboard, to the field with the player in control. Nothing here is a key, a click or a tap.
 */
import { expect, test } from '@playwright/test';
import type { Id } from '@opensinnoh/core';
import { loadGamePacks } from '@opensinnoh/game';
import { romSlice } from '../rom.ts';
import { fastTitle, inRealTime, skipSetup } from './intro.ts';
import { installPads, PAD, press } from './pad.ts';
import { seedRomImport } from './seed.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

test('the title to the field by pad alone', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'pad input does not depend on the viewport');
  test.setTimeout(420_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await seedRomImport(page);
  await installPads(page);
  await skipSetup(page);
  await fastTitle(page);
  // Fast text: the intro is dozens of pages, each one press on a software-rendered title.
  await page.addInitScript(() => localStorage.setItem('lantern-nds:options', JSON.stringify({ textSpeed: 2 })));
  await page.goto('/');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 120_000 });
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 60_000 });
  await expect(async () => {
    await press(page, PAD.start);
    await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu', undefined, { timeout: 2000 });
  }).toPass({ timeout: 60_000 });

  // With no save, the first entry is NEW GAME.
  expect(await page.evaluate(() => window.openSinnohTitle?.focused)).toBe('new-game');
  await press(page, PAD.a);

  // The intro's pages and questions take A; its naming keyboard takes Start (the cursor to OK), then A. Rowan's list of
  // topics comes round until its last entry says enough, so the pad moves there first.
  // A only on what waits for it: pressed at a page that is still typing, it could land on the list that opens next.
  const waiting = page.locator('.msg-box.waiting, .intro-block[role="button"], .intro-ball, .intro-avatar, .intro-menu [data-tap^="menu:"], [data-naming]');
  const yes = loadGamePacks([romSlice().pack]).registries.texts.get('platinum:RowanIntro_Text_ChoiceYes' as Id)!.text;
  const inField = () => page.evaluate(() => !window.openSinnohTitle && !!window.openSinnohApp);
  await expect(async () => {
    if (await inField()) return;
    expect(await waiting.count()).toBeGreaterThan(0);
    const naming = await page.locator('[data-naming]').count();
    if (naming) await press(page, PAD.start);
    const list = page.locator('.intro-menu [data-tap^="menu:"]');
    const entries = await list.count();
    const yesNo = entries > 0 && ((await list.first().getAttribute('aria-label')) ?? (await list.first().innerText())).toLowerCase() === yes.toLowerCase();
    if (entries > 1 && !yesNo) {
      const cursor = () => page.locator('.intro-menu [aria-current="true"]').getAttribute('data-tap');
      // In real time: a press lasts 3 frames, which on the faster clock can reach the held repeat and step over the entry.
      await inRealTime(page, async () => {
        while ((await cursor()) !== `menu:${entries - 1}`) await press(page, PAD.down);
      });
    }
    await press(page, PAD.a);
    expect(await inField()).toBe(true);
  }).toPass({ timeout: 240_000, intervals: [20] });

  // The opening's script runs on A too, until the field is the player's.
  await expect(async () => {
    await press(page, PAD.a);
    expect(await page.evaluate(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running())).toBe(true);
  }).toPass({ timeout: 120_000, intervals: [0] });
  expect(errors).toEqual([]);
});
