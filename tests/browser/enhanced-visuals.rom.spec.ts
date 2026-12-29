/**
 * Enhanced visuals on the real ROM (OPENSINNOH_NDS_ROM; skipped without it), on desktop and phone: the angled camera
 * on a fogged route (Route 210 North) draws its fog from linear depth, so the field fades into the DS's fog colour
 * rather than into black; the night glows on a town's lamps and lit windows in SUBTLE and CINEMATIC, and on the street
 * lamps the map draws as land, and nowhere else (no bloom on pale albedo, no glow on the Poké Mart's or the Pokémon Center's roof trim); the angled
 * camera's cutaway around the player and an item under trees, and none in the ground at its feet; no white over the land at night; the DS look, the same to the pixel after the enhanced ones; a still field kept between frames; lamplight
 * on the ground, light through leaves, rain puddles and cloud shadows where and when they belong; and CINEMATIC's frame time on the phone (logged, with the quality the
 * renderer picked). Screenshots go to
 * test-artifacts/enhanced-visuals (gitignored: ROM content, never commit).
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { GameState } from '@opensinnoh/contracts';
import { waitForScene } from '../../packages/cli/src/browser.ts';
import { seedRomImport } from './seed.ts';

const ROM = process.env.OPENSINNOH_NDS_ROM;
const SHOTS = 'test-artifacts/enhanced-visuals';

test.describe.configure({ mode: 'serial' });
test.skip(!ROM, 'OPENSINNOH_NDS_ROM is not set');

let context: BrowserContext;
let page: Page;
let project = '';
const errors: string[] = [];

interface Stats {
  frames: number;
  renderMs: number[];
  gpuMs: number[];
  enhanced: { camera: string; lowPower: boolean } | null;
  enhancedFrame: { angled: boolean; lamps: number; quality: string } | null;
  weather: { id: string; fog: number | null }[];
}
const stats = () => page.evaluate(() => (globalThis as unknown as { openSinnohRenderStats: Stats }).openSinnohRenderStats);
const enhanced = (config: string | null) => page.evaluate((c) => (window as unknown as { openSinnohEnhanced: (c: string | null) => void }).openSinnohEnhanced(c), config);

/** Waits until the field has drawn `n` more frames. */
const frames = (n = 4) =>
  page.evaluate(async (n) => {
    const s = (globalThis as unknown as { openSinnohRenderStats: Stats }).openSinnohRenderStats;
    const from = s.frames;
    while (s.frames - from < n) await new Promise(requestAnimationFrame);
  }, n);

/** Mean RGB (0..255) of a horizontal band of the main canvas (0 top, 1 bottom), read in the frame it is drawn. */
const band = (from: number, to: number) =>
  page.evaluate(
    async ([from, to]) => {
      await new Promise(requestAnimationFrame);
      const src = document.getElementById('main-canvas') as HTMLCanvasElement;
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 64;
      const g = c.getContext('2d')!;
      g.drawImage(src, 0, src.height * from!, src.width, src.height * (to! - from!), 0, 0, 64, 64);
      const px = g.getImageData(0, 0, 64, 64).data;
      const sum = [0, 0, 0];
      for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) sum[k]! += px[i + k]!;
      return sum.map((v) => v / (px.length / 4));
    },
    [from, to] as const,
  );

test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(180_000);
  project = info.project.name;
  const use = info.project.use;
  context = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, deviceScaleFactor: use.deviceScaleFactor, isMobile: use.isMobile, hasTouch: use.hasTouch });
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  // After the graphics were lost (a test below), WebKit logs what three.js still lets go of them as errors.
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('object does not belong to this context') && errors.push(m.text()));
  await seedRomImport(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
  await waitForScene(page);
});

test.afterAll(async () => {
  await context?.close();
});

async function arrive(zone: string, x: number, z: number, facing: 'up' | 'down' | 'left' | 'right', time: string): Promise<void> {
  await enhanced(null);
  const state: GameState = await page.evaluate(() => window.openSinnohGame!.snapshot().state);
  state.player = { zone: `platinum:MAP_HEADER_${zone}` as never, x, z, y: 0, facing };
  state.objects = [];
  state.follower = null;
  await page.evaluate((json) => window.openSinnohGame!.load(json, 'arrival'), JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: '1970-01-01T00:00:00.000Z', state }));
  await page.evaluate((t) => window.openSinnohGame!.setClock(undefined, t), time);
  await page.evaluate(() => window.openSinnohGame!.advance(60));
  await waitForScene(page);
  await frames();
}

/** Switches the look and waits until the renderer draws it (the pipeline chunk loads on first use). */
async function look(config: string | null, angled = false): Promise<void> {
  await enhanced(config);
  if (config) await expect.poll(async () => (await stats()).enhancedFrame?.angled ?? null, { timeout: 20_000 }).toBe(angled);
  else await expect.poll(async () => (await stats()).enhanced).toBeNull();
  await page.evaluate(() => window.openSinnohGame!.advance(30));
  await waitForScene(page);
  await frames(8);
}

test('the angled camera keeps the fog on a fogged route', async () => {
  test.setTimeout(120_000);
  await arrive('ROUTE_210_NORTH', 501, 522, 'down', '12:00');
  expect((await stats()).weather.find((w) => w.fog !== null), 'Route 210 North is fogged').toBeTruthy();
  await page.screenshot({ path: `${SHOTS}/${project}-route-210-fog-ds.png` });
  const dsTop = await band(0, 0.15);
  await look('follow', true);
  await page.screenshot({ path: `${SHOTS}/${project}-route-210-fog-angled.png` });
  // The far field past the map fades into the fog's colour, as under the DS camera, not into the black rear plane.
  const top = await band(0, 0.15);
  const luma = (c: number[]) => 0.299 * c[0]! + 0.587 * c[1]! + 0.114 * c[2]!;
  expect(luma(top), 'the top of the angled view is fogged').toBeGreaterThan(luma(dsTop) * 0.8);
  await look('cinematic,follow', true);
  await page.screenshot({ path: `${SHOTS}/${project}-route-210-fog-cinematic-angled.png` });
  expect(errors).toEqual([]);
});

/** A clear night's haze (CLEAR_8) is behind the DS's picture and past its top: a taller or an angled one drew its white. */
test("no white over the land at night where the weather's haze lies behind it", async () => {
  test.setTimeout(120_000);
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [zone, x, z] of [['ROUTE_206', 307, 577], ['IRON_ISLAND', 102, 488]] as const) {
    await arrive(zone, x, z, 'up', '21:30');
    for (const angled of [false, true]) {
      if (angled) await look('follow', true);
      const top = await band(0, 0.08);
      await page.screenshot({ path: `${SHOTS}/${project}-${zone.toLowerCase().replace('_', '-')}-night-${angled ? 'angled' : 'ds'}.png` });
      expect.soft(Math.min(...top), `${zone}, ${angled ? 'angled' : 'DS'} camera: ${top.map(Math.round).join()}`).toBeLessThan(110);
    }
  }
  await page.setViewportSize(size);
  expect(errors).toEqual([]);
});

test('lamps and lit windows glow at night in SUBTLE and CINEMATIC', async () => {
  test.setTimeout(120_000);
  for (const [zone, x, z, facing] of [
    ['JUBILIFE_CITY', 175, 745, 'up'],
    ['SANDGEM_TOWN', 177, 847, 'up'],
  ] as const) {
    const name = zone.toLowerCase().replace(/_/g, '-');
    await arrive(zone, x, z, facing, '22:00');
    await page.screenshot({ path: `${SHOTS}/${project}-${name}-night-ds.png` });
    for (const style of ['subtle', 'cinematic'] as const) {
      await look(style);
      expect((await stats()).enhancedFrame!.lamps, `${zone} has glows`).toBeGreaterThan(0);
      await page.screenshot({ path: `${SHOTS}/${project}-${name}-night-${style}.png` });
    }
  }
  expect(errors).toEqual([]);
});

test('the lamplight on the ground is back after the browser gave the graphics back', async () => {
  test.setTimeout(120_000);
  await arrive('SANDGEM_TOWN', 177, 847, 'up', '22:00');
  const mean = async (switches: string) => {
    await look(switches);
    const g = await lumaGrid();
    return g.reduce((s, v) => s + v, 0) / g.length;
  };
  const dark = await mean('ao');
  const lit = await mean('ao,pools');
  expect(lit - dark, 'the pools light the ground').toBeGreaterThan(0.5);
  await page.evaluate(async () => {
    const canvas = document.getElementById('main-canvas') as HTMLCanvasElement;
    const graphics = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    const back = new Promise((r) => canvas.addEventListener('webglcontextrestored', r, { once: true }));
    graphics.loseContext();
    await new Promise((r) => setTimeout(r, 200));
    graphics.restoreContext();
    await back;
  });
  await frames(8);
  const after = await lumaGrid();
  expect(Math.abs(after.reduce((s, v) => s + v, 0) / after.length - lit), 'as light as before').toBeLessThan((lit - dark) / 4);
  expect(errors).toEqual([]);
});

/** The main canvas's luma (0..255) on a 96×96 grid, read in the frame it is drawn. */
const lumaGrid = () =>
  page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    const src = document.getElementById('main-canvas') as HTMLCanvasElement;
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const g = c.getContext('2d')!;
    g.drawImage(src, 0, 0, 96, 96);
    const px = g.getImageData(0, 0, 96, 96).data;
    return Array.from({ length: 96 * 96 }, (_, i) => 0.299 * px[i * 4]! + 0.587 * px[i * 4 + 1]! + 0.114 * px[i * 4 + 2]!);
  });

/**
 * The glows stay on their lamps and windows, with the DS and the angled camera, at dusk (sun and glows both on) and at
 * night; particles off, so two frames of a look match. What turning the glows on adds covers a small part of the frame
 * (a roof that shares a light's texture stays dark: it lit whole roofs, a fifth to a third of this frame), and the
 * golden-hour sun adds as much with the glows on as off (its shafts scattered the frame's bright pixels toward the
 * sun, doubling what the glows added at dusk, 2.5 to 3 luma per texel over the frame, in streaks across the roofs).
 */
test('the night glows stay on their lamps and windows, with no streaks', async () => {
  test.setTimeout(300_000);
  const report: Record<string, unknown> = {};
  for (const time of ['18:45', '19:30', '22:00']) {
    await arrive('SANDGEM_TOWN', 177, 843, 'up', time);
    for (const camera of ['', 'follow']) {
      const shot = async (switches: string) => {
        await look(['dof,bloom,grade,ao', switches, camera].filter(Boolean).join(','), camera !== '');
        return lumaGrid();
      };
      const [off, on, sunOff, sunOn] = [await shot(''), await shot('lamps'), await shot('sun'), await shot('sun,lamps')];
      const tag = `${time} ${camera || 'ds'}`;
      await page.screenshot({ path: `${SHOTS}/${project}-sandgem-glows-${tag.replace(/[: ]/g, '-')}.png` });
      const added = (a: number[], b: number[]) => a.map((v, i) => Math.abs(v - b[i]!));
      const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
      const glow = added(on, off);
      const lit = glow.filter((v) => v > 20).length / glow.length;
      // What the sun adds to the glows, in luma per texel over the frame.
      const streak = (sum(added(sunOn, sunOff)) - sum(glow)) / glow.length;
      report[tag] = { lit: Math.round(lit * 1000) / 1000, streak: Math.round(streak * 100) / 100 };
      expect(lit, `${tag}: the glows light a small part of the frame`).toBeLessThan(0.2);
      expect(streak, `${tag}: the sun does not streak the glows`).toBeLessThan(1);
    }
  }
  console.log(`glows (${project}): ${JSON.stringify(report)}`);
  expect(errors).toEqual([]);
});

/**
 * The street lamps the map draws as land, which only their material and texture together name (light-sources.ts), glow
 * at night and only then: Jubilife's plaza lamps (this frame's left half, which has no other light source) and the lamp
 * heads over Route 206's cycling road, whose centre dashes share their texture and stay dark.
 */
test('the street lamps drawn as land glow at night', async () => {
  test.setTimeout(240_000);
  const glow = async (zone: string, x: number, z: number, time: string) => {
    await arrive(zone, x, z, 'up', time);
    await look('dof,bloom,grade,ao');
    const off = await lumaGrid();
    await look('dof,bloom,grade,ao,lamps');
    const on = await lumaGrid();
    await page.screenshot({ path: `${SHOTS}/${project}-${zone.toLowerCase().replace(/_/g, '-')}-land-lamps-${time.replace(':', '-')}.png` });
    return on.map((v, i) => v - off[i]!);
  };
  /** The share of the texels whose column is in `[from, to)` that the glows lit (the frame's own motion, water and the fountain, stays under this step). */
  const lit = (added: number[], from: number, to: number) => added.filter((v, i) => i % 96 >= from && i % 96 < to && v > 60).length / ((to - from) * 96);
  const plaza = lit(await glow('JUBILIFE_CITY', 175, 758, '22:00'), 0, 48);
  const cycling = await glow('ROUTE_206', 303, 620, '22:00');
  const lamps = lit(cycling, 0, 96);
  const dashes = lit(cycling, 44, 52);
  const noon = lit(await glow('JUBILIFE_CITY', 175, 758, '12:00'), 0, 96);
  console.log(`land lamps (${project}): ${JSON.stringify({ plaza, lamps, dashes, noon })}`);
  expect(plaza, "Jubilife's plaza lamps glow").toBeGreaterThan(0.002);
  expect(lamps, "Route 206's lamp heads glow").toBeGreaterThan(0.003);
  expect(lamps, 'only the lamp heads glow').toBeLessThan(0.05);
  expect(dashes, 'the road dashes stay dark').toBe(0);
  expect(noon, 'no glow by day').toBeLessThan(0.001);
  expect(errors).toEqual([]);
});

/**
 * At night only light sources bloom and glow, in Jubilife City: its fountain (pale texels the night light leaves
 * bright) bloomed under a threshold below white, and the roof trims of the Poké Mart and the Pokémon Center south of
 * it (parts named as lights, light-sources.ts) glowed around their whole roofs. Bloom with the glows off adds next to
 * nothing (the fountain's water moves); the glows add the plaza lamps' (about 1 % of the frame; the roofs added 10 to 12 %).
 */
test('the night bloom and glows stay off the fountain and the Poké Mart', async () => {
  test.setTimeout(240_000);
  const added = async (zone: string, x: number, z: number, base: string, more: string) => {
    await arrive(zone, x, z, 'up', '22:00');
    await look(base);
    const off = await lumaGrid();
    await look(`${base},${more}`);
    const on = await lumaGrid();
    await page.screenshot({ path: `${SHOTS}/${project}-${zone.toLowerCase().replace(/_/g, '-')}-${x}-${z}-night-${more}.png` });
    return on.filter((v, i) => v - off[i]! > 20).length / on.length;
  };
  const fountain = await added('JUBILIFE_CITY', 167, 767, 'grade', 'bloom');
  const mart = await added('JUBILIFE_CITY', 180, 767, 'bloom,grade', 'lamps');
  console.log(`night bloom (${project}): ${JSON.stringify({ fountain, mart })}`);
  expect(fountain, 'the bloom spares the fountain').toBeLessThan(0.01);
  expect(mart, "the Poké Mart's and the Pokémon Center's roofs do not glow").toBeLessThan(0.04);
  expect(errors).toEqual([]);
});

/** The part of a character's sprite that shows, of those alone on the field: `at` its tile, or the player. */
const spriteShown = (at: readonly [x: number, z: number] | null) =>
  page.evaluate(async (at) => {
    const world = window.openSinnohApp!.game.world;
    const view = world.view.bind(world);
    const one = (v: ReturnType<typeof view>) => (at ? v.actors.filter((a) => Math.floor(a.cur[0] / 16) === at[0] && Math.floor(a.cur[2] / 16) === at[1]) : v.actors.slice(0, 1));
    world.view = () => {
      const v = view();
      return { ...v, actors: one(v), previews: [], departed: undefined };
    };
    // Edge marking off, so a sprite pixel matches the sprite drawn alone.
    const debug = (globalThis as unknown as { openSinnohRenderDebug: { edges: boolean; spritesOnly: boolean } }).openSinnohRenderDebug;
    debug.edges = false;
    const capture = async () => {
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      const src = document.getElementById('main-canvas') as HTMLCanvasElement;
      const c = document.createElement('canvas');
      c.width = src.width;
      c.height = src.height;
      const g = c.getContext('2d')!;
      g.drawImage(src, 0, 0);
      return g.getImageData(0, 0, c.width, c.height).data;
    };
    try {
      const scene = await capture();
      debug.spritesOnly = true;
      const sprite = await capture();
      // The sprite's pixels: what differs from the empty frame's colour (its first pixel).
      let full = 0;
      let visible = 0;
      for (let i = 0; i < sprite.length; i += 4) {
        if (Math.abs(sprite[i]! - sprite[0]!) + Math.abs(sprite[i + 1]! - sprite[1]!) + Math.abs(sprite[i + 2]! - sprite[2]!) < 30) continue;
        full++;
        if (scene[i] === sprite[i] && scene[i + 1] === sprite[i + 1] && scene[i + 2] === sprite[i + 2]) visible++;
      }
      return full ? visible / full : 0;
    } finally {
      world.view = view;
      debug.edges = true;
      debug.spritesOnly = false;
    }
  }, at);

/**
 * The angled camera cuts away what stands between it and the player (cutaway.ts): on Route 201 south of Sandgem's
 * tree row (the player at the row's north edge, the canopies south of it), the player's sprite shows whole under the
 * angled camera; the DS camera still draws the canopies over its lower half, as the DS does. At Lake Verity a decal on the
 * ground at the feet once lifted the sprite over the nearest canopy, which then stayed over its body.
 */
test('the angled camera cuts the trees away from the player', async () => {
  test.setTimeout(120_000);
  for (const [zone, x, z] of [['ROUTE_201', 160, 847], ['LAKE_VERITY', 55, 43]] as const) {
    await arrive(zone, x, z, 'down', '12:00');
    const ds = await spriteShown(null);
    await page.screenshot({ path: `${SHOTS}/${project}-${zone.toLowerCase().replace('_', '-')}-trees-ds.png` });
    await look('follow', true);
    const angled = await spriteShown(null);
    await page.screenshot({ path: `${SHOTS}/${project}-${zone.toLowerCase().replace('_', '-')}-trees-angled.png` });
    console.log(`cutaway (${project}) ${zone}: ${JSON.stringify({ ds, angled })}`);
    if (zone === 'ROUTE_201') expect(ds, 'the DS camera draws the canopies over the player').toBeLessThan(0.9);
    expect(angled, `${zone}: the angled camera shows the player whole`).toBeGreaterThan(0.98);
  }
  expect(errors).toEqual([]);
});

/** The same for an item that the DS shows and a tree hides from the angled camera (sight.ts), as soon as the player is near. */
test('an item that the DS shows is not behind a tree for the angled camera', async () => {
  test.setTimeout(120_000);
  await arrive('ROUTE_204_SOUTH', 163, 733, 'up', '12:00');
  const ds = await spriteShown([162, 732]);
  await look('follow', true);
  const angled = await spriteShown([162, 732]);
  await page.screenshot({ path: `${SHOTS}/${project}-route-204-item-angled.png` });
  console.log(`cutaway (${project}) item: ${JSON.stringify({ ds, angled })}`);
  expect(ds, 'the DS camera shows the item').toBeGreaterThan(0.95);
  expect(angled, 'the angled camera shows it too').toBeGreaterThan(0.95);
  expect(errors).toEqual([]);
});

/**
 * The cutaway leaves the ground at the player's feet, which has nothing under it but the black rear plane: at the top of
 * a stair down to the north (Route 209), where the landing is higher than the feet, and in the Great Marsh's deep mud,
 * where the sprite sinks below the ground.
 */
test('the cutaway opens no hole in the ground at the feet', async () => {
  test.setTimeout(120_000);
  for (const [zone, x, z] of [
    ['ROUTE_209', 563, 696],
    ['GREAT_MARSH_3', 44, 36],
  ] as const) {
    await arrive(zone, x, z, 'down', '12:00');
    await look('follow', true);
    await page.screenshot({ path: `${SHOTS}/${project}-${zone.toLowerCase().replace(/_/g, '-')}-feet-angled.png` });
    // The ground under the sprite and a little to its sides, as far down as the hole reaches.
    const black = await page.evaluate(async () => {
      await new Promise(requestAnimationFrame);
      const src = document.getElementById('main-canvas') as HTMLCanvasElement;
      const c = document.createElement('canvas');
      [c.width, c.height] = [src.width, src.height];
      const g = c.getContext('2d')!;
      g.drawImage(src, 0, 0);
      const px = g.getImageData(src.width * 0.46, src.height * 0.54, src.width * 0.08, src.height * 0.08).data;
      let n = 0;
      for (let i = 0; i < px.length; i += 4) if (px[i]! + px[i + 1]! + px[i + 2]! < 12) n++;
      return n / (px.length / 4);
    });
    console.log(`cutaway (${project}) ${zone}: ${JSON.stringify({ black })}`);
    expect.soft(black, `${zone}: no void at the feet`).toBeLessThan(0.01);
  }
  expect(errors).toEqual([]);
});

/**
 * Bright ground stays readable by day: on Route 213's beach (near-white sand) in SUBTLE and CINEMATIC with both
 * cameras, at noon and in the golden hour, little more of the frame clips to white than in the DS look (whose sand
 * is near white already) and the player (the frame's middle) keeps its dark outline. The bloom took the sand for a light and the sun's shafts scattered it, washing the beach
 * and everyone on it out to white.
 */
test('bright sand stays readable by day', async () => {
  test.setTimeout(300_000);
  const report: Record<string, unknown> = {};
  for (const time of ['12:00', '17:00']) {
    await arrive('ROUTE_213', 703, 829, 'down', time);
    let dsWhite = 0;
    for (const [config, angled] of [[null, false], ['subtle', false], ['subtle,follow', true], ['cinematic', false], ['cinematic,follow', true]] as const) {
      await look(config, angled);
      const grid = await lumaGrid();
      const tag = `${time} ${config ?? 'ds'}`;
      await page.screenshot({ path: `${SHOTS}/${project}-route-213-sand-${tag.replace(/[:, ]/g, '-')}.png` });
      const white = grid.filter((v) => v > 250).length / grid.length;
      // The player stands at the frame's middle: the darkest texel of a box around it is the sprite's outline.
      const player: number[] = [];
      for (let y = 38; y < 52; y++) for (let x = 44; x < 52; x++) player.push(grid[y * 96 + x]!);
      const outline = Math.min(...player);
      report[tag] = { white: Math.round(white * 1000) / 1000, outline: Math.round(outline) };
      if (!config) dsWhite = white;
      expect(white, `${tag}: little more of the frame clips to white than in the DS look`).toBeLessThan(dsWhite + 0.15);
      expect(outline, `${tag}: the player keeps a dark outline`).toBeLessThan(110);
    }
  }
  console.log(`sand (${project}): ${JSON.stringify(report)}`);
  expect(errors).toEqual([]);
});

/**
 * The field's frame time by look, measured with the frame synced (`syncTiming`: render milliseconds include the GPU's
 * work; GPU milliseconds where the browser has a timer query). `@full` forces the full-quality chain on this device
 * (the phone's own pick is the cheaper one), to compare the two.
 */
test('CINEMATIC frame time', async () => {
  test.setTimeout(300_000);
  await arrive('JUBILIFE_CITY', 175, 745, 'up', '22:00');
  type Debug = { openSinnohRenderDebug: { syncTiming: boolean } };
  const measure = async (look_: string) => {
    const [config, full] = look_.split('@');
    await look(config === 'ds' ? null : config!);
    if (full) await page.evaluate(() => (window as unknown as { openSinnohEnhanced: (c: object) => void }).openSinnohEnhanced({ ...(globalThis as unknown as { openSinnohRenderStats: Stats }).openSinnohRenderStats.enhanced!, lowPower: false }));
    await page.evaluate(() => ((globalThis as unknown as Debug).openSinnohRenderDebug.syncTiming = true));
    await frames(10);
    const before = await stats();
    const [from, fromGpu] = [before.renderMs.length, before.gpuMs.length];
    await frames(120);
    const s = await stats();
    await page.evaluate(() => ((globalThis as unknown as Debug).openSinnohRenderDebug.syncTiming = false));
    const q = (list: number[], at: number) => (list.length ? Math.round(list.sort((a, b) => a - b)[Math.floor(list.length * at)]! * 10) / 10 : null);
    const ms = s.renderMs.slice(from);
    return { median: q(ms, 0.5), p90: q([...ms], 0.9), gpu: q(s.gpuMs.slice(fromGpu), 0.5), quality: s.enhancedFrame?.quality ?? null };
  };
  const out: Record<string, unknown> = {};
  for (const look_ of ['ds', 'subtle', 'cinematic', 'cinematic@full']) out[look_] = await measure(look_);
  const buffer = await page.evaluate(() => {
    const c = document.getElementById('main-canvas') as HTMLCanvasElement;
    return `${c.width}x${c.height}`;
  });
  console.log(`frame time (${project}, ${buffer}, ms): ${JSON.stringify(out)}`);
  test.info().annotations.push({ type: 'frame time', description: `${project} ${buffer} ${JSON.stringify(out)}` });
  expect(errors).toEqual([]);
});

/** The main canvas's own pixels, read in the frame it is drawn. */
const pixels = () =>
  page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const src = document.getElementById('main-canvas') as HTMLCanvasElement;
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    const g = c.getContext('2d')!;
    g.drawImage(src, 0, 0);
    const hash = await crypto.subtle.digest('SHA-256', g.getImageData(0, 0, c.width, c.height).data);
    return [...new Uint8Array(hash)].map((v) => v.toString(16).padStart(2, '0')).join('');
  });

/** Whatever the enhanced look drew over it (light, bed, shadows, mirrored people, leaves), the DS look is as it was. */
test('the DS look is the same to the pixel after the enhanced looks', async () => {
  test.setTimeout(240_000);
  for (const [zone, x, z, time] of [['JUBILIFE_CITY', 175, 745, '22:00'], ['SOLACEON_TOWN', 548, 656, '12:00'], ['ETERNA_FOREST', 28, 80, '12:00'], ['ROUTE_212_SOUTH', 482, 846, '16:30']] as const) {
    await arrive(zone, x, z, 'up', time);
    const before = await pixels();
    expect(await pixels(), `${zone} stands still`).toBe(before);
    for (const config of ['cinematic,follow', 'subtle']) {
      await enhanced(config);
      await expect.poll(async () => (await stats()).enhancedFrame !== null, { timeout: 20_000 }).toBe(true);
      await waitForScene(page);
      await frames(8);
      expect(await pixels(), `${zone}, ${config}`).not.toBe(before);
    }
    await enhanced(null);
    await expect.poll(async () => (await stats()).enhanced).toBeNull();
    await waitForScene(page);
    await frames(8);
    expect(await pixels(), zone).toBe(before);
  }
  expect(errors).toEqual([]);
});

/** The fewest WebGL draws one of the next frames takes, `step` run before each. */
const fewestDraws = (step: number) =>
  page.evaluate(async (step) => {
    const p = WebGL2RenderingContext.prototype;
    const { drawElements, drawArrays } = p;
    let n = 0;
    p.drawElements = function (...a) { n++; drawElements.apply(this, a); };
    p.drawArrays = function (...a) { n++; drawArrays.apply(this, a); };
    try {
      const s = (globalThis as unknown as { openSinnohRenderStats: Stats }).openSinnohRenderStats;
      let fewest = Infinity;
      for (let i = 0; i < 12; i++) {
        if (step) window.openSinnohGame!.advance(step);
        const from = s.frames;
        n = 0;
        while (s.frames === from) await new Promise(requestAnimationFrame);
        if (i > 1) fewest = Math.min(fewest, n);
      }
      return fewest;
    } finally {
      Object.assign(p, { drawElements, drawArrays });
    }
  }, step);

test('a field that stands still is kept between frames, and drawn again when it moves, turns or comes back', async () => {
  test.setTimeout(180_000);
  await arrive('SANDGEM_TOWN', 177, 847, 'down', '12:00');
  await look('cinematic,follow', true);
  // The follow camera comes to rest.
  await frames(150);
  const still = await fewestDraws(0);
  await page.evaluate(() => window.openSinnohGame!.press('left'));
  const walking = await fewestDraws(1);
  await page.evaluate(() => window.openSinnohGame!.release('left'));
  expect(walking, `${still} draws while still`).toBeGreaterThan(still + 20);

  // The DS look has nothing of its own by wall time, so its kept picture can be held against a fresh one.
  await look(null);
  await page.evaluate(() => window.openSinnohGame!.advance(30));
  await frames(8);
  const kept = await pixels();
  await page.evaluate(() => {
    const p = window.openSinnohGame!;
    p.press('down');
    p.advance(2);
    p.release('down');
    p.advance(30);
  });
  await frames(4);
  expect(await pixels(), 'the player turned or walked on').not.toBe(kept);
  const size = page.viewportSize()!;
  const now = await pixels();
  await page.setViewportSize({ width: size.width - 40, height: size.height });
  await frames(4);
  await page.setViewportSize(size);
  await frames(4);
  expect(await pixels(), 'drawn afresh after a resize').toBe(now);
  expect(errors).toEqual([]);
});

/** What a switch adds to the look and takes from it, in luma: the share of the frame it lights, shades and shades deeply. */
const change = async (base: string, more: string) => {
  await look(base);
  const off = await lumaGrid();
  await look(`${base},${more}`);
  const on = await lumaGrid();
  const share = (hit: (d: number) => boolean) => Math.round((on.filter((v, i) => hit(v - off[i]!)).length / on.length) * 1000) / 1000;
  return { lit: share((d) => d > 6), shaded: share((d) => d < -6), deep: share((d) => d < -35) };
};

test('light and shade fall where and when they belong', async () => {
  test.setTimeout(300_000);
  const at = async (zone: string, x: number, z: number, time: string, more: string) => {
    await arrive(zone, x, z, 'up', time);
    const got = await change('grade', more);
    console.log(`light (${project}) ${more} ${zone} ${time}: ${JSON.stringify(got)}`);
    return got;
  };
  // Lamps light the plaza around them, not the whole city, and nothing by day.
  const plaza = await at('JUBILIFE_CITY', 175, 745, '22:00', 'pools');
  expect(plaza.lit).toBeGreaterThan(0.08);
  expect(plaza.lit).toBeLessThan(0.7);
  expect((await at('JUBILIFE_CITY', 175, 745, '12:00', 'pools')).lit, 'only people move').toBeLessThan(0.02);
  // The woods' light replaces the DS's leaf shade; a town has none.
  expect((await at('ETERNA_FOREST', 28, 80, '12:00', 'woods')).lit).toBeGreaterThan(0.05);
  expect((await at('SANDGEM_TOWN', 177, 843, '12:00', 'woods')).lit).toBeLessThan(0.02);
  // The volcano's lava lights the rock around it, by day too.
  expect((await at('STARK_MOUNTAIN_OUTSIDE', 750, 232, '12:00', 'pools')).lit).toBeGreaterThan(0.1);
  expect((await at('STARK_MOUNTAIN_OUTSIDE', 750, 232, '22:00', 'pools')).lit).toBeGreaterThan(0.1);
  // Rain darkens the ground at once, and leaves a few small puddles on it, far darker than the damp.
  const puddles = await at('ROUTE_215', 646, 580, '12:00', 'glints');
  expect(puddles.shaded).toBeGreaterThan(0.1);
  expect(puddles.deep).toBeGreaterThan(0.005);
  expect(puddles.deep).toBeLessThan(0.1);
  // Clouds: over a fair day, not at night or in a gym.
  expect((await at('ROUTE_213', 703, 829, '12:00', 'clouds')).shaded).toBeGreaterThan(0.02);
  expect((await at('SANDGEM_TOWN', 177, 843, '22:00', 'clouds')).shaded).toBeLessThan(0.02);
  expect((await at('ETERNA_CITY_GYM', 11, 24, '12:00', 'clouds')).shaded, 'only people and water move').toBeLessThan(0.05);
  expect(errors).toEqual([]);
});

/**
 * The player's light in a cave ends softly behind a pillar, and is still held back (Snowpoint Temple): between two
 * neighbouring pixels of one surface it hardly changes (what is left is where a rock's faces turn, 0.07 % of the pixels;
 * shadows with hard, stepped edges came to 0.35 %); behind the pillars the ground keeps little of it.
 */
test("the shadows of the player's light in a cave are soft", async () => {
  test.setTimeout(120_000);
  await arrive('SNOWPOINT_TEMPLE_1F', 10, 8, 'down', '12:00');
  const luma = async (config: string | null) => {
    await look(config);
    await page.waitForTimeout(1000); // the dark comes slowly
    await page.screenshot({ path: `${SHOTS}/${project}-snowpoint-temple-${config ?? 'ds'}.png` });
    return page.evaluateHandle(async () => {
      await new Promise(requestAnimationFrame);
      const src = document.getElementById('main-canvas') as HTMLCanvasElement;
      const c = document.createElement('canvas');
      [c.width, c.height] = [src.width, src.height];
      const g = c.getContext('2d')!;
      g.drawImage(src, 0, 0);
      const px = g.getImageData(0, 0, c.width, c.height).data;
      return { width: c.width, luma: Float32Array.from({ length: px.length / 4 }, (_, i) => 0.299 * px[i * 4]! + 0.587 * px[i * 4 + 1]! + 0.114 * px[i * 4 + 2]!) };
    });
  };
  const [ds, lit] = [await luma(null), await luma('caves')];
  const got = await page.evaluate(
    ([ds, lit]) => {
      const share = lit.luma.map((v, i) => v / ds.luma[i]!);
      const [ground, hard] = [{ all: 0, dark: 0, bright: 0 }, { n: 0 }];
      for (let i = 0; i + ds.width < share.length; i++) {
        if (ds.luma[i]! < 60) continue;
        ground.all++;
        if (share[i]! < 0.5) ground.dark++;
        if (share[i]! > 0.8) ground.bright++;
        // The same surface: the DS draws the two alike.
        for (const j of [i + 1, i + ds.width]) if (Math.abs(ds.luma[j]! - ds.luma[i]!) < 3 && Math.abs(share[j]! - share[i]!) > 0.25) hard.n++;
      }
      return { dark: ground.dark / ground.all, bright: ground.bright / ground.all, hard: hard.n / ground.all };
    },
    [ds, lit] as const,
  );
  console.log(`cave shadows (${project}): ${JSON.stringify(got)}`);
  expect(got.hard, 'no hard edges').toBeLessThan(0.0015);
  expect(got.dark, 'the pillars and walls hold the light back').toBeGreaterThan(0.15);
  expect(got.bright, 'the pool of light').toBeGreaterThan(0.15);
  expect(errors).toEqual([]);
});
