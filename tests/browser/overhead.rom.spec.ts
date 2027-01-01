import { expect, test } from '@playwright/test';
import { seedRomImport } from './seed.ts';
import { waitForScene } from '../../packages/cli/src/browser.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

test('in the corner of the library’s counter the receptionist keeps the whole hat', async ({ page }) => {
  test.setTimeout(120_000);
  await seedRomImport(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready, undefined, { timeout: 60_000 });
  await page.evaluate(async () => {
    const { state } = window.openSinnohGame!.snapshot();
    state.player = { zone: 'platinum:MAP_HEADER_CANALAVE_LIBRARY_1F', x: 12, z: 9, y: 0, facing: 'right' };
    state.objects = [];
    state.follower = null;
    await window.openSinnohGame!.load(JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: '2026-01-01T00:00:00.000Z', state }), 'arrival');
  });
  await page.evaluate(() => window.openSinnohGame!.advance(40));
  await waitForScene(page);
  const pixels = await page.evaluate(async () => {
    const { Ceilings } = await new Function('return import("/__test/ceilings.js")')();
    const above = Ceilings.prototype.above;
    const debug = (globalThis as unknown as { openSinnohRenderDebug: { kept: boolean } }).openSinnohRenderDebug;
    debug.kept = false;
    const capture = async () => {
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      const src = document.getElementById('main-canvas') as HTMLCanvasElement;
      const c = Object.assign(document.createElement('canvas'), { width: src.width, height: src.height });
      const g = c.getContext('2d')!;
      g.drawImage(src, 0, 0);
      return new Uint32Array(g.getImageData(0, 0, c.width, c.height).data.buffer);
    };
    try {
      let asked = 0;
      Ceilings.prototype.above = function (...a: unknown[]) {
        const found = above.apply(this, a);
        if (found) asked++;
        return found;
      };
      const beside = await capture();
      Ceilings.prototype.above = () => null;
      const open = await capture();
      return { asked, lost: beside.filter((v, i) => v !== open[i]).length };
    } finally {
      Ceilings.prototype.above = above;
      debug.kept = true;
    }
  });
  expect(pixels.asked, 'the counter is found as a low deck').toBeGreaterThan(0);
  expect(pixels.lost, 'it takes nothing of anyone beside it').toBe(0);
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
