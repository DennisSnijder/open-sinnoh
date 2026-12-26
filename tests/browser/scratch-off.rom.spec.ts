/**
 * The Battle Frontier's Scratch-Off Cards in the app on the real ROM (OPENSINNOH_NDS_ROM; desktop and phone): the app is
 * opened through the attendant's script (tests/rom-replays sys-scratch-off's setup), three cards are picked by clicking
 * or tapping them, the first card is scratched with the mouse (desktop) or a finger (phone) until a cell is revealed,
 * and the cards are stopped with NEXT CARD / CANCEL and YES. The composition is checked at each beat: one stage inside
 * the viewport with the ROM's art on its canvas, the targets inside it. Screenshots go to test-artifacts (ROM content,
 * never commit).
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { AppView, Registries, ScratchOffView } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { pageDriver } from '../../packages/cli/src/browser.ts';
import { romSlice } from '../rom.ts';
import { canvasStats } from './canvas.ts';
import { runReplay } from './replay.ts';
import { seedRomImport } from './seed.ts';
import { readReplay, resolveReplay } from '../rom-replays/sys-replays.ts';

const ROM = process.env.OPENSINNOH_NDS_ROM;
const SHOTS = 'test-artifacts/scratch-off';
/** The composition: the prize board above, the card from y 184. */
const W = 256;
const H = 376;
const CARD_Y = 184;
/** The first cell's touch box (sScratchCellHitboxes[0]). */
const CELL = { left: 32, top: 21, right: 89, bottom: 54 };

test.describe.configure({ mode: 'serial' });
test.skip(!ROM, 'OPENSINNOH_NDS_ROM is not set');

let registries: Registries;
let context: BrowserContext;
let page: Page;
let phone = false;
const errors: string[] = [];

test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(120_000);
  registries = loadGamePacks([romSlice().pack]).registries;
  const use = info.project.use;
  phone = !!use.isMobile;
  context = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, ...(use.isMobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: use.deviceScaleFactor } : {}) });
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
});

test.afterAll(async () => {
  await context?.close();
});

test('import the ROM', async () => {
  test.setTimeout(420_000);
  await seedRomImport(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
});

const view = async () => {
  const v = (await page.evaluate(() => window.openSinnohGame!.snapshot().app)) as AppView | null;
  return v?.app === 'scratch-off' ? (v as ScratchOffView) : null;
};
/** Replay mode ticks only through the bridge: advance a few ticks, then look. */
const advance = (n: number) => page.evaluate((t) => window.openSinnohGame!.advance(t), n);
const until = async (ok: (v: ScratchOffView | null) => boolean, what: string) =>
  expect.poll(async () => (ok(await view()) ? true : (await advance(2), ok(await view()))), { timeout: 30_000, intervals: [20], message: what }).toBe(true);

/** The stage: one, inside the viewport, the ROM's art on its canvas; the targets inside it. */
async function composition(name: string, targets: number) {
  await page.waitForSelector('.scratch-scene .ds-scene-canvas', { timeout: 20_000 });
  expect(await page.locator('.scratch-scene').count(), name).toBe(1);
  // The DOM follows the view on the next frame.
  await expect.poll(() => page.locator('.scratch-target').count(), { timeout: 10_000 }).toBe(targets);
  const s = await page.evaluate(() => {
    const r = document.querySelector('.scratch-scene .ds-scene-stage')!.getBoundingClientRect();
    const t = [...document.querySelectorAll('.scratch-target')].map((e) => e.getBoundingClientRect());
    return { x: r.x, y: r.y, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, targets: t.length, inside: t.every((b) => b.x >= r.x - 0.5 && b.y >= r.y - 0.5 && b.right <= r.right + 0.5 && b.bottom <= r.bottom + 0.5) };
  });
  await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-${name}.png` });
  expect(s.h / s.w, name).toBeCloseTo(H / W, 2);
  expect(s.x, name).toBeGreaterThanOrEqual(-0.5);
  expect(s.y, name).toBeGreaterThanOrEqual(-0.5);
  expect(s.x + s.w, name).toBeLessThanOrEqual(s.vw + 0.5);
  expect(s.y + s.h, name).toBeLessThanOrEqual(s.vh + 0.5);
  expect(s.w, name).toBeGreaterThan(Math.min(s.vw, (s.vh * W) / H) * 0.7);
  expect(s.targets, name).toBe(targets);
  expect(s.inside, `${name}: ${JSON.stringify(s)}`).toBe(true);
  await expect.poll(async () => (await canvasStats(page, '.scratch-scene .ds-scene-canvas')).colours, { timeout: 20_000 }).toBeGreaterThan(24);
}

async function click(selector: string) {
  // The targets are redrawn when the view's phase changes: wait for a frame that leaves one in place.
  let box = null;
  for (let i = 0; i < 50 && !box; i++) {
    await page.locator(selector).waitFor({ timeout: 10_000 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    box = await page.locator(selector).boundingBox();
  }
  if (!box) throw new Error(`no ${selector} to click`);
  if (phone) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await advance(1);
}

/** The canvas pixel at composition (x, y). */
const pixel = (x: number, y: number) =>
  page.evaluate(([px, py]) => [...document.querySelector<HTMLCanvasElement>('.scratch-scene .ds-scene-canvas')!.getContext('2d')!.getImageData(px!, py!, 1, 1).data].slice(0, 3), [x, y]);

/** Rubs the first cell with the mouse or a finger, row by row, a tick per move. */
async function rub() {
  const r = (await page.locator('.scratch-scene .ds-scene-canvas').boundingBox())!;
  const at = (x: number, y: number) => ({ x: r.x + ((x + 0.5) * r.width) / W, y: r.y + ((CARD_Y + y + 0.5) * r.height) / H });
  const cdp = phone ? await context.newCDPSession(page) : null;
  for (let y = CELL.top + 2; y <= CELL.bottom - 2; y += 4) {
    const a = at(CELL.left + 2, y);
    if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] });
    else {
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
    }
    await advance(1);
    for (let x = CELL.left + 8; x <= CELL.right - 2; x += 6) {
      const p = at(x, y);
      if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] });
      else await page.mouse.move(p.x, p.y);
      await advance(1);
    }
    if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    else await page.mouse.up();
    await advance(1);
    const v = await view();
    if (!v || v.phase !== 'scratch' || v.revealed.includes(0)) break;
  }
}

test('the attendant opens the app: pick three cards, scratch the first, stop the cards', async () => {
  test.setTimeout(300_000);
  errors.length = 0;
  const lines = readReplay('sys-scratch-off.replay').split('\n');
  const open = lines.findIndex((l) => l.startsWith('until app scratch-off'));
  const driver = pageDriver(page, SHOTS, `${test.info().project.name}-scratch-off`);
  const r = await runReplay(driver, lines.slice(0, open + 1).join('\n'), { registries, name: 'sys-scratch-off.replay', resolve: resolveReplay, repeat: false });
  expect(r.error).toBeUndefined();

  await until((v) => v?.phase === 'pick', 'the cards are dealt');
  await composition('pick', 4);
  for (const card of [1, 2, 0]) {
    await until((v) => v?.phase === 'pick', 'the cards are dealt');
    await click(`.scratch-card >> nth=${card}`);
    expect((await view())?.phase).toBe('pull');
  }
  expect((await view())?.picks).toEqual([1, 2, 0]);

  await until((v) => v?.phase === 'scratch', 'the first card is up');
  await composition('card', 1);
  // The cover over the first cell before and after the rub.
  const centre = { x: (CELL.left + CELL.right) >> 1, y: CARD_Y + ((CELL.top + CELL.bottom) >> 1) };
  const before = await pixel(centre.x, centre.y);
  await rub();
  const v = (await view())!;
  expect(v.erased.length).toBeGreaterThan(20);
  expect(v.revealed[0]).toBe(0);
  if (v.phase === 'scratch') expect(await pixel(centre.x, centre.y)).not.toEqual(before);
  await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-scratched.png` });

  // Stop each card that is still up: NEXT CARD (CANCEL on the last), YES.
  for (let i = 0; i < 3 && (await view()); i++) {
    await until((s) => s === null || s.phase === 'scratch', 'a card to stop');
    if (!(await view())) break;
    await click('.scratch-skip');
    await until((s) => s?.phase === 'confirm', 'the stop question');
    if (i === 0) await composition('confirm', 3);
    await click('.scratch-yesno >> nth=0');
  }
  // The fade is over the prizes' names too (DOM text over the canvas).
  await expect.poll(async () => (await view())?.fade || (await advance(1), 0), { timeout: 30_000, intervals: [1] }).toBeGreaterThan(0);
  const dark = await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { filter: document.querySelector<HTMLElement>('.scratch-scene')!.style.filter, fade: (window.openSinnohGame!.snapshot().app as { fade: number }).fade };
  });
  expect(dark.filter).toBe(`brightness(${1 - dark.fade / 16})`);
  await until((s) => s === null, 'the app closes');
  expect(errors).toEqual([]);
});
