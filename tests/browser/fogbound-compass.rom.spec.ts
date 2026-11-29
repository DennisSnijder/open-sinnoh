/**
 * The Mist Compass on the real ROM (OPENSINNOH_NDS_ROM; skipped without it), in the bundled Fogbound Valley expansion:
 * the mod's Pokétch app runs in the sandbox (its WebAssembly loaded as the lazy chunk), drawn on the Pokétch card in the
 * screen palette, its needle toward the next shrine stone; by the Stone of Dusk under the stone's camera region. A tap
 * on the face spins the needle. Screenshots go to OPENSINNOH_COMPASS_SHOTS, else test-artifacts/fogbound-compass
 * (gitignored: ROM content, never commit).
 */
import { expect, test, type Page } from '@playwright/test';
import type { GameState } from '@opensinnoh/contracts';
import { waitForScene } from '../../packages/cli/src/browser.ts';
import { seedHgssStandIn, seedRomImport } from './seed.ts';
import { settle } from './settle.ts';

const ROM = process.env.OPENSINNOH_NDS_ROM;
const SHOTS = process.env.OPENSINNOH_COMPASS_SHOTS ?? 'test-artifacts/fogbound-compass';
const MOD = 'fogbound-valley';
const COMPASS = `${MOD}:MIST_COMPASS`;
const WATCH = 'platinum:POKETCH_APPID_DIGITALWATCH';

test.describe.configure({ mode: 'serial' });
test.skip(!ROM, 'OPENSINNOH_NDS_ROM is not set');

let page: Page;
let project = '';
const errors: string[] = [];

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
  await page.evaluate((mod) => localStorage.setItem('lantern-nds:mods', JSON.stringify([mod])), MOD);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
  await waitForScene(page);
});

test.afterAll(async () => {
  await page?.context().close();
});

/** The LCD's distinct colours (the card's canvas, DS px 16–207 × 16–175). */
const lcdColours = () =>
  page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('.poketch-lcd')!;
    const px = c.getContext('2d')!.getImageData(16, 16, 192, 160).data;
    const set = new Set<number>();
    for (let i = 0; i < px.length; i += 4) set.add((px[i]! << 16) | (px[i + 1]! << 8) | px[i + 2]!);
    return set.size;
  });

test('the Mist Compass on the Pokétch card, its needle toward the Stone of Dusk, under the stone camera', async () => {
  test.setTimeout(120_000);
  // In the valley after Corwin found the player (quest 2), the compass lent and shown.
  const state: GameState = await page.evaluate(async () => {
    await window.openSinnohGame!.reset(1);
    return window.openSinnohGame!.snapshot().state;
  });
  state.player = { zone: `${MOD}:FOGBOUND_VALLEY` as never, x: 14, z: 17, y: 0, facing: 'up' };
  state.objects = [];
  state.follower = null;
  Object.assign(state.vars, { [`${MOD}:VAR_FOGBOUND_QUEST`]: 2 });
  Object.assign(state.flags, { [`${MOD}:FLAG_HAS_COMPASS`]: true, [`${MOD}:FLAG_VERSE_DUSK`]: true });
  Object.assign(state.poketch, { enabled: true, apps: [WATCH, COMPASS], current: COMPASS });
  await page.evaluate((json) => window.openSinnohGame!.load(json, 'arrival'), JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: '1970-01-01T00:00:00.000Z', state }));
  await page.evaluate(() => window.openSinnohGame!.setClock(undefined, '12:00'));
  await page.evaluate(() => window.openSinnohGame!.advance(60));
  await waitForScene(page);
  await page.evaluate(() => window.openSinnohApp!.ui.togglePoketch());
  await expect(page.locator('.poketch')).toHaveAttribute('data-app', COMPASS);
  await expect.poll(() => page.evaluate(() => window.openSinnohApp!.game.poketch()!.info), { timeout: 15_000 }).toEqual({ target: 'DUSK STONE', bearing: 315, steps: 7, here: false });
  await settle(page);
  await page.locator('.poketch').screenshot({ path: `${SHOTS}/${project}-card-dusk.png` });
  // Drawn in the screen palette only, as the ROM apps are (poketch.rom.spec.ts: the greens, white and the backdrop).
  expect(await lcdColours()).toBeLessThanOrEqual(8);
  await page.screenshot({ path: `${SHOTS}/${project}-field-far.png` });

  // Walk up beside the stone (11,14): the region's camera and the needle pointing west, "it is here".
  for (const [dir, x, z] of [['left', 12, 17], ['up', 12, 14], ['left', 11, 14]] as const) {
    const t = await page.evaluate(([dir, x, z]) => {
      const g = window.openSinnohGame!;
      g.press(dir as 'up');
      const n = g.until({ kind: 'position', x: x as number, z: z as number }, 200);
      g.release(dir as 'up');
      g.until({ kind: 'idle' }, 200);
      return n;
    }, [dir, x, z] as const);
    expect(t, `reaches (${x}, ${z})`).not.toBeNull();
  }
  await page.evaluate(() => window.openSinnohGame!.advance(40));
  expect(await page.evaluate(() => window.openSinnohApp!.game.poketch()!.info)).toEqual({ target: 'DUSK STONE', bearing: 270, steps: 1, here: true });
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/${project}-field-at-stone.png` });
  await page.locator('.poketch').screenshot({ path: `${SHOTS}/${project}-card-at-stone.png` });

  // A tap on the face spins the needle (a panel touch, as the card's pointer gives the game).
  await page.evaluate(() => {
    const g = window.openSinnohGame!;
    g.touch(112, 92);
    g.advance(2);
    g.untouch();
    g.advance(6);
  });
  await settle(page);
  await page.locator('.poketch').screenshot({ path: `${SHOTS}/${project}-card-spin.png` });
  expect(await page.evaluate(() => window.openSinnohApp!.game.state.poketch.appState![`fogbound-valley:MIST_COMPASS`])).toMatchObject({ spin: expect.any(Number) });
  expect(errors).toEqual([]);
});
