/**
 * Camera regions on the real ROM (OPENSINNOH_NDS_ROM; skipped without it), in the bundled Fogbound Valley expansion
 * (`Zone.cameraRegions`): next to a shrine stone, by the pond and out on Mistmere's jetty the camera blends from the
 * zone's preset to the mod's own (between them for a few ticks, never a jump) and back when the player walks out; the
 * dragon's flight over the glade plays under the Stone of Dawn's camera, and the descent's free camera pans over the
 * lake under the jetty's. Screenshots go to OPENSINNOH_CAMERA_SHOTS, else test-artifacts/fogbound-camera (gitignored:
 * ROM content, never commit).
 */
import { expect, test, type Page } from '@playwright/test';
import type { GameState } from '@opensinnoh/contracts';
import { waitForScene } from '../../packages/cli/src/browser.ts';
import { seedHgssStandIn, seedRomImport } from './seed.ts';

const ROM = process.env.OPENSINNOH_NDS_ROM;
const SHOTS = process.env.OPENSINNOH_CAMERA_SHOTS ?? 'test-artifacts/fogbound-camera';
const MOD = 'fogbound-valley';
const ZONE_CAMERA = 'platinum:CAMERA_TYPE_ZOOMED_IN';
const SHRINE = `${MOD}:CAMERA_SHRINE`;
const POND = `${MOD}:CAMERA_POND`;
const JETTY = `${MOD}:CAMERA_JETTY`;
/** Mistmere's own camera, and its distance (the region cameras are closer). */
const MERE_CAMERA = 'platinum:CAMERA_TYPE_DEFAULT';
const BLEND = 'render:camera-region';

test.describe.configure({ mode: 'serial' });
test.skip(!ROM, 'OPENSINNOH_NDS_ROM is not set');

let page: Page;
let project = '';
const errors: string[] = [];

interface Stats {
  frames: number;
  camera: { id: string; distance: number; pitch: number; fovY: number } | null;
}
const camera = () => page.evaluate(() => (globalThis as unknown as { openSinnohRenderStats: Stats }).openSinnohRenderStats.camera!);

/** Waits until the field has drawn `n` more frames. */
const frames = (n = 3) =>
  page.evaluate(async (n) => {
    const s = (globalThis as unknown as { openSinnohRenderStats: Stats }).openSinnohRenderStats;
    const from = s.frames;
    while (s.frames - from < n) await new Promise(requestAnimationFrame);
  }, n);

/** Runs `ticks` game ticks, then lets the field draw them. */
async function advance(ticks: number): Promise<void> {
  await page.evaluate((n) => window.openSinnohGame!.advance(n), ticks);
  await frames();
}

const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${project}-${name}.png` });

test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(180_000);
  project = info.project.name;
  const use = info.project.use;
  const context = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, deviceScaleFactor: use.deviceScaleFactor, isMobile: use.isMobile, hasTouch: use.hasTouch });
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await seedRomImport(page);
  await seedHgssStandIn(page);
  // The expansion on, as Options > DATA leaves it (mod-saves.rom.spec.ts).
  await page.evaluate((mod) => localStorage.setItem('lantern-nds:mods', JSON.stringify([mod])), MOD);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
  await waitForScene(page);
  expect(await page.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id))).toEqual(['platinum', 'hgss', MOD]);
});

test.afterAll(async () => {
  await page?.context().close();
});

/** Arrives in the glade (or `zone`) at (x, z), at noon, with `vars`/`flags` set over a fresh game. */
async function arrive(
  x: number,
  z: number,
  facing: 'up' | 'down' | 'left' | 'right',
  edit: { vars?: Record<string, number>; flags?: Record<string, boolean>; zone?: string } = {},
): Promise<void> {
  const state: GameState = await page.evaluate(async () => {
    await window.openSinnohGame!.reset(1);
    return window.openSinnohGame!.snapshot().state;
  });
  state.player = { zone: `${MOD}:${edit.zone ?? 'FOGBOUND_VALLEY'}` as never, x, z, y: 0, facing };
  state.objects = [];
  state.follower = null;
  Object.assign(state.vars, edit.vars);
  Object.assign(state.flags, edit.flags);
  await page.evaluate((json) => window.openSinnohGame!.load(json, 'arrival'), JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: '1970-01-01T00:00:00.000Z', state }));
  await page.evaluate(() => window.openSinnohGame!.setClock(undefined, '12:00'));
  await page.evaluate(() => window.openSinnohGame!.advance(60));
  await waitForScene(page);
  await frames();
}

/** One step `dir` to (x, z), the button released once the player is there. */
async function step(dir: 'up' | 'down' | 'left' | 'right', x: number, z: number): Promise<void> {
  const ticks = await page.evaluate(
    ([dir, x, z]) => {
      const g = window.openSinnohGame!;
      g.press(dir as 'up');
      const t = g.until({ kind: 'position', x: x as number, z: z as number }, 120);
      g.release(dir as 'up');
      return t;
    },
    [dir, x, z] as const,
  );
  expect(ticks, `the player reaches (${x}, ${z})`).not.toBeNull();
  // The first frame on the new tile starts the blend.
  await frames();
}

/**
 * Into a region and out: the zone's camera (`zone`, at `far`), half way, the region's (`dist` its distance), and back
 * by half way.
 */
async function blendInAndOut(
  name: string,
  region: string,
  dist: number,
  ticks: number,
  into: () => Promise<void>,
  out: () => Promise<void>,
  [zone, far] = [ZONE_CAMERA, 515.5],
): Promise<void> {
  expect((await camera()).id).toBe(zone);
  await shot(`${name}-outside`);
  await into();
  await advance(Math.round(ticks / 2));
  const half = await camera();
  expect(half.id, 'between the presets, not a jump').toBe(BLEND);
  expect(half.distance).toBeGreaterThan(dist);
  expect(half.distance).toBeLessThan(far);
  await shot(`${name}-blending`);
  await advance(ticks);
  expect((await camera()).id).toBe(region);
  await shot(`${name}-inside`);
  await out();
  await advance(Math.round(ticks / 2));
  expect((await camera()).id).toBe(BLEND);
  await advance(ticks);
  expect((await camera()).id).toBe(zone);
}

test('a shrine stone: the lower, closer camera blends in and back out', async () => {
  test.setTimeout(120_000);
  await arrive(12, 14, 'left');
  await blendInAndOut('dusk', SHRINE, 400, 24, () => step('left', 11, 14), () => step('right', 12, 14));
  await arrive(17, 10, 'right');
  await blendInAndOut('noon', SHRINE, 400, 24, () => step('right', 18, 10), () => step('left', 17, 10));
  expect(errors).toEqual([]);
});

test('the pond: its own camera over the clearing', async () => {
  test.setTimeout(120_000);
  await arrive(17, 13, 'down');
  await blendInAndOut('pond', POND, 440, 30, () => step('down', 17, 14), () => step('up', 17, 13));
  // The reading spot, east of the pond.
  await arrive(17, 15, 'left');
  expect((await camera()).id, 'a warp in starts at the region camera').toBe(POND);
  await shot('pond-reading');
  expect(errors).toEqual([]);
});

/** Shows each message up to the one that has `words`, closing the ones before. */
const until = (words: string) =>
  page.evaluate((words) => {
    const g = window.openSinnohGame!;
    for (let i = 0; i < 12; i++) {
      if (g.until({ kind: 'message' }, 600) === null) return 'no message';
      const text = g.snapshot().view.message!.text;
      if (text.includes(words)) return null;
      if (g.advanceText(600, true) === null) return `stuck at "${text}"`;
    }
    return `never "${words}"`;
  }, words);
const pressA = () =>
  page.evaluate(() => {
    window.openSinnohGame!.press('a');
    window.openSinnohGame!.advance(1);
    window.openSinnohGame!.release('a');
  });

test("the dragon's flight over the glade, under the Stone of Dawn's camera", async () => {
  test.setTimeout(120_000);
  // The tale read up to Noon with every verse copied, the Grunt gone: the Stone of Dawn wakes the dragon.
  const verses = Object.fromEntries(['DUSK', 'NOON', 'DAWN'].map((v) => [`${MOD}:FLAG_VERSE_${v}`, true]));
  await arrive(20, 13, 'right', { vars: { [`${MOD}:VAR_FOGBOUND_QUEST`]: 4 }, flags: { ...verses, [`${MOD}:FLAG_HIDE_GRUNT`]: true } });
  expect((await camera()).id).toBe(SHRINE);
  await shot('dawn-inside');
  await pressA();
  expect(await until('Over the pond')).toBeNull();
  await page.evaluate(() => window.openSinnohGame!.advanceText(600, true));
  // Part way through the flight (12 tiles east, then north, at the fastest walk).
  await advance(24);
  expect((await camera()).id).toBe(SHRINE);
  await shot('dawn-flight');
  expect(await until('swept over')).toBeNull();
  await frames();
  expect((await camera()).id).toBe(SHRINE);
  expect(errors).toEqual([]);
});

test("Mistmere's jetty: its own camera, and the descent's free camera over the lake under it", async () => {
  test.setTimeout(120_000);
  const awake = { zone: 'MISTMERE', vars: { [`${MOD}:VAR_FOGBOUND_QUEST`]: 5 } };
  await arrive(29, 38, 'up', awake);
  await blendInAndOut('jetty', JETTY, 440, 30, () => step('up', 29, 36), () => step('down', 29, 37), [MERE_CAMERA, 666.93]);
  // Out along the jetty: the lake churns, the camera turns to the water and the Dragonite comes down at its end.
  await arrive(29, 36, 'up', awake);
  expect((await camera()).id).toBe(JETTY);
  await step('up', 29, 35);
  expect(await until('churn')).toBeNull();
  await shot('jetty-churns');
  await page.evaluate(() => window.openSinnohGame!.advanceText(600, true));
  await advance(40);
  expect((await camera()).id).toBe(JETTY);
  await shot('jetty-pan');
  expect(await until('descended')).toBeNull();
  await frames();
  expect((await camera()).id).toBe(JETTY);
  await shot('jetty-descended');
  expect(errors).toEqual([]);
});
