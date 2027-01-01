/**
 * What a view larger than the DS's shows at the map's edges (OPENSINNOH_NDS_ROM; the phone's tall field and the
 * desktop's wide one). In the DS look: Route 208's land folds down to the filler land over it (skirts.ts), a small
 * garden and a lake keep the view on themselves (camera-hold.ts), and the low woods past Valor Lakefront's cliff are not
 * cut off by the DS's far plane. Under the angled camera the garden's far edge has a sky, and Iron Island's mountain goes
 * on past its chunk (goes-on.ts). Spear Pillar's sky has one top.
 * A foggy cave's near edge is held too, and with the room camera a room's sides.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { GameState } from '@opensinnoh/contracts';
import { waitForScene } from '../../packages/cli/src/browser.ts';
import { romContext, resetRomDevice } from './rom-context.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');
test.describe.configure({ mode: 'serial' });

let context: BrowserContext;
let page: Page;
test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(180_000);
  context = await romContext(browser, info.project.use);
  page = await context.newPage();
  await resetRomDevice(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
});
test.afterAll(async () => {
  await page?.close();
});

async function arrive(zone: string, x: number, z: number): Promise<void> {
  const state: GameState = await page.evaluate(() => window.openSinnohGame!.snapshot().state);
  Object.assign(state.player, { zone: `platinum:MAP_HEADER_${zone}`, x, z, y: 0, facing: 'down' });
  state.objects = [];
  state.follower = null;
  await page.evaluate((json) => window.openSinnohGame!.load(json, 'arrival'), JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: '1970-01-01T00:00:00.000Z', state }));
  await page.evaluate(() => window.openSinnohGame!.setClock(undefined, '12:00'));
  await page.evaluate(() => window.openSinnohGame!.advance(60));
  await waitForScene(page);
}

/** The shares of the field that are black, white and its last pixel's colour to the bit, and the colours down its left edge and its right one. */
const picture = () =>
  page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    const src = document.getElementById('main-canvas') as HTMLCanvasElement;
    const c = Object.assign(document.createElement('canvas'), { width: src.width, height: src.height });
    const g = c.getContext('2d')!;
    g.drawImage(src, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height).data;
    let [black, white, last] = [0, 0, 0];
    const [red, green, blue] = px.slice(-4);
    for (let i = 0; i < px.length; i += 4) {
      const sum = px[i]! + px[i + 1]! + px[i + 2]!;
      if (sum === 0) black++;
      if (sum === 765) white++;
      if (px[i] === red && px[i + 1] === green && px[i + 2] === blue) last++;
    }
    const edge = (x: number) => Array.from({ length: Math.floor(c.height / 4) }, (_, y) => [...px.slice((y * c.width + x) * 4, (y * c.width + x) * 4 + 3)].join());
    return { black: (black * 4) / px.length, white: (white * 4) / px.length, last: (last * 4) / px.length, left: edge(2), right: edge(c.width - 3) };
  });

test('the DS look shows no gap in the land, no void past it and none beyond the far plane', async () => {
  test.setTimeout(120_000);
  await arrive('ROUTE_208', 438, 717);
  expect((await picture()).white).toBeLessThan(0.01);
  for (const [zone, x, z] of [['TROPHY_GARDEN', 12, 9], ['LAKE_VALOR', 30, 54], ['VALOR_LAKEFRONT', 696, 789]] as const) {
    await arrive(zone, x, z);
    expect((await picture()).black, zone).toBeLessThan(0.005);
  }
});

/** The angled camera, once its picture is there. */
async function angle(): Promise<void> {
  await page.evaluate(() => (window as unknown as { openSinnohEnhanced: (c: string | null) => void }).openSinnohEnhanced('camera'));
  await expect.poll(() => page.evaluate(() => (globalThis as unknown as { openSinnohRenderStats: { enhancedFrame: { angled: boolean } | null } }).openSinnohRenderStats.enhancedFrame?.angled ?? null), { timeout: 20_000 }).toBe(true);
  await page.evaluate(() => window.openSinnohGame!.advance(10));
  await waitForScene(page);
}

test("a sky over the map's far edge under the angled camera", async () => {
  await arrive('TROPHY_GARDEN', 12, 9);
  await angle();
  const { black, left } = await picture();
  expect(black).toBeLessThan(0.005);
  const [r, g, b] = left[0]!.split(',').map(Number);
  expect(b).toBeGreaterThan(240);
  expect(r).toBeLessThan(g!);
  await page.evaluate(() => (window as unknown as { openSinnohEnhanced: (c: string | null) => void }).openSinnohEnhanced(null));
});

test("Iron Island's mountain goes on past its chunk, in place of a straight cut with the sea beside it", async ({ isMobile }) => {
  test.skip(isMobile, 'an upright phone sees the east cut from nowhere');
  await arrive('IRON_ISLAND', 117, 490);
  await angle();
  const sea = (await picture()).right.map((c) => c.split(',').map(Number)).filter(([r, , b]) => b! > r! + 40);
  expect(sea).toEqual([]);
  await page.evaluate(() => (window as unknown as { openSinnohEnhanced: (c: string | null) => void }).openSinnohEnhanced(null));
});

test("Spear Pillar's sky goes on over its top row", async ({ isMobile }) => {
  test.skip(!isMobile, 'only a tall view reaches over the DS screen');
  await arrive('SPEAR_PILLAR', 30, 12);
  const { left } = await picture();
  // Its lightest blue from the picture's top down to where the DS screen begins, then the way down to the dark.
  const blue = left.map((c) => Number(c.split(',')[2]));
  expect(blue[0]).toBeGreaterThan(140);
  for (let y = 1; y < blue.length; y++) expect(blue[y]!).toBeLessThanOrEqual(blue[y - 1]!);
});

test("a foggy cave's near edge stays low in a tall view", async ({ isMobile }) => {
  test.skip(!isMobile, "a view of the DS's height never moves");
  await arrive('VICTORY_ROAD_1F_ROOM_2', 43, 59);
  // Below the wall there is nothing but the fog's flat grey, down to the last row.
  expect((await picture()).last).toBeLessThan(0.3);
});

test("with the room camera a wide window shows no more black beside a gym's wall than the DS; without it the player stays in the middle", async ({ isMobile }) => {
  test.skip(isMobile, "an upright phone's view is hardly wider than the DS's");
  await arrive('ETERNA_CITY_GYM', 2, 14);
  // 32 % is what the DS's picture shows past the west wall; with the player in the middle of this one it was 43 %.
  expect((await picture()).black).toBeGreaterThan(0.4);
  await page.evaluate(() => (window as unknown as { openSinnohRoomCamera: (on: boolean) => void }).openSinnohRoomCamera(true));
  await page.evaluate(() => window.openSinnohGame!.advance(2));
  expect((await picture()).black).toBeLessThan(0.36);
});
