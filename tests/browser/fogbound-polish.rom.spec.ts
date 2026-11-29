/**
 * The Fogbound Valley expansion's polish on the real ROM (OPENSINNOH_NDS_ROM; skipped without it), in the app: its two
 * trainers spot the player ("!" and the walk up) with their own approach scripts (`Trainer.approach`); the Dragonite
 * flies high over the glade's pond and comes down out of the mist onto Mistmere's jetty (`MovementStep.altitude`), its
 * shadow on the ground; the forest areas take the weather's fog as the default camera has it (`Zone.fogCamera`); the
 * Echo Hollow's view keeps to its room (`Zone.cameraBounds`). With OPENSINNOH_HGSS_ROM the HGSS asset pack is imported, so the Dragonite
 * is drawn (its stand-in draws nothing). Screenshots go to OPENSINNOH_POLISH_SHOTS, else test-artifacts/fogbound-polish
 * (gitignored: ROM content, never commit).
 */
import { expect, test, type Page } from '@playwright/test';
import type { GameState } from '@opensinnoh/contracts';
import { waitForScene } from '../../packages/cli/src/browser.ts';
import { seedHgssAddon, seedHgssStandIn, seedRomImport } from './seed.ts';

const ROM = process.env.OPENSINNOH_NDS_ROM;
const SHOTS = process.env.OPENSINNOH_POLISH_SHOTS ?? 'test-artifacts/fogbound-polish';
const MOD = 'fogbound-valley';
const QUEST = `${MOD}:VAR_FOGBOUND_QUEST`;
/** The Mistward Path's first-steps lines, already seen. */
const ARRIVED = { [`${MOD}:VAR_FOGBOUND_ARRIVED`]: 1 };

test.describe.configure({ mode: 'serial' });
test.skip(!ROM, 'OPENSINNOH_NDS_ROM is not set');

let page: Page;
let project = '';
const errors: string[] = [];

/** Waits until the field has drawn `n` more frames. */
const frames = (n = 3) =>
  page.evaluate(async (n) => {
    const s = (globalThis as unknown as { openSinnohRenderStats: { frames: number } }).openSinnohRenderStats;
    const from = s.frames;
    while (s.frames - from < n) await new Promise(requestAnimationFrame);
  }, n);

/** Runs `ticks` game ticks, then lets the field draw them. */
async function advance(ticks: number): Promise<void> {
  await page.evaluate((n) => window.openSinnohGame!.advance(n), ticks);
  await frames();
}

const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${project}-${name}.png` });

/** An object of the field as the world draws it: its tile, its ground and how far above it the sprite flies. */
const actor = (localId: number) =>
  page.evaluate((id) => {
    const a = window.openSinnohApp!.game.world.view().actors.find((a) => a.localId === id);
    return a ? { x: Math.floor(a.cur[0] / 16), z: Math.floor(a.cur[2] / 16), y: a.cur[1], altitude: a.altitude?.cur ?? 0, emote: a.emote } : null;
  }, localId);

/** Ticks on, one at a time, until `done` holds for the object `localId` (at most `max` ticks). */
async function until(localId: number, done: (a: Awaited<ReturnType<typeof actor>>) => boolean, max = 600): Promise<void> {
  for (let i = 0; i < max; i++) {
    if (done(await actor(localId))) return frames();
    await page.evaluate(() => window.openSinnohGame!.advance(1));
  }
  throw new Error(`object ${localId} never got there`);
}

test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(240_000);
  project = info.project.name;
  const use = info.project.use;
  const context = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, deviceScaleFactor: use.deviceScaleFactor, isMobile: use.isMobile, hasTouch: use.hasTouch });
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await seedRomImport(page);
  // The HGSS asset pack draws the Dragonite; its stand-in loads the expansion without it.
  if (process.env.OPENSINNOH_HGSS_ROM) await seedHgssAddon(page);
  else await seedHgssStandIn(page);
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

/** Arrives in one of the expansion's zones at (x, z), at noon, with `vars`/`flags` set over a fresh game. */
async function arrive(zone: string, x: number, z: number, facing: 'up' | 'down' | 'left' | 'right', edit: { vars?: Record<string, number>; flags?: Record<string, boolean> } = {}): Promise<void> {
  const state: GameState = await page.evaluate(async () => {
    await window.openSinnohGame!.reset(1);
    return window.openSinnohGame!.snapshot().state;
  });
  state.player = { zone: `${MOD}:${zone}` as never, x, z, y: 0, facing };
  state.objects = [];
  state.follower = null;
  Object.assign(state.vars, ARRIVED, edit.vars);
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
  await frames();
}

/** Shows each message up to the one that has `words`, closing the ones before. */
const message = (words: string) =>
  page.evaluate((words) => {
    const g = window.openSinnohGame!;
    for (let i = 0; i < 12; i++) {
      if (g.until({ kind: 'message' }, 900) === null) return 'no message';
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

test("the expansion's trainers spot the player: the \"!\", the walk up, their line", async () => {
  test.setTimeout(120_000);
  // The Ace Trainer looks west along the grass from (58, 53): five tiles.
  await arrive('MISTWARD_PATH', 54, 51, 'down');
  await step('down', 54, 52);
  expect(await page.evaluate(() => window.openSinnohGame!.snapshot().scriptRunning), 'out of her sight').toBe(false);
  await step('down', 54, 53);
  await until(3, (a) => !!a?.emote);
  await shot('ace-spots');
  expect(await message('Battle me')).toBeNull();
  expect(await actor(3)).toMatchObject({ x: 55, z: 53 });
  await shot('ace-intro');
  // The Dragon Tamer looks north up the east corridor from (19, 15).
  await arrive('ECHO_HOLLOW', 19, 9, 'down');
  await step('down', 19, 10);
  await until(2, (a) => !!a?.emote);
  await shot('tamer-spots');
  expect(await message('dragon of the tale')).toBeNull();
  expect(await actor(2)).toMatchObject({ x: 19, z: 11 });
  await shot('tamer-intro');
  // Beaten, he looks no more.
  await arrive('ECHO_HOLLOW', 19, 9, 'down', { flags: { [`${MOD}:FLAG_BEAT_TAMER`]: true } });
  await step('down', 19, 10);
  await advance(40);
  expect(await page.evaluate(() => window.openSinnohGame!.snapshot().scriptRunning)).toBe(false);
  expect(await actor(2)).toMatchObject({ x: 19, z: 15 });
  expect(errors).toEqual([]);
});

test('the Dragonite flies high over the glade and comes down onto the jetty, its shadow on the ground', async () => {
  test.setTimeout(120_000);
  const verses = Object.fromEntries(['DUSK', 'NOON', 'DAWN'].map((v) => [`${MOD}:FLAG_VERSE_${v}`, true]));
  await arrive('FOGBOUND_VALLEY', 20, 13, 'right', { vars: { [QUEST]: 4 }, flags: { ...verses, [`${MOD}:FLAG_HIDE_GRUNT`]: true } });
  await pressA();
  expect(await message('Over the pond')).toBeNull();
  await page.evaluate(() => window.openSinnohGame!.advanceText(600, true));
  // Coming in from the west high up, then over the pond (east of the reading spot) lower down.
  await until(7, (a) => !!a && a.x >= 11);
  expect((await actor(7))!.altitude).toBeGreaterThan(64);
  await shot('flyby-west');
  await until(7, (a) => !!a && a.x >= 16);
  const pond = (await actor(7))!;
  expect(pond.altitude).toBeGreaterThanOrEqual(56);
  expect(pond.y, 'its tile and shadow on the ground').toBeLessThan(16);
  await shot('flyby-pond');
  await until(7, (a) => !!a && a.z <= 10);
  await shot('flyby-away');
  expect(await message('swept over')).toBeNull();

  await arrive('MISTMERE', 29, 36, 'up', { vars: { [QUEST]: 5 } });
  await step('up', 29, 35);
  expect(await message('churn')).toBeNull();
  await page.evaluate(() => window.openSinnohGame!.advanceText(600, true));
  // Out of the flash, high above the jetty's end, and down onto it.
  await until(1, (a) => !!a && a.altitude > 100);
  await page.evaluate(() => {
    const g = window.openSinnohGame!;
    for (let i = 0; i < 60 && g.snapshot().fade; i++) g.advance(1);
  });
  await frames();
  expect(await actor(1)).toMatchObject({ x: 29, z: 33 });
  expect((await actor(1))!.altitude).toBeGreaterThan(90);
  await shot('descent-high');
  await until(1, (a) => !!a && a.altitude < 48);
  await shot('descent-low');
  expect(await message('descended')).toBeNull();
  expect(await actor(1)).toMatchObject({ x: 29, z: 33, altitude: 0 });
  await shot('descent-landed');
  expect(errors).toEqual([]);
});

/** The mean brightness (0–255) of the field canvas's top half, read on the next frame. */
const topBrightness = () =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) =>
        requestAnimationFrame(() => {
          const source = document.querySelector<HTMLCanvasElement>('#main-canvas')!;
          const copy = new OffscreenCanvas(source.width, Math.floor(source.height / 2));
          const ctx = copy.getContext('2d')!;
          ctx.drawImage(source, 0, 0);
          const px = ctx.getImageData(0, 0, copy.width, copy.height).data;
          let sum = 0;
          for (let i = 0; i < px.length; i += 4) sum += (px[i]! + px[i + 1]! + px[i + 2]!) / 3;
          resolve(sum / (px.length / 4));
        }),
      ),
  );

/** Sets (or with `undefined` clears) a field of a zone record in the running game, for an A/B look. */
const setZone = (zone: string, field: 'fogCamera' | 'cameraBounds', value: unknown) =>
  page.evaluate(
    ([zone, field, value]) => {
      const z = window.openSinnohApp!.game.registries.zones.get(zone as never) as unknown as Record<string, unknown>;
      if (value === null) delete z[field as string];
      else z[field as string] = value;
    },
    [`${MOD}:${zone}`, field, value ?? null] as const,
  );

test('the forest areas take the fog as the default camera has it', async () => {
  test.setTimeout(120_000);
  for (const [zone, x, z, name] of [['FOGWOOD', 33, 54, 'fog-woods'], ['FOGBOUND_VALLEY', 16, 13, 'fog-glade']] as const) {
    await arrive(zone, x, z, 'down');
    await shot(name);
    const fogged = await topBrightness();
    const camera = await page.evaluate((id) => window.openSinnohApp!.game.registries.zones.get(id as never)!.fogCamera, `${MOD}:${zone}`);
    expect(camera).toBe('platinum:CAMERA_TYPE_DEFAULT');
    // The same view by the zoomed-in camera's own depth: the fog barely there.
    await setZone(zone, 'fogCamera', undefined);
    await frames();
    await shot(`${name}-by-own-camera`);
    const clear = await topBrightness();
    await setZone(zone, 'fogCamera', camera);
    await frames();
    expect(fogged - clear, `${zone}: ${fogged} fogged against ${clear}`).toBeGreaterThan(25);
  }
  expect(errors).toEqual([]);
});

test("the Echo Hollow's view keeps to the room: no void beside its corridors", async () => {
  test.setTimeout(120_000);
  /**
   * The tiles under the view's bottom corners and its side and bottom middles (null: off the map, the void). Its far
   * side, at the top, may reach past a room smaller than the view (wider: it is centred on the room; deeper, on a phone:
   * its near edge keeps to the room); the fog, thickest there, and the room's north walls cover it.
   */
  const edges = () =>
    page.evaluate(() => {
      const app = window.openSinnohApp!;
      const c = document.querySelector<HTMLCanvasElement>('#main-canvas')!;
      const at = (fx: number, fy: number) => app.tileAt(fx * (c.clientWidth - 1), fy * (c.clientHeight - 1));
      return [at(0, 1), at(1, 1), at(0, 0.5), at(1, 0.5), at(0.5, 1)];
    });
  for (const [x, z, name] of [[2, 11, 'hollow-west'], [11, 20, 'hollow-south'], [20, 19, 'hollow-corner']] as const) {
    await arrive('ECHO_HOLLOW', x, z, 'down');
    await shot(name);
    for (const t of await edges()) {
      expect(t, `${name}: every edge of the view is on the room's tiles`).not.toBeNull();
      expect(t!.x).toBeLessThan(22);
      expect(t!.z).toBeLessThan(22);
    }
  }
  // Without the bounds the west corridor's view reaches past the map's edge.
  const bounds = await page.evaluate((id) => window.openSinnohApp!.game.registries.zones.get(id as never)!.cameraBounds, `${MOD}:ECHO_HOLLOW`);
  await arrive('ECHO_HOLLOW', 2, 11, 'down');
  await setZone('ECHO_HOLLOW', 'cameraBounds', undefined);
  await frames();
  await shot('hollow-west-unbounded');
  expect(await edges()).toContainEqual(null);
  await setZone('ECHO_HOLLOW', 'cameraBounds', bounds);
  await frames();
  expect(errors).toEqual([]);
});
