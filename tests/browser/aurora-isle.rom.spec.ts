/**
 * Aurora Isle (packs/aurora-isle) as the app ships it, on the real ROM (OPENSINNOH_NDS_ROM; skipped without it): turned
 * on in the Mods list's storage, every picture and model of it comes from the build. Up the stairs the camera comes
 * down behind the player; Froslass is beaten and in a white flash it is night, the aurora green over the sea; the lit
 * island has its sky by the clock. The island stays light: draw calls a frame are held to a bound. Screenshots go to
 * OPENSINNOH_AURORA_SHOTS, else test-artifacts/aurora-isle (gitignored: ROM content, never commit).
 */
import { expect, test, type Page } from '@playwright/test';
import type { GameState } from '@opensinnoh/contracts';
import { waitForScene } from '../../packages/cli/src/browser.ts';
import { seedRomImport } from './seed.ts';

const ROM = process.env.OPENSINNOH_NDS_ROM;
const SHOTS = process.env.OPENSINNOH_AURORA_SHOTS ?? 'test-artifacts/aurora-isle';
const MOD = 'aurora-isle';
const MAX_DRAW_CALLS = 260;

test.describe.configure({ mode: 'serial' });
test.skip(!ROM, 'OPENSINNOH_NDS_ROM is not set');

let page: Page;
let project = '';
const errors: string[] = [];

test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(180_000);
  project = info.project.name;
  const use = info.project.use;
  const context = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, deviceScaleFactor: use.deviceScaleFactor, isMobile: use.isMobile, hasTouch: use.hasTouch });
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  // The field's draw calls, counted at WebGL.
  await page.addInitScript(() => {
    const w = globalThis as unknown as { drawCalls: number };
    w.drawCalls = 0;
    const gl = WebGL2RenderingContext.prototype;
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'] as const) {
      const draw = gl[name] as (...args: unknown[]) => void;
      (gl as unknown as Record<string, unknown>)[name] = function (this: WebGL2RenderingContext, ...args: unknown[]) {
        w.drawCalls++;
        return draw.apply(this, args);
      };
    }
  });
  await seedRomImport(page);
  await page.evaluate((mod) => localStorage.setItem('lantern-nds:mods', JSON.stringify([mod])), MOD);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
  await waitForScene(page);
  expect(await page.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id))).toEqual(['platinum', MOD]);
});

test.afterAll(async () => {
  await page?.context().close();
});

const stats = () => page.evaluate(() => (globalThis as unknown as { openSinnohRenderStats: { frames: number; camera: { id: string } } }).openSinnohRenderStats);

/** Draw calls a frame, over the next ten. */
const drawCalls = () =>
  page.evaluate(async () => {
    const w = globalThis as unknown as { drawCalls: number; openSinnohRenderStats: { frames: number } };
    const next = () => new Promise(requestAnimationFrame);
    await next();
    const [calls, frames] = [w.drawCalls, w.openSinnohRenderStats.frames];
    while (w.openSinnohRenderStats.frames - frames < 10) await next();
    return Math.round((w.drawCalls - calls) / (w.openSinnohRenderStats.frames - frames));
  });

/** The frame's draw calls, noted in the report and held to the bound. */
async function light(): Promise<void> {
  const calls = await drawCalls();
  test.info().annotations.push({ type: 'draw calls', description: String(calls) });
  expect(calls).toBeLessThan(MAX_DRAW_CALLS);
}

/** Arrives in a zone of the island with the quest at `quest`, at `time`. */
async function arrive(zone: string, x: number, z: number, quest: number, time: string): Promise<void> {
  const state: GameState = await page.evaluate(async () => {
    await window.openSinnohGame!.reset(1);
    return window.openSinnohGame!.snapshot().state;
  });
  state.player = { zone: `${MOD}:${zone}` as never, x, z, y: 0, facing: 'up' };
  state.objects = [];
  state.follower = null;
  Object.assign(state.vars, { [`${MOD}:VAR_ARRIVED`]: 1, [`${MOD}:VAR_QUEST`]: quest });
  Object.assign(state.flags, Object.fromEntries(['REEF', 'WOOD', 'CAVE'].map((l) => [`${MOD}:FLAG_DARK_${l}`, false])), { [`${MOD}:FLAG_ICE_GONE`]: true, [`${MOD}:FLAG_TOWER_DARK`]: quest < 3 });
  await page.evaluate((time) => window.openSinnohGame!.setClock(undefined, time), time);
  await page.evaluate((json) => window.openSinnohGame!.load(json, 'arrival'), JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: '1970-01-01T00:00:00.000Z', state }));
  await page.evaluate(() => window.openSinnohGame!.advance(120));
  await waitForScene(page);
}

const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${project}-${name}.png` });

/** How much of the picture's upper third is the aurora's green. */
async function green(): Promise<number> {
  const png = (await page.screenshot()).toString('base64');
  return page.evaluate(async (png) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
    const canvas = new OffscreenCanvas(image.width, Math.floor(image.height * 0.6));
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 1]! > 140 && data[i + 1]! > data[i]! * 1.6 && data[i + 1]! > data[i + 2]! * 1.05) n++;
    return n / (data.length / 4);
  }, png);
}

test('up the stairs the camera comes down behind the player, and the sky is the snow\'s', async () => {
  test.setTimeout(120_000);
  await arrive('ISLE', 61, 54, 1, '12:00');
  expect((await stats()).camera.id).toBe(`${MOD}:CAMERA_ISLE`);
  await light();
  await page.evaluate(() => {
    const g = window.openSinnohGame!;
    g.press('up');
    g.until({ kind: 'position', x: 61, z: 48 }, 300);
    g.release('up');
  });
  // The blend starts with the first frame drawn on the summit, and runs by the game's ticks.
  await expect.poll(async () => {
    await page.evaluate(() => window.openSinnohGame!.advance(30));
    return (await stats()).camera.id;
  }).toBe(`${MOD}:CAMERA_SUMMIT`);
  expect(await green(), 'no aurora yet').toBeLessThan(0.002);
  await shot('summit-snow');
  expect(errors).toEqual([]);
});

test('with reduce motion the view cuts to the summit', async () => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await arrive('ISLE', 61, 54, 1, '12:00');
  expect((await stats()).camera.id).toBe(`${MOD}:CAMERA_ISLE`);
  const seen = await page.evaluate(async () => {
    const g = window.openSinnohGame!;
    const { openSinnohRenderStats: stats } = globalThis as unknown as { openSinnohRenderStats: { frames: number; camera: { id: string } } };
    const ids = new Set<string>();
    g.press('up');
    for (let i = 0; i < 90; i++) {
      g.advance(1);
      const from = stats.frames;
      while (stats.frames === from) await new Promise(requestAnimationFrame);
      ids.add(stats.camera.id);
    }
    g.release('up');
    return [...ids];
  });
  expect(seen).toEqual([`${MOD}:CAMERA_ISLE`, `${MOD}:CAMERA_SUMMIT`]);
  await page.emulateMedia({ reducedMotion: null });
  expect(errors).toEqual([]);
});

test('the night of the lamp: the aurora over the sea', async () => {
  test.setTimeout(120_000);
  await arrive('SUMMIT_NIGHT', 63, 51, 4, '12:00');
  expect(await green()).toBeGreaterThan(0.02);
  await light();
  await shot('aurora');
  expect(errors).toEqual([]);
});

test('the lit island: the aurora and the visitor at night, neither by day', async () => {
  test.setTimeout(120_000);
  const visitor = () => page.evaluate(() => window.openSinnohApp!.game.world.view().actors.some((a) => a.localId === 5));
  await arrive('ISLE_LIT', 63, 50, 4, '22:00');
  expect([await visitor(), (await green()) > 0.02]).toEqual([true, true]);
  await light();
  await shot('lit-night');
  await arrive('ISLE_LIT', 63, 50, 4, '12:00');
  await shot('lit-day');
  expect([await visitor(), (await green()) > 0.02]).toEqual([false, false]);
  await shot('lit-day');
  expect(errors).toEqual([]);
});
