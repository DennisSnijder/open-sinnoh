/**
 * Route 201 (OPENSINNOH_NDS_ROM; skipped without it): Professor Rowan as its scenes add and remove him, nine tiles beside the
 * player. The original shows eight, so there he is never seen to come or go. A wide view must not either: he walks in
 * from its edge and out over it. At 4:3 he comes and goes at his tile, as on the DS.
 */
import { expect, test, type Page } from '@playwright/test';
import type { GameSnapshot } from '@opensinnoh/contracts';
import { waitForScene } from '../../packages/cli/src/browser.ts';
import { romContext, resetRomDevice } from './rom-context.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');
test.skip(({ isMobile }) => isMobile, 'the test sets its own views');

interface Rowan { kind: string; visible: boolean; fade: number; object: string | null; onScreen: boolean; x: number }

/** Rowan in every frame: added at (105, 853), he walks to the player and on past them, and is removed at (122, 853). */
async function scene(page: Page): Promise<{ added: Rowan[][]; removed: Rowan[][] }> {
  await page.evaluate(() => window.openSinnohGame!.reset(1));
  const { state } = JSON.parse(await page.evaluate(() => JSON.stringify(window.openSinnohGame!.snapshot()))) as GameSnapshot;
  state.player = { zone: 'platinum:MAP_HEADER_ROUTE_201', x: 114, z: 854, y: 0, facing: 'up' };
  state.objects = [];
  state.follower = null;
  state.flags['platinum:FLAG_HIDE_ROUTE_201_PROF_ROWAN'] = true;
  await page.evaluate((json) => window.openSinnohGame!.load(json, 'arrival'), JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: '2026-01-01T00:00:00.000Z', state }));
  await waitForScene(page);
  return page.evaluate(async () => {
    const stats = (globalThis as unknown as { openSinnohRenderStats: { actors: (Omit<Rowan, 'x'> & { sprite: string; at: number[] })[] } }).openSinnohRenderStats;
    const game = window.openSinnohGame!;
    const { world } = window.openSinnohApp!.game;
    const ticks = async (most: number, done = () => false) => {
      const out: Rowan[][] = [];
      while (out.length < most && !done()) {
        game.advance(1);
        await new Promise((r) => requestAnimationFrame(r));
        out.push(stats.actors.filter((a) => a.sprite.endsWith('PROF_ROWAN')).map(({ kind, visible, fade, object, onScreen, at }) => ({ kind, visible, fade, object, onScreen, x: at[0]! / 16 - 0.5 })));
      }
      return out;
    };
    // The breeder who wanders about on his way would stop him.
    world.removeObject(0);
    await ticks(40);
    world.addObject(5);
    world.applyMovement(5, 'platinum:Route201/mv_7c0');
    const added = await ticks(200, () => world.movementDone(5));
    world.applyMovement(5, 'platinum:Route201/mv_8e0');
    await ticks(200, () => world.movementDone(5));
    world.removeObject(5);
    return { added, removed: await ticks(120) };
  });
}

test('someone a scene adds or removes beside the DS’s picture walks in and out over the edge of a wide one', async ({ browser }, info) => {
  test.setTimeout(240_000);
  const context = await romContext(browser, { ...info.project.use, viewport: { width: 1680, height: 720 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await resetRomDevice(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });

  const wide = await scene(page);
  const came = wide.added.map((f) => f[0]!).filter((r) => r.visible && r.object);
  // His sprite may take a frame or two to load: he is at the edge then, tiles beyond where the script has him.
  expect(came[0]).toMatchObject({ kind: 'live', fade: 1 });
  expect(came[0]!.x).toBeLessThan(101);
  expect(came.every((r, i) => !i || (r.x > came[i - 1]!.x && r.x - came[i - 1]!.x < 0.34))).toBe(true);
  expect(came.at(-1)!.x).toBeCloseTo(113);
  const went = wide.removed.flat();
  expect(went.length).toBeGreaterThan(20);
  expect(went.every((r) => r.kind === 'leaving' && r.visible && r.fade === 1)).toBe(true);
  expect(new Set([...came, ...went].map((r) => r.object)).size, 'one drawable all the while').toBe(1);
  expect(went.every((r, i) => !i || Math.abs(r.x - went[i - 1]!.x - 1 / 8) < 0.01), 'at the pace he had').toBe(true);
  expect(went.at(-1)!.x).toBeGreaterThan(126);
  expect(wide.removed.at(-1)).toEqual([]);

  await page.setViewportSize({ width: 1024, height: 768 });
  const ds = await scene(page);
  const first = ds.added.map((f) => f[0]!).find((r) => r.visible && r.object)!;
  expect(first.fade).toBe(1);
  expect(ds.added.map((f) => f[0]!.x).every((x, i) => Math.abs(x - (105 + (i + 1) / 8)) < 0.13)).toBe(true);
  expect(ds.removed.flat()).toEqual([]);
  expect(errors).toEqual([]);
  await context.close();
});
