/**
 * Johto J1 in the app (both ROMs: OPENSINNOH_NDS_ROM and OPENSINNOH_HGSS_ROM; docs/research/johto-expansion.md), on
 * desktop and phone: with the `hgss` add-on imported, Options › DATA lists Johto; turned on over a post-game save, the
 * Canalave sailor sails to New Bark (Platinum's boat scene), the town is drawn from the player's HeartGold ROM, and a
 * wild battle on Route 29 plays in Platinum's scene with Johto's music, at the band. Without the add-on, Options shows
 * no Johto row at all. Screenshots go to test-artifacts/johto (gitignored: ROM content, never commit).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { Registries } from '@opensinnoh/contracts';
import { loadGamePacks, runReplay } from '@opensinnoh/game';
import { pageDriver, waitForScene } from '../../packages/cli/src/browser.ts';
import { johtoPack, johtoSlice } from '../johto-rom.ts';
import { romSlice } from '../rom.ts';
import { openData } from './save.ts';
import { seedHgssAddon, seedRomImport } from './seed.ts';

test.describe.configure({ mode: 'serial' });
test.skip(!process.env.OPENSINNOH_NDS_ROM || !process.env.OPENSINNOH_HGSS_ROM, 'OPENSINNOH_NDS_ROM and OPENSINNOH_HGSS_ROM are needed');

const SHOTS = 'test-artifacts/johto';
const trip = readFileSync(join(import.meta.dirname, '../johto-replays/j1-trip.replay'), 'utf8');
/** j1-trip up to Route 29's first grass (the arrival, Elm's partner, the walk west), then a battle there by day. */
const REPLAY = `${trip.slice(0, trip.indexOf('# Route 29 by morning'))}+0 wild battle
until wild platinum:SPECIES_PIDGEY left right 6000
+0 screenshot route-29-battle
battle auto 9000
until idle
`;

let page: Page;
let registries: Registries;
const errors: string[] = [];

test.beforeAll(async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop' && info.project.name !== 'phone', 'desktop and phone');
  test.setTimeout(300_000);
  registries = loadGamePacks([romSlice().pack, johtoSlice(), johtoPack()]).registries;
  const use = info.project.use;
  const context = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, hasTouch: use.hasTouch, isMobile: use.isMobile, deviceScaleFactor: use.deviceScaleFactor });
  await context.routeWebSocket(/./, () => {});
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await seedRomImport(page);
  await seedHgssAddon(page);
  // Johto on, as Options › DATA leaves it.
  await page.evaluate(() => localStorage.setItem('lantern-nds:mods', JSON.stringify(['johto'])));
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
  expect(await page.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id))).toEqual(['platinum', 'hgss', 'johto']);
});

test.afterAll(async () => {
  await page?.context().close();
});

test('with the add-on, Options › DATA lists Johto, on', async () => {
  await openData(page);
  await expect(page.locator('[data-setting="mod/johto"]')).toHaveCount(1);
  await expect(page.locator('[data-setting="mod/johto"] .options-value')).not.toHaveText('');
  await page.keyboard.press('Escape');
});

test("the Canalave sailor, the boat to New Bark, and a battle on Route 29 in Platinum's scene with Johto's music", async () => {
  test.setTimeout(600_000);
  const result = await runReplay(pageDriver(page, SHOTS, test.info().project.name), REPLAY, {
    registries,
    name: 'johto.replay',
    seed: 1,
    repeat: false,
    async beforeLine(line) {
      if (line.action.type !== 'screenshot') return;
      // The battle is up: Platinum's scene (its backdrop of the same name), the band's level, Johto's battle music.
      const seen = await page.evaluate(() => {
        const app = window.openSinnohApp!;
        const b = app.game.battleSetup()!;
        const view = window.openSinnohGame!.battleView()!;
        return { background: b.background, enemy: view.battlers.filter((x) => x.side === 'enemy').map((x) => [x.species, x.level]), zone: app.game.state.player.zone };
      });
      expect(seen.zone).toBe('hgss:MAP_ROUTE_29');
      expect(seen.background).toBe('platinum:BACKGROUND_PLAIN');
      expect(seen.enemy[0]![1]).toBeGreaterThanOrEqual(40);
      await waitForScene(page);
    },
  });
  expect(result.error).toBeUndefined();
  expect(result.ok).toBe(true);
  expect(errors).toEqual([]);
});

test('without the add-on, Options › DATA shows no Johto row (the Fogbound Valley is there, muted)', async ({ browser }, info) => {
  test.setTimeout(300_000);
  const use = info.project.use;
  const context = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, hasTouch: use.hasTouch, isMobile: use.isMobile, deviceScaleFactor: use.deviceScaleFactor });
  await context.routeWebSocket(/./, () => {});
  const plain = await context.newPage();
  try {
    await seedRomImport(plain);
    await plain.goto('/?replay');
    await plain.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
    expect(await plain.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id))).toEqual(['platinum']);
    await openData(plain);
    await expect(plain.locator('[data-setting="mod/fogbound-valley"]')).toHaveCount(1);
    await expect(plain.locator('[data-setting="mod/johto"]')).toHaveCount(0);
    await expect(plain.locator('[data-screen="options"]')).not.toContainText('Johto');
  } finally {
    await context.close();
  }
});
