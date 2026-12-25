/**
 * What the field renderer keeps on the GPU (OPENSINNOH_NDS_ROM; skipped without it): the geometries, textures and
 * compiled programs three.js counts (`renderer.info`). A Field mounted and disposed over the heaviest scenes (the
 * Distortion World, Spear Pillar's scenes, a ship, enhanced visuals, snow, moving props) leaves the same few each time,
 * and one Field over laps of a route (zone borders, footprints, towns, buildings, a room of the Distortion World) holds
 * no more after a lap than after the lap before.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { FieldView, StorySceneView } from '@opensinnoh/contracts';
import { romContext, resetRomDevice } from './rom-context.ts';

test.describe.configure({ mode: 'serial' });
test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');
test.skip(({ isMobile }) => isMobile, 'what is freed does not depend on the viewport');

interface Memory {
  geometries: number;
  textures: number;
  programs: number;
}
interface Place {
  zone: string;
  x: number;
  z: number;
}
/** The page side: a Field of its own on its own canvas, over the app's game. */
interface Gpu {
  mount(): Promise<void>;
  /** Changes to the view the Field draws. */
  patch(change: Partial<FieldView> | null): void;
  /** Draws until the scene is in, then `ticks` more ticks, a frame each. */
  draw(ticks?: number): Promise<void>;
  memory(): Memory;
  /** Disposes the Field, and what is left once its caches' promises have run. */
  dispose(): Promise<Memory>;
}
declare global {
  interface Window {
    gpu: Gpu;
  }
}

let context: BrowserContext;
let page: Page;
const errors: string[] = [];

test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(240_000);
  context = await romContext(browser, info.project.use);
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await resetRomDevice(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
  await page.evaluate(async () => {
    const store = (await new Function('return import("/__test/store.js")')()) as typeof import('../../packages/app/src/store.ts');
    const { importedSource } = (await new Function('return import("/__test/pack-source.js")')()) as typeof import('../../packages/app/src/pack-source.ts');
    const { mountFieldRenderer } = (await new Function('return import("/__test/renderer.js")')()) as typeof import('../../packages/render/src/renderer.ts');
    const db = await store.connect(store.openDb);
    const source = await importedSource(db, (await db.use(store.listImports))[0]!.key);
    const canvas = document.createElement('canvas');
    type Internals = { renderer: { info: { memory: { geometries: number; textures: number }; programs: unknown[] } }; stats: { enhanced: unknown } };
    let field: Awaited<ReturnType<typeof mountFieldRenderer>>;
    let change: Partial<FieldView> | null = null;
    const memory = () => {
      const { memory, programs } = (field as unknown as Internals).renderer.info;
      return { geometries: memory.geometries, textures: memory.textures, programs: programs.length };
    };
    window.gpu = {
      async mount() {
        const { world, registries, state, log } = window.openSinnohApp!.game;
        const seen = Object.assign(Object.create(world) as typeof world, { view: () => ({ ...(world as unknown as { view(): FieldView }).view(), ...change }) });
        change = null;
        field = await mountFieldRenderer(canvas, { world: seen, registries, state, assets: source.assets, log });
        field.resize(1280, 720, 1);
      },
      patch: (c) => void (change = c),
      async draw(ticks = 0) {
        const deadline = performance.now() + 60_000;
        do {
          field.render(1);
          if (performance.now() > deadline) throw new Error('the scene did not finish loading');
          await new Promise(requestAnimationFrame);
        } while (field.loading());
        field.render(1);
        for (let i = 0; i < ticks; i++) {
          window.openSinnohGame!.advance(1);
          field.render(1);
          // The effects' and sprites' own loads.
          if (i % 4 === 0) await new Promise(requestAnimationFrame);
        }
      },
      memory,
      async dispose() {
        field.dispose();
        await new Promise((r) => setTimeout(r, 50));
        return memory();
      },
    };
  });
});

test.afterAll(async () => {
  await page?.close();
});

/** Loads a game with the player there (the app mounts its own Field again). */
async function load({ zone, x, z }: Place): Promise<void> {
  await page.evaluate(
    async ({ zone, x, z }) => {
      const { state } = JSON.parse(JSON.stringify(window.openSinnohGame!.snapshot())) as { state: object };
      Object.assign(state, { player: { zone: `platinum:MAP_HEADER_${zone}`, x, z, y: 0, facing: 'down' }, objects: [], follower: null });
      await window.openSinnohGame!.load(JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: '1970-01-01T00:00:00.000Z', state }), 'arrival');
      window.openSinnohGame!.setWildBattles('flee');
      window.openSinnohGame!.advance(40);
    },
    { zone, x, z },
  );
}

const draw = (ticks?: number) => page.evaluate((n) => window.gpu.draw(n), ticks);
const patch = (change: Partial<FieldView> | null) => page.evaluate((c) => window.gpu.patch(c), change);
const enhanced = (config: string | null) => page.evaluate((c) => (window as unknown as { openSinnohEnhanced: (c: string | null) => void }).openSinnohEnhanced(c), config);
async function walk(dir: string, ticks: number): Promise<void> {
  await page.evaluate((d) => window.openSinnohGame!.press(d as never), dir);
  await draw(ticks);
  await page.evaluate((d) => window.openSinnohGame!.release(d as never), dir);
}

const JUBILIFE = { zone: 'JUBILIFE_CITY', x: 174, z: 738 };
const story = (scene: Partial<StorySceneView>): Partial<FieldView> => ({ storyScene: { kind: 'spear-app', phase: 'test', tick: 20, actors: [], brightness: 0, ...scene } });

/** Each scene's place and what is drawn there before the Field goes. */
const SCENES: Record<string, { at: Place; play?: () => Promise<void> }> = {
  'the Distortion World, first floor': { at: { zone: 'DISTORTION_WORLD_1F', x: 55, z: 38 }, play: () => walk('right', 24) },
  'the Distortion World, Giratina’s room': { at: { zone: 'DISTORTION_WORLD_GIRATINA_ROOM', x: 15, z: 20 } },
  'snow and footprints': { at: { zone: 'ROUTE_217', x: 299, z: 308 }, play: () => walk('up', 60) },
  'an elevator’s lights': { at: { zone: 'VEILSTONE_STORE_ELEVATOR', x: 3, z: 4 } },
  'emotes and bubbles': {
    at: { zone: 'TWINLEAF_TOWN', x: 110, z: 886 },
    async play() {
      const { actors, sprite } = await page.evaluate(() => {
        const { actors } = (window.openSinnohApp!.game.world as unknown as { view(): FieldView }).view();
        const { sprites } = window.openSinnohApp!.game.registries;
        return { actors, sprite: actors.find((a) => 'atlas' in sprites.get(a.sprite)!)!.sprite };
      });
      for (let i = 0; i < 2; i++) {
        await patch({ actors: actors.map((a) => ({ ...a, emote: true, emoteDouble: i === 1, bubble: { sprite, frame: 0, rise: 3 } })) } as Partial<FieldView>);
        await draw(8);
        await patch(null);
        await draw(2);
      }
    },
  },
  'enhanced visuals at night': {
    at: JUBILIFE,
    async play() {
      await page.evaluate(() => window.openSinnohGame!.setClock(undefined, '22:00'));
      for (const config of ['cinematic,follow', null, 'subtle']) {
        await enhanced(config);
        // The pipeline is its own chunk of the build: on screen once it is in.
        await expect.poll(async () => (await draw(2), page.evaluate(() => !!(globalThis as unknown as { openSinnohRenderStats: { enhanced: unknown } }).openSinnohRenderStats.enhanced))).toBe(!!config);
        await draw(4);
      }
    },
  },
  'the enhanced light in woods, over water and in the rain, taken back while the Field stays': {
    at: { zone: 'ROUTE_212_SOUTH', x: 482, z: 846 },
    async play() {
      const off: Memory[] = [];
      // The first rounds load the textures of the chunks farther out, which the caches keep; then nothing is added. How many
      // rounds that takes depends on how busy the computer is: a leak adds some in every round.
      const settled = () => off.length > 1 && off.at(-1)!.textures === off.at(-2)!.textures && off.at(-1)!.geometries === off.at(-2)!.geometries;
      for (let i = 0; i < 8 || (i < 16 && !settled()); i++) {
        await enhanced('cinematic,follow');
        await expect.poll(async () => (await draw(2), page.evaluate(() => !!(globalThis as unknown as { openSinnohRenderStats: { enhanced: unknown } }).openSinnohRenderStats.enhanced))).toBe(true);
        await draw(8);
        const on = await page.evaluate(() => window.gpu.memory());
        await enhanced(null);
        await draw(8);
        off.push(await page.evaluate(() => window.gpu.memory()));
        expect(on.textures - off.at(-1)!.textures, 'the passes’ targets and maps go').toBeGreaterThan(10);
      }
      expect(off.at(-1)!.textures, 'textures, round after round').toBe(off.at(-2)!.textures);
      expect(off.at(-1)!.geometries, 'geometries').toBe(off.at(-2)!.geometries);
    },
  },
  'light through leaves': {
    at: { zone: 'ETERNA_FOREST', x: 28, z: 80 },
    async play() {
      await enhanced('cinematic,follow');
      await expect.poll(async () => (await draw(2), page.evaluate(() => !!(globalThis as unknown as { openSinnohRenderStats: { enhanced: unknown } }).openSinnohRenderStats.enhanced))).toBe(true);
      await draw(8);
    },
  },
  'a ship': {
    at: { zone: 'CANALAVE_CITY', x: 44, z: 750 },
    async play() {
      await patch({ shipScene: { direction: 1, tick: 40, frames: 90 } } as Partial<FieldView>);
      await draw();
    },
  },
  'a platform lift, a gym’s models and moving props': {
    at: { zone: 'IRON_ISLAND_B3F', x: 20, z: 20 },
    async play() {
      const { prop, position } = await page.evaluate(() => {
        const { registries, world } = window.openSinnohApp!.game;
        return { prop: [...registries.newGame.values()][0]!.platformLiftProps!.ironIsland, position: (world as unknown as { view(): FieldView }).view().camera.cur };
      });
      const model = (key: string) => ({ key, prop, position, rotation: [0, 0, 0] as [number, number, number] });
      const all = { platformLift: { prop, position }, features: { models: [model('plain'), { ...model('light'), light: true }] }, props: [model('moving')] };
      for (const change of [all, { platformLift: undefined, features: undefined, props: undefined }, all]) {
        await patch(change as Partial<FieldView>);
        await draw();
      }
    },
  },
  'Spear Pillar’s scenes': {
    at: { zone: 'SPEAR_PILLAR', x: 31, z: 35 },
    async play() {
      const { assets, backgrounds, camera } = await page.evaluate(() => {
        const s = [...window.openSinnohApp!.game.registries.newGame.values()][0]!.spearPillar!;
        return { assets: Object.keys(s.models), backgrounds: Object.keys(s.backgrounds), camera: Object.values(s.models)[0]!.camera };
      });
      for (const [i, asset] of assets.entries()) {
        await patch(story({ actors: [{ key: asset, asset, tick: 4, position: [0, 0, 0] }], camera, background: backgrounds[i % backgrounds.length]!, feedback: true, tick: 20 + i }));
        await draw();
      }
      await patch(story({ kind: 'dw-warp', tick: 24 }));
      await draw();
    },
  },
};

test('a Field that is gone leaves nothing behind, over the heaviest scenes', async () => {
  test.setTimeout(600_000);
  const rounds: Record<string, Memory>[] = [];
  for (let round = 0; round < 3; round++) {
    const left: Record<string, Memory> = {};
    for (const [name, { at, play }] of Object.entries(SCENES)) {
      await load(at);
      await page.evaluate(() => window.gpu.mount());
      await draw(4);
      await play?.();
      left[name] = await page.evaluate(() => window.gpu.dispose());
      await enhanced(null);
    }
    rounds.push(left);
  }
  console.log('left after each dispose:', JSON.stringify(rounds));
  // three.js's own: the quad every sprite shares, and its placeholder textures. The programs stay for the next Field.
  const last = Object.values(rounds[0]!).at(-1)!;
  expect(last.geometries, 'geometries').toBeLessThanOrEqual(1);
  expect(last.textures, 'textures').toBeLessThanOrEqual(3);
  for (const round of rounds.slice(1)) for (const [name, left] of Object.entries(round)) expect(left, name).toEqual(last);
  expect(errors).toEqual([]);
});

test('laps of a route through towns, buildings and a border hold no more each time', async () => {
  test.setTimeout(600_000);
  await load({ zone: 'TWINLEAF_TOWN', x: 110, z: 866 });
  await page.evaluate(() => window.gpu.mount());
  /** The game's own map load: the Field stays (a door, Fly, a cave's exit). */
  const warp = async ({ zone, x, z }: Place) => {
    await page.evaluate(
      ({ zone, x, z }) => {
        window.openSinnohApp!.game.world.warp(`platinum:MAP_HEADER_${zone}` as never, x, z, 'down');
        if (window.openSinnohGame!.until({ kind: 'idle' }, 3000) === null) throw new Error(`${zone}: not idle after the warp`);
      },
      { zone, x, z },
    );
    // Every frame of the texture animations here (up to 81 ticks): each is uploaded when it is first shown.
    await draw(90);
  };
  const laps: Memory[] = [];
  for (let lap = 0; lap < 4; lap++) {
    // Over the border to Route 201 and back.
    await walk('up', 60);
    await walk('down', 60);
    await warp(JUBILIFE);
    await warp({ zone: 'JUBILIFE_CITY_POKECENTER_1F', x: 7, z: 10 });
    await warp({ zone: 'ROUTE_217', x: 299, z: 308 });
    await walk('up', 60);
    await walk('left', 30);
    await warp({ zone: 'SNOWPOINT_CITY_GYM', x: 7, z: 15 });
    await warp({ zone: 'VEILSTONE_STORE_ELEVATOR', x: 3, z: 4 });
    await warp({ zone: 'VEILSTONE_CITY', x: 688, z: 630 });
    await warp({ zone: 'ROUTE_216', x: 298, z: 402 });
    await walk('down', 40);
    await warp({ zone: 'DISTORTION_WORLD_GIRATINA_ROOM', x: 15, z: 20 });
    await warp({ zone: 'TWINLEAF_TOWN', x: 110, z: 866 });
    // The last footprints and the chunks around are done.
    await draw(120);
    laps.push(await page.evaluate(() => window.gpu.memory()));
  }
  console.log('held after each lap:', JSON.stringify(laps));
  const left = await page.evaluate(() => window.gpu.dispose());
  // The first lap fills the caches (the textures and models of every place stay for the next visit).
  expect(laps[2]).toEqual(laps[1]);
  expect(laps[3]).toEqual(laps[1]);
  expect(left.geometries, 'geometries after the last lap').toBeLessThanOrEqual(1);
  expect(left.textures, 'textures after the last lap').toBeLessThanOrEqual(3);
  expect(errors).toEqual([]);
});
