/**
 * A fifth move learned in battle, on the real ROM (OPENSINNOH_NDS_ROM; skipped without it): Piplup's level up asks which
 * move to forget on the moves page. In both drawings and at a phone's, a phone's on its side and a desktop's size: the
 * question clear of the rest (on the DS's one line), the picked move's details whole, FORGET and CANCEL in view; A pressed again and
 * again forgets nothing.
 */
import { expect, test, type Page } from '@playwright/test';
import type { Id } from '@opensinnoh/core';
import type { SummaryView } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { pageDriver } from '../../packages/cli/src/browser.ts';
import { romSlice } from '../rom.ts';
import { resetRomDevice, romContext } from './rom-context.ts';
import { runReplay } from './replay.ts';
import { saveSlot } from './save.ts';
import { settle } from './settle.ts';

const MOVES = ['MOVE_POUND', 'MOVE_GROWL', 'MOVE_BUBBLE', 'MOVE_WATER_SPORT'].map((m) => `platinum:${m}`);
// One battle short of level 15, where Piplup learns Peck.
const SETUP = `party 0 platinum:SPECIES_PIPLUP 14 ${MOVES.join(' ')}
set state party[0].exp 2034
warp platinum:MAP_HEADER_ROUTE_202 178 827 up
until idle
`;
const SIZES = [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1280, height: 720 }];

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

const app = (page: Page) => page.evaluate(() => window.openSinnohApp!.game.app()) as Promise<SummaryView | null>;
const moves = (page: Page) => page.evaluate(() => window.openSinnohApp!.game.state.party[0]!.moves);
async function press(page: Page, ...keys: string[]): Promise<void> {
  for (const key of keys) {
    const tick = await page.evaluate(() => window.openSinnohApp!.ticks);
    await page.keyboard.press(key, { delay: 60 });
    await page.waitForFunction((t) => window.openSinnohApp!.ticks > t + 4, tick);
  }
  await settle(page);
}

for (const style of ['original', 'modern']) {
  test(`${style}: the move to forget is picked on the moves page, and FORGET is asked for`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'desktop', 'the spec sets its own viewports');
    test.setTimeout(420_000);
    const page = await (await romContext(browser, info.project.use)).newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await resetRomDevice(page);
    await page.goto('/?replay');
    await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
    const result = await runReplay(pageDriver(page, 'test-artifacts/learn-move', style), SETUP, { registries: loadGamePacks([romSlice().pack]).registries, name: 'learn-move setup', seed: 1, repeat: false });
    expect(result.error).toBeUndefined();
    await page.evaluate(() => {
      for (let i = 0; i < 600 && !window.openSinnohApp!.game.canSave(); i++) window.openSinnohGame!.advance(1);
    });
    await saveSlot(page);
    // Normal play: a replay page always draws the Original menus.
    await page.evaluate((style) => localStorage.setItem('lantern-nds:menu-style', style), style);
    await page.goto('/');
    await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title' && !window.openSinnohTitle.inputBlocked, undefined, { timeout: 60_000 });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.openSinnohTitle?.focused === 'continue', undefined, { timeout: 60_000 });
    await page.keyboard.press('Enter');
    await expect(page.locator('#title')).toHaveCount(0, { timeout: 30_000 });
    await page.waitForFunction(() => (window.openSinnohApp?.ticks ?? 0) > 30 && !window.openSinnohApp!.sceneLoading(), undefined, { timeout: 60_000 });
    await page.evaluate(async (species) => {
      await window.openSinnohApp!.game.loadBattleEngine();
      window.openSinnohApp!.game.world.startBattle({ kind: 'wild', trainers: [], wild: [{ species, level: 4 }] });
    }, 'platinum:SPECIES_SHINX' as Id);
    // A through the battle (its first command is FIGHT, the first move) and YES, to the moves page.
    await expect(async () => {
      await page.keyboard.press('KeyZ', { delay: 60 });
      expect(await app(page)).toMatchObject({ app: 'summary' });
    }).toPass({ timeout: 180_000, intervals: [150] });
    const v = (await app(page))!;
    expect(v).toMatchObject({ app: 'summary', page: 'moves', mode: 'teach' });
    expect(v.moves.rows.map((r) => r.move)).toEqual([...MOVES, 'platinum:MOVE_PECK']);

    // A again and again: FORGET and CANCEL come and go, and all four moves stay.
    await press(page, ...Array<string>((await app(page))!.moves.forget ? 5 : 6).fill('KeyZ'));
    expect(await moves(page)).toEqual(MOVES);
    expect((await app(page))?.moves.forget).toBeNull();
    if (style === 'modern') {
      // On a phone on its side the longest name (Water Sport) is whole, its PP under it.
      await page.setViewportSize(SIZES[1]!);
      await settle(page);
      expect(await page.locator('[data-screen="summary"] .mm-move .lab').evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent))).toEqual([]);
      await page.screenshot({ path: 'test-artifacts/learn-move/modern-side.png' });
      await page.setViewportSize(SIZES[2]!);
      await settle(page);
    }

    await press(page, 'ArrowDown', 'KeyZ');
    expect((await app(page))?.moves.forget?.cursor).toBe(1);
    const root = page.locator('[data-screen="summary"]');
    for (const size of SIZES) {
      await page.setViewportSize(size);
      await settle(page);
      const label = `${style} ${size.width}x${size.height}`;
      const question = (await root.locator(style === 'modern' ? '.mm-question' : '.sum-title canvas').boundingBox())!;
      if (style === 'original') expect(question.height, `${label}: the question's one line`).toBeLessThanOrEqual(await root.evaluate((e) => (e.getBoundingClientRect().width / 256) * 16.5));
      const boxes = [question, ...(await Promise.all(['[data-tap="yes"]', '[data-tap="no"]', '[data-tap="move:1"]'].map(async (s) => (await root.locator(s).boundingBox())!)))];
      // What the move does is in view too, its whole description.
      boxes.push((await root.locator(style === 'modern' ? '.mm-movedetail' : '.move-desc').boundingBox())!);
      for (const b of boxes) {
        expect(b.x, label).toBeGreaterThanOrEqual(0);
        expect(b.y, label).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width, label).toBeLessThanOrEqual(size.width + 0.5);
        expect(b.y + b.height, label).toBeLessThanOrEqual(size.height + 0.5);
      }
      // The question ends over the page's other parts, and FORGET leaves the picked move to read.
      const [q, yes, , move] = boxes as [typeof question, typeof question, typeof question, typeof question];
      expect(q.y + q.height, label).toBeLessThanOrEqual(move.y + 1);
      expect(yes.y >= move.y + move.height - 1 || yes.y + yes.height <= move.y + 1 || yes.x >= move.x + move.width, `${label}: FORGET beside the move`).toBe(true);
    }

    // FORGET takes the second move, and the new one stands in its place.
    await root.locator('[data-tap="yes"]').click();
    await expect.poll(() => moves(page), { timeout: 60_000 }).toEqual(['platinum:MOVE_POUND', 'platinum:MOVE_PECK', 'platinum:MOVE_BUBBLE', 'platinum:MOVE_WATER_SPORT']);
    expect(errors).toEqual([]);
    await page.close();
  });
}
