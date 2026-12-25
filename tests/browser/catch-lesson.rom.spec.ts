/**
 * The catching lesson on the real ROM (OPENSINNOH_NDS_ROM; skipped without it), desktop and phone: the hand presses
 * FIGHT, the first move, BAG, the Poké Balls' pocket, the ball and USE, each time over the button it presses, with no
 * input; in the Original drawing tick by tick, and in the Modern menus in normal play.
 * Screenshots go to test-artifacts/catch-lesson (gitignored: ROM content, never commit).
 */
import { expect, test, type Page } from '@playwright/test';
import type { Id } from '@opensinnoh/core';
import { HAND_TICKS, type BagView, type BattleRequest } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { pageDriver } from '../../packages/cli/src/browser.ts';
import { romSlice } from '../rom.ts';
import { resetRomDevice, romContext } from './rom-context.ts';
import { runReplay } from './replay.ts';
import { saveSlot } from './save.ts';
import { settle } from './settle.ts';

const SHOTS = process.env.OPENSINNOH_BATTLE_SHOTS ?? 'test-artifacts/catch-lesson';
const id = (name: string) => `platinum:${name}` as Id;
const LESSON: BattleRequest = {
  kind: 'tutorial',
  trainers: [],
  wild: [{ species: id('SPECIES_BIDOOF'), level: 2 }],
  counterpart: { name: 'Dawn', gender: 'female', species: id('SPECIES_CHIMCHAR') },
};
const SETUP = `party 0 platinum:SPECIES_PIPLUP 6
set var platinum:VAR_ROUTE_202_STATE 1
warp platinum:MAP_HEADER_ROUTE_202 178 827 up
until idle
`;
/** What the hand presses, in order, and the element under it. */
const PRESSES = [
  ['fight', '.battle-card .bc-fight'],
  ['move', '.battle-card .bc-move'],
  ['bag', '.battle-card .bc-bag'],
  ['pocket:2', '[data-screen="bag"] [data-tap="pocket:2"]'],
  ['row:0', '[data-screen="bag"] [data-tap="row:0"]'],
  ['menu:0', '[data-screen="bag"] [data-tap="menu:0"]'],
] as const;

test.describe.configure({ mode: 'serial' });
test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

let page: Page;
const errors: string[] = [];

test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(420_000);
  page = await (await romContext(browser, info.project.use)).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await resetRomDevice(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
  const result = await runReplay(pageDriver(page, SHOTS, 'lesson'), SETUP, { registries: loadGamePacks([romSlice().pack]).registries, name: 'catch-lesson setup', seed: 1, repeat: false });
  expect(result.error).toBeUndefined();
});
test.beforeEach(() => void (errors.length = 0));
test.afterAll(async () => {
  await page?.close();
});

/** The hand on the screen: its middle over the button's, above the button's middle; only a hop (14 of its 32 px) may leave the top, as over the DS bag's first ball. */
async function handOver(selector: string): Promise<void> {
  const at = await page.evaluate((selector) => {
    const box = (s: string) => document.querySelector(s)!.getBoundingClientRect().toJSON() as { x: number; y: number; width: number; height: number };
    const canvas = document.querySelector<HTMLCanvasElement>('.lesson-hand canvas');
    const drawn = canvas?.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.some((v) => v > 0);
    return { hand: box('.lesson-hand'), button: box(selector), drawn, width: innerWidth, height: innerHeight };
  }, selector);
  expect(at.drawn, selector).toBe(true);
  expect(Math.abs(at.hand.x + at.hand.width / 2 - at.button.x - at.button.width / 2), selector).toBeLessThan(1.5);
  expect(at.hand.y + at.hand.height / 2, selector).toBeLessThan(at.button.y + at.button.height / 2);
  expect(at.hand.x, selector).toBeGreaterThanOrEqual(0);
  expect(at.hand.y, selector).toBeGreaterThanOrEqual((-14 / 32) * at.hand.height);
  expect(at.hand.x + at.hand.width, selector).toBeLessThanOrEqual(at.width);
}

test('the Original drawing: six presses in the real menus, then the ball, and the player keeps party and bag', async () => {
  test.setTimeout(300_000);
  const before = await page.evaluate(() => JSON.stringify([window.openSinnohApp!.game.state.party, window.openSinnohApp!.game.state.bag]));
  await page.evaluate(async (request) => {
    await window.openSinnohApp!.game.loadBattleEngine();
    window.openSinnohApp!.game.world.startBattle(request);
  }, LESSON);
  for (const [i, [on, selector]] of PRESSES.entries()) {
    // On to `age` of the hand's stay on this button.
    const until = (age: number) =>
      page.evaluate(
        ({ on, age }) => {
          const { game } = window.openSinnohApp!;
          for (let t = 0; t < 4000; t++) {
            const [battle, app] = [game.battle?.view(), game.app() as BagView | null];
            const [hand, tick] = app ? [app.hand, game.state.tick] : [battle?.hand, battle?.tick ?? 0];
            if (hand?.on === on && tick - hand.from === age) return true;
            window.openSinnohGame!.advance(1);
          }
          return false;
        },
        { on, age },
      );
    expect(await until(4), on).toBe(true);
    await page.waitForFunction(() => !window.openSinnohApp!.sceneLoading(), undefined, { timeout: 60_000 });
    await settle(page);
    await expect(page.locator('.lesson-hand')).toBeVisible();
    await handOver(selector);
    await expect(page.locator(selector).first()).not.toHaveClass(/is-hand-pressed/);
    await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-${i + 1}-${on.replace(':', '')}.png` });
    expect(await until(HAND_TICKS.press), on).toBe(true);
    await settle(page);
    await expect(page.locator(selector).first()).toHaveClass(/is-hand-pressed/);
  }
  await page.evaluate(() => {
    const { game } = window.openSinnohApp!;
    for (let t = 0; t < 4000 && !game.battle?.view().ball; t++) window.openSinnohGame!.advance(1);
  });
  await settle(page);
  await expect(page.locator('.lesson-hand')).toBeHidden();
  await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-7-ball.png` });
  const after = await page.evaluate(() => {
    const { game } = window.openSinnohApp!;
    for (let t = 0; t < 6000 && game.inBattle(); t++) window.openSinnohGame!.advance(1);
    return { over: !game.inBattle(), own: JSON.stringify([game.state.party, game.state.bag]) };
  });
  expect(after).toEqual({ over: true, own: before });
  expect(errors).toEqual([]);
});

test('the Modern menus, in normal play: the hand presses their bag too, and it closes with the ball', async () => {
  test.setTimeout(300_000);
  await page.evaluate(() => {
    for (let i = 0; i < 600 && !window.openSinnohApp!.game.canSave(); i++) window.openSinnohGame!.advance(1);
  });
  await saveSlot(page);
  await page.evaluate(() => localStorage.setItem('lantern-nds:menu-style', 'modern'));
  await page.goto('/');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title' && !window.openSinnohTitle.inputBlocked, undefined, { timeout: 60_000 });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.openSinnohTitle?.focused === 'continue', undefined, { timeout: 60_000 });
  await page.keyboard.press('Enter');
  await expect(page.locator('#title')).toHaveCount(0, { timeout: 30_000 });
  await page.waitForFunction(() => (window.openSinnohApp?.ticks ?? 0) > 30 && !window.openSinnohApp!.sceneLoading(), undefined, { timeout: 60_000 });
  await page.evaluate(async (request) => {
    await window.openSinnohApp!.game.loadBattleEngine();
    window.openSinnohApp!.game.world.startBattle(request);
  }, LESSON);
  for (const [i, [on, selector]] of PRESSES.entries()) {
    if (i < 3) continue;
    await page.waitForFunction((on) => (window.openSinnohApp!.game.app() as BagView | null)?.hand?.on === on && !document.querySelector<HTMLElement>('.lesson-hand')!.hidden, on, { timeout: 120_000, polling: 'raf' });
    await settle(page);
    await handOver(selector);
    await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-modern-${i + 1}-${on.replace(':', '')}.png` });
  }
  await page.waitForFunction(() => window.openSinnohApp!.game.app() === null && window.openSinnohApp!.game.battle?.view().ball, undefined, { timeout: 60_000 });
  expect(errors).toEqual([]);
});
