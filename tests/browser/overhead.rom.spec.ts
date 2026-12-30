import { expect, test } from '@playwright/test';
import { seedRomImport } from './seed.ts';
import { waitForScene } from '../../packages/cli/src/browser.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

test('Oreburgh Mine entrance conveyor covers the player’s hat at the upper level', async ({ page }) => {
  test.setTimeout(120_000);
  await seedRomImport(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready, undefined, { timeout: 60_000 });
  await page.evaluate(async () => {
    const { state } = window.openSinnohGame!.snapshot();
    state.player = { zone: 'platinum:MAP_HEADER_OREBURGH_MINE_B1F', x: 14, z: 3, y: 0, facing: 'left' };
    state.objects = [];
    state.follower = null;
    await window.openSinnohGame!.load(JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: '2026-01-01T00:00:00.000Z', state }), 'arrival');
  });
  await page.evaluate(() => window.openSinnohGame!.advance(40));
  await waitForScene(page);
  const pixels = await page.evaluate(async () => {
    const { Ceilings } = await new Function('return import("/__test/ceilings.js")')();
    const above = Ceilings.prototype.above;
    const world = window.openSinnohApp!.game.world;
    const view = world.view.bind(world);
    const debug = (globalThis as unknown as { openSinnohRenderDebug: { edges: boolean; kept: boolean } }).openSinnohRenderDebug;
    debug.edges = false;
    debug.kept = false;
    const capture = async () => {
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      const src = document.getElementById('main-canvas') as HTMLCanvasElement;
      const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
      const g = c.getContext('2d')!; g.drawImage(src, 0, 0);
      return g.getImageData(0, 0, c.width, c.height).data;
    };
    try {
      const fixed = await capture();
      Ceilings.prototype.above = () => null;
      const original = await capture();
      world.view = () => ({ ...view(), actors: view().actors.map((a, i) => i === 0 ? { ...a, visible: false } : a) });
      const background = await capture();
      const hatColor = (px: Uint8ClampedArray, i: number) => px[i]! > 130 && px[i + 1]! < px[i]! * 0.7 && px[i + 2]! < px[i]! * 1.3;
      let originalLeaks = 0, fixedLeaks = 0, repaired = 0;
      for (let i = 0; i < original.length; i += 4) {
        const belt = background[i]! <= background[i + 1]! && background[i]! <= background[i + 2]!;
        if (!belt || !hatColor(original, i)) continue;
        originalLeaks++;
        if (hatColor(fixed, i)) fixedLeaks++;
        if (fixed[i] === background[i] && fixed[i + 1] === background[i + 1] && fixed[i + 2] === background[i + 2]) repaired++;
      }
      return { originalLeaks, fixedLeaks, repaired };
    } finally { Ceilings.prototype.above = above; world.view = view; debug.edges = true; debug.kept = true; }
  });
  expect(pixels.originalLeaks, 'the reported pose reproduces hat pixels over the belt').toBeGreaterThan(0);
  expect(pixels.fixedLeaks, 'the hat stays behind the belt').toBe(0);
  expect(pixels.repaired, 'the belt’s own pixels are restored').toBeGreaterThan(0);
});

test('in Floaroma Town’s flowers whoever walks behind the player stays behind the hat', async ({ page }) => {
  test.setTimeout(120_000);
  await seedRomImport(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready, undefined, { timeout: 60_000 });
  await page.evaluate(async () => {
    const { state } = window.openSinnohGame!.snapshot();
    state.player = { zone: 'platinum:MAP_HEADER_FLOAROMA_TOWN', x: 175, z: 642, y: 0, facing: 'down' };
    state.objects = [];
    state.follower = null;
    await window.openSinnohGame!.load(JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: '2026-01-01T00:00:00.000Z', state }), 'arrival');
  });
  await page.evaluate(() => window.openSinnohGame!.advance(40));
  await waitForScene(page);
  const pixels = await page.evaluate(async () => {
    const world = window.openSinnohApp!.game.world;
    const view = world.view.bind(world);
    type Actor = ReturnType<typeof view>['actors'][number];
    const picture = async (actors: (player: Actor) => Actor[]) => {
      world.view = () => {
        const v = view();
        return { ...v, actors: [...actors(v.actors[0]!), ...v.actors.slice(1)] };
      };
      // Its picture may still load; the canvas is read in the frame that draws it.
      await new Promise((r) => setTimeout(r, 300));
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      const src = document.getElementById('main-canvas') as HTMLCanvasElement;
      const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
      const g = c.getContext('2d')!; g.drawImage(src, 0, 0);
      return new Uint32Array(g.getImageData(0, 0, c.width, c.height).data.buffer);
    };
    try {
      const nobody = await picture((p) => [{ ...p, visible: false }]);
      const alone = await picture((p) => [p]);
      const back = ([x, y, z]: Actor['cur']): Actor['cur'] => [x, y, z - 16];
      const both = await picture((p) => [p, { ...p, localId: 200, sprite: 'platinum:OBJ_EVENT_GFX_PLAYER_F' as Actor['sprite'], cur: back(p.cur), prev: back(p.prev) }]);
      let player = 0, covered = 0, behind = 0;
      nobody.forEach((bare, i) => {
        if (alone[i] !== bare) {
          player++;
          if (both[i] !== alone[i]) covered++;
        } else if (both[i] !== bare) behind++;
      });
      return { player, covered, behind };
    } finally { world.view = view; }
  });
  expect(pixels.player, 'the player is seen').toBeGreaterThan(0);
  expect(pixels.behind, 'so is whoever walks behind').toBeGreaterThan(0);
  expect(pixels.covered, 'nothing of the player is covered').toBe(0);
});
