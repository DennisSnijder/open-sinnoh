/**
 * Photo mode on the real ROM (OPENSINNOH_NDS_ROM; skipped without it): a town full of walkers goes on to the same state
 * and the same picture whether photos were taken on the way or not; no void shows at the edge of a town on an upright
 * phone, however the camera is asked to look; the Distortion World says why it is not there. Pictures stay in the page.
 */
import { expect, test, type Page } from '@playwright/test';
import type { GameState } from '@opensinnoh/contracts';
import { waitForScene } from '../../packages/cli/src/browser.ts';
import { seedRomImport } from './seed.ts';
import { appStrings } from './words.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

const camera = (page: Page) => page.getByRole('button', { name: appStrings().aria.hud.photo, exact: true });
const photo = (page: Page) => page.getByRole('dialog', { name: appStrings().photo.title });
const snapshot = (page: Page) => page.evaluate(() => JSON.stringify(window.openSinnohGame!.snapshot()));

async function start(page: Page): Promise<GameState> {
  await seedRomImport(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
  await waitForScene(page);
  return page.evaluate(() => window.openSinnohGame!.snapshot().state);
}

async function arrive(page: Page, state: GameState, zone: string, x: number, z: number): Promise<void> {
  const save = { ...state, player: { ...state.player, zone: `platinum:MAP_HEADER_${zone}`, x, z, y: 0, facing: 'down' }, objects: [], follower: null };
  await page.evaluate((json) => window.openSinnohGame!.load(json, 'arrival'), JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: '1970-01-01T00:00:00.000Z', state: save }));
  await page.evaluate(() => window.openSinnohGame!.setClock('2026-06-01', '12:00'));
  await page.evaluate(() => window.openSinnohGame!.advance(150));
  await waitForScene(page);
}

/** The field's canvas as it was last drawn. */
const picture = (page: Page) =>
  page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    return (document.getElementById('main-canvas') as HTMLCanvasElement).toDataURL();
  });

test('the game goes on the same with and without photos', async ({ page }) => {
  test.setTimeout(180_000);
  const state = await start(page);
  const run = async (photos: boolean) => {
    const seen: string[] = [];
    await page.evaluate(() => window.openSinnohGame!.reset());
    await arrive(page, state, 'JUBILIFE_CITY', 175, 745);
    for (const key of ['left', 'down', 'right', 'up'] as const) {
      await page.evaluate((key) => {
        const game = window.openSinnohGame!;
        game.press(key);
        game.advance(40);
        game.release(key);
        game.advance(20);
      }, key);
      await waitForScene(page);
      const before = [await snapshot(page), await picture(page)];
      if (photos) {
        await camera(page).click();
        await expect(photo(page)).toBeVisible();
        await photo(page).getByRole('button', { name: appStrings().ui.next(appStrings().photo.look) }).click();
        await photo(page).getByRole('button', { name: appStrings().ui.next(appStrings().photo.look) }).click();
        await page.mouse.move(900, 300);
        await page.mouse.down();
        await page.mouse.move(400, 250, { steps: 5 });
        await page.mouse.up();
        await expect.poll(() => page.evaluate(() => window.openSinnohApp!.photo()!.view?.turn)).toBe(45);
        const download = page.waitForEvent('download');
        await photo(page).getByRole('button', { name: appStrings().photo.save }).click();
        await download;
        await page.keyboard.press('Escape');
        await expect(photo(page)).toHaveCount(0);
        await waitForScene(page);
        expect(await snapshot(page)).toBe(before[0]);
        expect(await picture(page) === before[1], 'the same picture').toBe(true);
      }
      seen.push(...before);
    }
    return seen;
  };
  const without = await run(false);
  const withPhotos = await run(true);
  // Compared one by one: a picture's text would fill the report.
  expect(withPhotos.map((s, i) => s === without[i])).toEqual(without.map(() => true));
});

test('until the camera moves, the picture is the game\'s own', async ({ page }) => {
  test.setTimeout(180_000);
  const state = await start(page);
  /** The field's canvas, 160 x 90, RGB. */
  const small = () =>
    page.evaluate(async () => {
      await new Promise(requestAnimationFrame);
      const c = new OffscreenCanvas(160, 90).getContext('2d')!;
      c.drawImage(document.getElementById('main-canvas') as HTMLCanvasElement, 0, 0, 160, 90);
      return [...c.getImageData(0, 0, 160, 90).data];
    });
  // A town, fog on a route, a pond, a room with fog and an orthographic camera, a cave.
  for (const [zone, x, z] of [['JUBILIFE_CITY', 175, 745], ['ROUTE_210_NORTH', 501, 522], ['SOLACEON_TOWN', 551, 648], ['OLD_CHATEAU', 9, 12], ['MT_CORONET_1F_SOUTH', 25, 21]] as const) {
    await arrive(page, state, zone, x, z);
    const game = await small();
    await camera(page).click();
    await page.waitForFunction(() => window.openSinnohApp!.photo()?.view);
    // The land check may have moved it a little aside.
    await page.evaluate(() => {
      const mode = window.openSinnohApp!.photo()!;
      mode.view = mode.own;
    });
    await page.waitForTimeout(200);
    const at = await page.evaluate(() => [window.openSinnohApp!.photo()!.view, window.openSinnohApp!.photo()!.own]);
    expect(at[0], zone).toEqual(at[1]);
    const seen = await small();
    const off = seen.reduce((sum, v, i) => sum + Math.abs(v - game[i]!), 0) / seen.length;
    expect(off, zone).toBeLessThan(1);
    await page.keyboard.press('Escape');
    await expect(photo(page)).toHaveCount(0);
  }
});

test('no void shows at the edge of a town on an upright phone', async ({ page }) => {
  test.setTimeout(120_000);
  const state = await start(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await arrive(page, state, 'HEARTHOME_CITY', 487, 716);
  await camera(page).click();
  for (const turn of [-45, 0, 35, 45]) {
    await page.waitForFunction(() => window.openSinnohApp!.photo()?.own);
    await page.evaluate((turn) => {
      const mode = window.openSinnohApp!.photo()!;
      mode.view = { ...mode.own!, turn, tilt: 25, zoom: 0.75 };
    }, turn);
    await page.waitForTimeout(300);
    await waitForScene(page);
    // The largest black square, px: the void is black, and nothing else in a town by day is, wider than an outline.
    const black = await page.evaluate(async () => {
      await new Promise(requestAnimationFrame);
      const from = document.getElementById('main-canvas') as HTMLCanvasElement;
      const { width, height } = from;
      const c = new OffscreenCanvas(width, height).getContext('2d')!;
      c.drawImage(from, 0, 0);
      const { data } = c.getImageData(0, 0, width, height);
      let row = new Uint16Array(width);
      let most = 0;
      for (let y = 0; y < height; y++) {
        const next = new Uint16Array(width);
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          if (data[i]! + data[i + 1]! + data[i + 2]! < 6) most = Math.max(most, (next[x] = 1 + Math.min(row[x]!, x ? row[x - 1]! : 0, x ? next[x - 1]! : 0)));
        }
        row = next;
      }
      return most;
    });
    expect(black, `turned ${turn}`).toBeLessThan(10);
  }
});

test('in the Distortion World the camera says that it does not work there', async ({ page }) => {
  test.setTimeout(120_000);
  const state = await start(page);
  await arrive(page, state, 'DISTORTION_WORLD_B1F', 16, 49);
  await camera(page).click();
  await expect(page.getByText(appStrings().photo.distortion)).toBeVisible();
  await expect(photo(page)).toHaveCount(0);
});
