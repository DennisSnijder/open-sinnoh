/**
 * Prop-heavy zones become ready (OPENSINNOH_NDS_ROM; skipped without it): Veilstone City, the Veilstone
 * Store 1F (elevator door BTP0 pattern clips) and the Sunyshore Pokémon Center 1F, each loaded at the
 * sweep's spawn point, finish loading within the sweep's per-zone wait (30 s) with no page error. These
 * timed out in the browser sweep while each prop model loaded one after another (and the dev server re-read
 * the pack per asset request). Loading back and forth frees the last scene: the renderer's GL geometries and
 * textures and the heap stay level over round trips.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { GameSnapshot } from '@opensinnoh/contracts';
import { waitForScene } from '../../packages/cli/src/browser.ts';
import { spawnPoint } from '../../packages/cli/src/sweep.ts';
import { inWebKit } from './engine.ts';
import { romContext, resetRomDevice } from './rom-context.ts';

const ROM = process.env.OPENSINNOH_NDS_ROM;
const ZONES = ['VEILSTONE_CITY', 'VEILSTONE_STORE_1F', 'SUNYSHORE_CITY_POKECENTER_1F'];

test.describe.configure({ mode: 'serial' });
test.skip(!ROM, 'OPENSINNOH_NDS_ROM is not set');
test.skip(({ isMobile }) => isMobile, 'scene loading does not depend on the viewport');

let context: BrowserContext;
let page: Page;
const errors: string[] = [];

test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(240_000);
  // The worker's seeded context (rom-context.ts): the import is copied into the browser once per worker, not per file.
  context = await romContext(browser, info.project.use);
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await resetRomDevice(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
});

test.afterAll(async () => {
  await page?.close();
});

/**
 * Loads a save with the player at the zone's spawn point (a remount: a new renderer scene on the same canvas). `budget`:
 * the scene is in within the sweep's per-zone wait (30 s); otherwise within a wait sized for a loaded machine, where
 * only what the load frees is measured.
 */
async function loadAt(name: string, budget = true): Promise<void> {
  const zone = `platinum:MAP_HEADER_${name}`;
  const { state } = JSON.parse(await page.evaluate(() => JSON.stringify(window.openSinnohGame!.snapshot()))) as GameSnapshot;
  const spawn = await page.evaluate((id) => {
    const reg = window.openSinnohApp!.game.registries;
    const z = reg.zones.get(id as never)!;
    return { zone: JSON.parse(JSON.stringify(z)), matrix: JSON.parse(JSON.stringify(reg.matrices.get(z.matrix)!)) };
  }, zone);
  const at = spawnPoint(spawn.zone, spawn.matrix);
  const moved = { ...state, player: { zone, x: at.x, z: at.z, y: 0, facing: 'down' }, objects: [], follower: null };
  await page.evaluate((json) => window.openSinnohGame!.load(json, 'arrival'), JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: '2026-01-01T00:00:00.000Z', state: moved }));
  await page.evaluate(() => window.openSinnohGame!.advance(30));
  if (budget) await waitForScene(page);
  else await page.waitForFunction(() => window.openSinnohApp!.sceneLoading() === false, undefined, { timeout: 120_000 });
  expect(await page.evaluate(() => window.openSinnohGame!.snapshot().state.player.zone)).toBe(zone);
}

for (const name of ZONES) {
  test(`${name} becomes ready`, async () => {
    await loadAt(name);
    expect(errors).toEqual([]);
  });
}

test('loads free the last scene: GL objects and the heap stay level over round trips', async () => {
  test.setTimeout(600_000);
  test.skip(inWebKit(page), 'heap snapshots are Chromium only');
  const cdp = await context.newCDPSession(page);
  /**
   * The live objects' size in MB: a heap snapshot (which collects first), every node but compiled code. The used heap
   * also counts the code the JIT compiles in the background, a few MB more or less from one round trip to the next on
   * a busy machine.
   */
  const objectsMB = async () => {
    const chunks: string[] = [];
    const chunk = (e: { chunk: string }) => chunks.push(e.chunk);
    cdp.on('HeapProfiler.addHeapSnapshotChunk', chunk);
    await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
    cdp.off('HeapProfiler.addHeapSnapshotChunk', chunk);
    const snap = JSON.parse(chunks.join('')) as { snapshot: { meta: { node_fields: string[]; node_types: [string[]] } }; nodes: number[] };
    const fields = snap.snapshot.meta.node_fields;
    const type = fields.indexOf('type');
    const size = fields.indexOf('self_size');
    const code = snap.snapshot.meta.node_types[0].indexOf('code');
    let bytes = 0;
    for (let i = 0; i < snap.nodes.length; i += fields.length) if (snap.nodes[i + type] !== code) bytes += snap.nodes[i + size]!;
    return bytes / 1e6;
  };
  const measure = async () => {
    const objects = await objectsMB();
    const gl = await page.evaluate(() => {
      const s = (globalThis as { openSinnohRenderStats?: { geometries: number; textures: number } }).openSinnohRenderStats!;
      return { geometries: s.geometries, textures: s.textures };
    });
    return { objects, ...gl };
  };
  // One round trip first: it fills the caches every later one reuses.
  await loadAt('VEILSTONE_CITY', false);
  await loadAt('SUNYSHORE_CITY_POKECENTER_1F', false);
  await loadAt('VEILSTONE_CITY', false);
  const first = await measure();
  for (let i = 0; i < 4; i++) {
    await loadAt('SUNYSHORE_CITY_POKECENTER_1F', false);
    await loadAt('VEILSTONE_CITY', false);
  }
  const last = await measure();
  console.log(`live objects (MB): ${first.objects.toFixed(2)} → ${last.objects.toFixed(2)}`);
  // Before the fix each load kept the old renderer (its programs, GL state and scene): about 0.3 MB and every
  // texture and geometry of the scene per load.
  // A few geometries come and go with the frame a load lands on (60–62 over 12 round trips, no trend): short-lived
  // effects, and the ellipse shadow, uploaded only when a sprite is in before the shadow model. A leak adds the scene's
  // every geometry per load (what a disposed Field leaves: gpu-memory.rom.spec.ts).
  expect(last.geometries).toBeLessThanOrEqual(first.geometries + 3);
  expect(last.textures).toBeLessThanOrEqual(first.textures);
  // The heap wobbles by up to ~4 MB under a loaded machine (3.2 and 3.8 in full runs; level when run alone); the scene
  // leak shows above as every texture and geometry per load.
  expect(last.objects - first.objects).toBeLessThan(5);
  expect(errors).toEqual([]);
});
