/**
 * The Dance Competition in the app on the real ROM (OPENSINNOH_NDS_ROM; desktop and phone), through
 * `window.openSinnohGame` and tests/rom-replays sys-contest-practice-dance. While the step buttons show, the replay's
 * steps go in as a player's would: on the desktop the first measure by the keyboard's arrows and the second by the
 * mouse on the buttons, on the phone by touching the buttons. The replay's own check (the steps' points, the lead's
 * maximum) proves each one landed on its tick. At each screenshot line the scene is checked: one picture that fills the
 * view, the dancers at a whole-pixel scale on the ROM's backdrop, the MC's message box, and while the round dances the
 * ROM's four buttons in the view, clear of the touch controls and of each other; and once on a phone on its side. Then
 * a full contest's dance (sys-contest-normal-cool to the song): the dancers in their visual-round outfits. Screenshots go to test-artifacts (ROM content, never commit).
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { AppView, ContestView, NewGame, Registries } from '@opensinnoh/contracts';
import type { Button, Id } from '@opensinnoh/core';
import { loadGamePacks } from '@opensinnoh/game';
import { accessoryOpaque } from '@opensinnoh/services';
import { pageDriver } from '../../packages/cli/src/browser.ts';
import { romSlice } from '../rom.ts';
import { runReplay } from './replay.ts';
import { seedRomImport } from './seed.ts';
import { settle } from './settle.ts';
import { readReplay, resolveReplay } from '../rom-replays/sys-replays.ts';

const ROM = process.env.OPENSINNOH_NDS_ROM;
const SHOTS = 'test-artifacts/contest-dance';
const KEYS: Partial<Record<Button, string>> = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
const STEP: Partial<Record<Button, number>> = { up: 0, down: 1, left: 2, right: 3 };

test.describe.configure({ mode: 'serial' });
test.skip(!ROM, 'OPENSINNOH_NDS_ROM is not set');

let registries: Registries;
let context: BrowserContext;
let page: Page;
const errors: string[] = [];

test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(120_000);
  registries = loadGamePacks([romSlice().pack]).registries;
  const use = info.project.use;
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

const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const dance = async () => {
  const v = (await page.evaluate(() => window.openSinnohGame!.snapshot().app)) as AppView | null;
  return v?.app === 'contest' && v.round?.round === 'dance' && !v.round.placeholder ? v.round : null;
};

/** One picture: the canvas fills the view, lit to its corners by the ROM's art, the dancers at `scale` CSS px per DS px (whole device px) with their places in the view. */
async function stage(name: string, scale: number) {
  // The ROM's backdrop is drawn once its picture has loaded.
  await page.waitForSelector('.contest-dance-scene.rom', { timeout: 20_000 });
  await frame();
  const s = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.contest-dance-scene .ds-scene-canvas')!;
    const rect = (e: Element) => (({ x, y, width, height }) => ({ x, y, width, height }))(e.getBoundingClientRect());
    const { width: w, height: h } = canvas;
    const g = canvas.getContext('2d')!;
    const corners = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]].map(([x, y]) => [...g.getImageData(x!, y!, 1, 1).data]);
    return { canvas: rect(canvas), layer: rect(document.querySelector('.ui-layer')!), stage: rect(document.querySelector('.contest-dance-scene .dance-stage')!), corners, dpr: devicePixelRatio, w };
  });
  expect(s.canvas, name).toEqual(s.layer);
  expect(s.w, name).toBe(Math.round(s.canvas.width * s.dpr));
  for (const c of s.corners) expect(Math.max(...c.slice(0, 3)), name).toBeGreaterThan(60);
  const k = s.stage.width / 256;
  expect(k, name).toBeCloseTo(scale, 3);
  expect(Math.abs(k * s.dpr - Math.round(k * s.dpr)), name).toBeLessThan(0.01);
  // The columns and rows the dancers take (contest-dance-layout.ts SPAN).
  expect(s.stage.x + 11 * k, name).toBeGreaterThanOrEqual(s.canvas.x - 0.5);
  expect(s.stage.x + 245 * k, name).toBeLessThanOrEqual(s.canvas.x + s.canvas.width + 0.5);
  expect(s.stage.y, name).toBeGreaterThanOrEqual(-2 * k);
  expect(s.stage.y + 152 * k, name).toBeLessThanOrEqual(s.canvas.y + s.canvas.height);
}

/** The step buttons: four, comfortable to touch, in the view, clear of the on-screen controls, the HUD and each other. */
async function pad(name: string) {
  await expect(page.locator('.contest-dance-scene .dance-pad.shown .dance-step'), name).toHaveCount(4);
  const s = await page.evaluate(() => {
    const rects = (q: string) => [...document.querySelectorAll(q)].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0).map(({ left, top, right, bottom }) => ({ left, top, right, bottom }));
    const [view] = rects('.contest-dance-scene');
    const steps = rects('.dance-step');
    const hits = steps.map((r) => document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)?.closest<HTMLElement>('[data-tap]')?.dataset.tap);
    return { view: view!, steps, hits, others: rects('.controls button, .ui-hud button') };
  });
  expect(s.hits, name).toEqual(['step:0', 'step:1', 'step:2', 'step:3']);
  s.steps.forEach((r, i) => {
    expect(r.right - r.left, name).toBeGreaterThanOrEqual(48);
    expect(r.left, name).toBeGreaterThanOrEqual(s.view.left - 0.5);
    expect(r.top, name).toBeGreaterThanOrEqual(s.view.top - 0.5);
    expect(r.right, name).toBeLessThanOrEqual(s.view.right + 0.5);
    expect(r.bottom, name).toBeLessThanOrEqual(s.view.bottom + 0.5);
    for (const o of [...s.steps.slice(i + 1), ...s.others]) expect(r.right <= o.left + 0.5 || o.right <= r.left + 0.5 || r.bottom <= o.top + 0.5 || o.bottom <= r.top + 0.5, `${name}: button ${i} clear of ${JSON.stringify(o)}`).toBe(true);
  });
}

/** The dancers' scale on each project's view, and on the phone turned on its side. */
const SCALE: Record<string, number> = { desktop: 3, phone: 5 / 3 };
const SIDEWAYS = { size: { width: 844, height: 390 }, scale: 5 / 3 };
const scale = () => SCALE[test.info().project.name]!;

const CHECKS: Record<string, (name: string) => Promise<void>> = {
  async 'dance-intro'(name) {
    const v = await dance();
    expect(v?.message, name).toBeTruthy();
    await page.waitForSelector('.contest-dance-scene .msg-box', { timeout: 20_000 });
    await stage(name, scale());
  },
  async 'dance-backup'(name) {
    const v = await dance();
    expect(v?.buttons, name).toBeTruthy();
    expect(v?.dancers, name).toHaveLength(4);
    await stage(name, scale());
    await pad(name);
  },
  async 'dance-lead'(name) {
    const v = await dance();
    expect(v?.timeline.notes.some((n) => n.anim === 0), name).toBe(true);
    await stage(name, scale());
    await pad(name);
  },
};

test('sys-contest-practice-dance in the app: the steps by keys, mouse and touch, the screens at each screenshot line', async () => {
  test.setTimeout(900_000);
  const project = test.info().project.name;
  const phone = project !== 'desktop';
  const base = pageDriver(page, SHOTS, `${project}-dance`);
  const seen: string[] = [];
  let steps = 0;
  let banners = 0;
  /** The instruction banner: one line of text, inside its box and the view. */
  const banner = async () => {
    await frame();
    const s = await page.evaluate(() => {
      const rect = (e: Element) => (({ left, top, right, bottom }) => ({ left, top, right, bottom }))(e.getBoundingClientRect());
      const box = document.querySelector('.dance-banner')!;
      return { box: rect(box), view: rect(document.querySelector('.contest-dance-scene')!), lines: [...box.querySelectorAll('canvas')].map(rect) };
    });
    expect(s.lines.length, 'banner').toBeGreaterThan(0);
    for (const l of s.lines) {
      expect(l.right, 'banner').toBeLessThanOrEqual(s.box.right + 0.5);
      expect(l.bottom, 'banner').toBeLessThanOrEqual(s.box.bottom + 0.5);
    }
    expect(s.box.left, 'banner').toBeGreaterThanOrEqual(s.view.left - 0.5);
    expect(s.box.right, 'banner').toBeLessThanOrEqual(s.view.right + 0.5);
    banners++;
  };
  const onPad = async () => {
    // The pad shows with the frame after its tick.
    await frame();
    return (await page.locator('.contest-dance-scene .dance-pad.shown').count()) > 0;
  };
  const driver = {
    ...base,
    async advance(n: number) {
      // The backup steps' long wait: the lead's banner comes up in it.
      if (seen.at(-1) === 'dance-backup' && !banners)
        for (; n > 0 && !banners; n -= Math.min(n, 10)) {
          await base.advance(Math.min(n, 10));
          if ((await dance())?.banner) await banner();
        }
      if (n > 0) await base.advance(n);
    },
    async press(b: Button) {
      if (STEP[b] === undefined || !(await onPad())) return base.press(b);
      steps++;
      if (!phone && steps <= 3) return page.keyboard.down(KEYS[b]!);
      const box = (await page.locator(`.contest-dance-scene .dance-step[data-tap="step:${STEP[b]}"]`).boundingBox())!;
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      if (phone) await page.touchscreen.tap(x, y);
      else {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.up();
      }
    },
    async release(b: Button) {
      if (STEP[b] === undefined || !(await onPad())) return base.release(b);
      if (!phone && steps <= 3) await page.keyboard.up(KEYS[b]!);
    },
    async screenshot(name: string) {
      await frame();
      await CHECKS[name]!(name);
      seen.push(name);
      const path = await base.screenshot!(name);
      if (phone && name === 'dance-backup') {
        const size = page.viewportSize()!;
        await page.setViewportSize(SIDEWAYS.size);
        await settle(page);
        await stage(`${name}, sideways`, SIDEWAYS.scale);
        await pad(`${name}, sideways`);
        await base.screenshot!(`${name}-sideways`);
        await page.setViewportSize(size);
        await settle(page);
      }
      return path;
    },
  };
  const result = await runReplay(driver, readReplay('sys-contest-practice-dance.replay'), { registries, seed: 1, name: 'sys-contest-practice-dance.replay', resolve: resolveReplay, repeat: false });
  expect(result.error).toBeUndefined();
  expect(result.ok).toBe(true);
  expect(seen).toEqual(['dance-intro', 'dance-backup', 'dance-lead']);
  expect(steps).toBe(6);
  expect(banners).toBe(1);
  expect(errors).toEqual([]);
  // The view the replay ended on is the field again.
  expect(((await page.evaluate(() => window.openSinnohGame!.snapshot().app)) as ContestView | null)?.app ?? null).not.toBe('contest');
});

/**
 * A full contest's dance (sys-contest-normal-cool up to the end of the MC's pages, before the song's steps): the dancers
 * wear the visual round's outfits (decomp ov17_0224A134), Staravia its White Fluff, the NPCs their records'. Each
 * accessory is drawn (the scene counts the pictures it drew), and the White Fluff's opaque pixels over Staravia's head
 * show on the stage canvas as near-white.
 */
test('sys-contest-normal-cool to the dance: the dancers wear their outfits', async () => {
  test.setTimeout(900_000);
  const project = test.info().project.name;
  const base = pageDriver(page, SHOTS, `${project}-dance-outfits`);
  const lines = readReplay('sys-contest-normal-cool.replay').split('\n');
  const cut = lines.findIndex((l) => l.startsWith('until state app.round.buttons.dim false'));
  expect(cut).toBeGreaterThan(0);
  const text = [...lines.slice(0, cut), '+2 screenshot dance-outfits'].join('\n');
  let checked = false;
  const driver = {
    ...base,
    async screenshot(name: string) {
      // The full contest's own screenshot lines are checked by contests.rom.spec.ts.
      if (name !== 'dance-outfits') return '';
      await frame();
      const v = (await dance())!;
      expect(v.dancers, name).toHaveLength(4);
      const player = v.dancers.find((d) => d.player)!;
      expect(player.accessories.map((a) => a.accessory), name).toEqual([0]);
      expect(player.shade, name).toBe(0);
      expect(v.dancers.some((d) => !d.player && d.accessories.length), name).toBe(true);
      const total = v.dancers.reduce((n, d) => n + d.accessories.length, 0);
      await page.waitForFunction((n) => document.querySelector<HTMLElement>('.contest-dance-scene')?.dataset.accessories === String(n), total, { timeout: 20_000 });
      // The White Fluff's opaque pixels where Staravia draws them (its centre, the scale; it stands still between pages).
      const pic = (registries.newGame.get('platinum:NEW_GAME' as Id) as NewGame).contests!.accessories[0]!;
      const a = player.accessories[0]!;
      const points: [number, number][] = [];
      for (let y = 0; y < pic.height; y += 2) for (let x = 0; x < pic.width; x += 2) if (accessoryOpaque(pic, x, y)) points.push([Math.round(player.x + ((a.x + x) * player.scale) / 256), Math.round(player.y + ((a.y + y) * player.scale) / 256)]);
      expect(points.length, name).toBeGreaterThan(4);
      const white = await page.evaluate((pts) => {
        const canvas = document.querySelector<HTMLCanvasElement>('.contest-dance-scene .ds-scene-canvas')!;
        const g = canvas.getContext('2d')!;
        const at = canvas.getBoundingClientRect();
        const stage = document.querySelector('.contest-dance-scene .dance-stage')!.getBoundingClientRect();
        // The middle of a DS px on the canvas, in device px.
        const px = (n: number, from: number, to: number) => Math.floor((from - to + ((n + 0.5) * stage.width) / 256) * devicePixelRatio);
        return pts.filter(([x, y]) => [...g.getImageData(px(x, stage.x, at.x), px(y, stage.y, at.y), 1, 1).data].slice(0, 3).every((c) => c > 190)).length;
      }, points);
      expect(white / points.length, name).toBeGreaterThan(0.5);
      checked = true;
      return base.screenshot!(name);
    },
  };
  const result = await runReplay(driver, text, { registries, seed: 1, name: 'sys-contest-normal-cool.replay (to the dance)', resolve: resolveReplay, repeat: false });
  expect(result.error).toBeUndefined();
  expect(checked).toBe(true);
  expect(errors).toEqual([]);
});
