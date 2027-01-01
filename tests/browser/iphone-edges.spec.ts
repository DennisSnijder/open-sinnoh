/**
 * What an iPhone with a notch does to the page's edges (issue 31), on the fixture pack: the page iOS 27 leaves moved after a
 * turn goes back to its origin, the strips iOS colours take a plain colour that fits, and a battle held sideways reaches the
 * glass's edges with its buttons and boxes inside the safe area. No desktop engine moves the page or draws those strips:
 * the specs make the state iOS makes, and read what WebKit reads.
 */
import { expect, test, type Page } from '@playwright/test';
import type { Id } from '@opensinnoh/core';
import { setupPokemon, type GameState } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { readPack } from '../../packages/game/test/packs.ts';
import { fastOpening, skipSetup } from './intro.ts';
import { settle } from './settle.ts';

const registries = loadGamePacks([readPack('fixture')]).registries;
/** An iPhone 15 Pro Max: upright in the Home Screen app after a turn (the page starts under the status bar), and sideways. */
const UPRIGHT = { width: 430, height: 873 };
const SIDEWAYS = { width: 932, height: 430 };
const SIDEWAYS_INSETS = { top: 0, right: 59, bottom: 21, left: 59 };

test.beforeEach(({ page: _ }, info) => test.skip(info.project.name !== 'phone', 'phone-only (touch)'));

async function field(page: Page): Promise<void> {
  await skipSetup(page);
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 20_000 });
}

const splashGone = (page: Page) => page.waitForFunction(() => !document.getElementById('splash'));

/** The colour WebKit gives its strip beside an edge: the plain background of the fixed box there (LocalFrameView::fixedContainerEdges); null: it samples the picture once. */
const edgeColour = (page: Page, edge: 'top' | 'bottom') =>
  page.evaluate((edge) => {
    // It looks past `pointer-events: none`.
    const all = document.head.appendChild(Object.assign(document.createElement('style'), { textContent: '* { pointer-events: auto !important; }' }));
    let e = document.elementFromPoint(innerWidth / 2, edge === 'top' ? 4 : innerHeight - 4);
    all.remove();
    while (e && getComputedStyle(e).position !== 'fixed') e = e.parentElement;
    const colour = e && getComputedStyle(e).backgroundColor;
    return colour === 'rgba(0, 0, 0, 0)' ? null : colour;
  }, edge);

test('a page iOS left moved by the status bar goes back, and the button is where it is drawn', async ({ page }) => {
  await page.setViewportSize(UPRIGHT);
  await field(page);
  await page.evaluate(() => {
    document.documentElement.style.height = 'calc(100% + 59px)';
    scrollTo(0, 59);
  });
  await expect.poll(() => page.evaluate(() => [scrollY, document.body.getBoundingClientRect().top])).toEqual([0, 0]);
  const a = (await page.locator('#buttons [data-button="a"]').boundingBox())!;
  await page.touchscreen.tap(a.x + a.width / 2, a.y + a.height / 2);
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave());
});

test("iOS's strips have a plain colour: black over the title and the field, the controls' own under them", async ({ page }) => {
  await page.setViewportSize(UPRIGHT);
  await skipSetup(page);
  await page.goto('/?packs=fixture&title');
  await expect(page.locator('#title')).toBeVisible({ timeout: 20_000 });
  await splashGone(page);
  /** A Home Screen app's strip under the status bar goes by `body`. */
  const body = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const strip = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  expect(await body()).toBe('rgb(0, 0, 0)');
  expect([await edgeColour(page, 'top'), await edgeColour(page, 'bottom')]).toEqual(['rgb(0, 0, 0)', strip]);
  await field(page);
  await splashGone(page);
  expect(await body()).toBe('rgb(0, 0, 0)');
  expect([await edgeColour(page, 'top'), await edgeColour(page, 'bottom')]).toEqual(['rgb(0, 0, 0)', strip]);
  // Under Options, a light screen over the whole page, the strip is that screen's own.
  await page.evaluate(() => document.body.append(Object.assign(document.createElement('div'), { className: 'os-options' })));
  expect(await body()).toBe(strip);
});

test('a battle sideways reaches the edges of the glass, its buttons and boxes inside the safe area', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(SIDEWAYS);
  await field(page);
  await page.locator('#buttons [data-button="a"]').tap();
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running());
  const state = await page.evaluate(() => window.openSinnohApp!.game.state);
  const mon = setupPokemon(state as GameState, registries, 0, 'fixture:SPECIES_DRIPLING' as Id, 5);
  await page.evaluate(async (mon) => {
    const { game } = window.openSinnohApp!;
    game.state.party.splice(0, game.state.party.length, mon);
    await game.loadBattleEngine();
    game.world.startBattle({ kind: 'first', trainers: ['fixture:TRAINER_RIVAL_FIRST'], wild: [] });
  }, mon);
  await page.waitForFunction(() => window.openSinnohApp!.game.battle?.view().prompt?.kind === 'command', undefined, { timeout: 60_000 });
  const measure = async (insets: typeof SIDEWAYS_INSETS) => {
    await page.evaluate((i) => window.openSinnohSafeArea!(i), insets);
    await settle(page);
    return page.evaluate(() => {
      const box = (r: { x: number; y: number; width: number; height: number }) => ({ left: r.x, top: r.y, right: r.x + r.width, bottom: r.y + r.height });
      const canvas = document.getElementById('battle-canvas') as HTMLCanvasElement;
      const g = canvas.getContext('2d')!;
      const [w, h] = [canvas.width, canvas.height];
      const scene = window.openSinnohApp!.battleScene();
      return {
        canvas: box(canvas.getBoundingClientRect()),
        corners: [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]].map(([x, y]) => g.getImageData(x!, y!, 1, 1).data[3]),
        scene: box(scene.rect),
        scale: scene.scale,
        inside: [...scene.healthboxes.map((b) => box(b.rect)), ...[...document.querySelectorAll('.battle-card, .battle-card button')].map((e) => box(e.getBoundingClientRect()))],
      };
    });
  };
  const notched = await measure(SIDEWAYS_INSETS);
  expect(notched.canvas).toEqual({ left: 0, top: 0, right: 932, bottom: 430 });
  expect(notched.corners).toEqual([255, 255, 255, 255]);
  expect(notched.inside.length).toBeGreaterThan(3);
  for (const b of notched.inside) {
    expect.soft(b.left, JSON.stringify(b)).toBeGreaterThanOrEqual(59);
    expect.soft(b.right, JSON.stringify(b)).toBeLessThanOrEqual(932 - 59);
    expect.soft(b.bottom, JSON.stringify(b)).toBeLessThanOrEqual(430 - 21 + 0.5);
  }
  // In the middle of the safe area; without insets, of the view.
  expect((notched.scene.left + notched.scene.right) / 2).toBeCloseTo(466, 0);
  const plain = await measure({ top: 0, right: 0, bottom: 0, left: 0 });
  expect((plain.scene.left + plain.scene.right) / 2).toBeCloseTo(466, 0);
  expect(plain.scene.top).toBeCloseTo(430 - (224 * plain.scale) / 3, 0);
});
