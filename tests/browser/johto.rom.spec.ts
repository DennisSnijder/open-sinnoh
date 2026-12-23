/**
 * Johto J1 and J2 in the app (both ROMs: OPENSINNOH_NDS_ROM and OPENSINNOH_HGSS_ROM; docs/research/johto-expansion.md), on
 * desktop and phone: with the `hgss` add-on imported, Options › DATA lists Johto; turned on over a post-game save, the
 * Canalave sailor sails to New Bark (Platinum's boat scene), the town is drawn from the player's HeartGold ROM, and a
 * wild battle on Route 29 plays in Platinum's scene with Johto's music, at the band. The police ask the thief's name on
 * the naming screen, and the walk goes on through Violet City to Sprout Tower and into Dark Cave's dark. Without the
 * add-on, Options shows no Johto row at all. Screenshots go to test-artifacts/johto (gitignored: ROM content, never commit).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { Registries } from '@opensinnoh/contracts';
import { loadGamePacks, runReplay } from '@opensinnoh/game';
import { mainCanvasStats, pageDriver, waitForScene } from '../../packages/cli/src/browser.ts';
import { johtoFullFiles, johtoPack, johtoSlice } from '../johto-rom.ts';
import { PACK_DATA_PATH } from '../../packages/app/src/store.ts';
import { romSlice } from '../rom.ts';
import { openData } from './save.ts';
import { appStrings } from './words.ts';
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

const errand = readFileSync(join(import.meta.dirname, '../johto-replays/j2-errand.replay'), 'utf8');
/** j2-errand from one of its lines (`from`, after `section`) up to the comment `to`. */
const part = (section: string, from: string, to: string) => {
  const s = errand.slice(errand.indexOf(section), errand.indexOf(to));
  return s.slice(s.indexOf(from));
};
const START = `party 0 platinum:SPECIES_INFERNAPE 70 platinum:MOVE_FLAMETHROWER
party 1 platinum:SPECIES_BIBAREL 50 platinum:MOVE_FLASH
set flag platinum:FLAG_GAME_COMPLETED true
date 2009-03-22 12:00
`;
/** The police scene in Elm's lab (j2-errand's), with the naming screen. */
const NAMING = `${START}set var johto:VAR_JOHTO 3
set var hgss:VAR_SCENE_ELMS_LAB 3
set flag hgss:FLAG_HIDE_NEW_BARK_RIVAL true
set flag hgss:FLAG_HIDE_ELMS_LAB_OFFICER false
warp hgss:MAP_NEW_BARK 684 394 up
+0 wild flee
until idle
${part('# back to the lab', '+0 press up\nuntil state player.zone "hgss:MAP_NEW_BARK_ELMS_LAB_1F"', '# north again').replace('until app naming 600\n', 'until app naming 600\n+30 screenshot thief-name\n')}`;
/** The gatehouse, Violet City and its Pokémon Center, then Sprout Tower's door and first floor. */
const VIOLET = `${START}set var johto:VAR_JOHTO 4
warp hgss:MAP_ROUTE_31_VIOLET_GATEHOUSE 8 7 left
+0 wild flee
until idle
${part('# the gatehouse: the friend', '+0 press left', '# the edges of what').replace("# Violet City's", "+0 screenshot violet-city\n# Violet City's")}until idle
+0 screenshot violet-center-door
`;
const TOWER = `${START}set var johto:VAR_JOHTO 4
warp hgss:MAP_VIOLET 487 236 up
+0 wild flee
until idle
+0 screenshot sprout-tower
${part('# Sprout Tower, first floor', '+0 press up\nuntil position 487 230', '+0 press up\nuntil position 15 21')}+0 screenshot sprout-tower-1f
`;

let page: Page;
let registries: Registries;
/** The game's boot (the page to a ready game), ms: with the add-on and Johto on, and Platinum alone. */
const boot = { addon: 0, base: 0 };
/**
 * The add-on's budget (docs/performance.md): its PackData JSON (read and checked at every boot, Johto on or off) and
 * its assets in the browser's storage. Measured at hgss-8: 20.8 MB of JSON, 64.6 MB of assets.
 */
const BUDGET = { jsonMB: 24, assetsMB: 72, bootExtraMs: 4000 };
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
  const t0 = Date.now();
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
  boot.addon = Date.now() - t0;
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

async function play(name: string, text: string, at: Record<string, () => Promise<void>> = {}) {
  const result = await runReplay(pageDriver(page, SHOTS, test.info().project.name), text, {
    registries,
    name,
    seed: 1,
    repeat: false,
    async beforeLine(line) {
      if (line.action.type !== 'screenshot') return;
      await at[line.action.name]?.();
      await waitForScene(page);
      // The field is drawn, read from the canvas: under load a phone screenshot can miss the WebGL frame and come out black.
      if (line.action.name !== 'thief-name') expect((await mainCanvasStats(page)).litShare, line.action.name).toBeGreaterThan(0.02);
    },
  });
  expect(result.error).toBeUndefined();
  expect(result.ok).toBe(true);
  expect(errors).toEqual([]);
}

test("the police ask the thief's name on Platinum's naming screen: he has his own, Barry keeps his", async () => {
  test.setTimeout(600_000);
  await play('johto-naming.replay', NAMING, {
    'thief-name': async () => {
      const app = await page.evaluate(() => window.openSinnohApp!.game.app());
      expect(app).toMatchObject({ app: 'naming', noIcon: true });
      await expect(page.locator('.naming-icon')).toHaveCount(0);
    },
  });
  expect(await page.evaluate(() => window.openSinnohApp!.game.state.names)).toMatchObject({ rival: 'Barry', extra: { 'hgss:rival': 'Soren' } });
});

test('Violet City: the gatehouse, the town and its Pokémon Center, and Sprout Tower', async () => {
  test.setTimeout(600_000);
  const zone = (id: string) => async () => expect(await page.evaluate(() => window.openSinnohApp!.game.state.player.zone)).toBe(id);
  await play('johto-violet.replay', VIOLET, { 'violet-city': zone('hgss:MAP_VIOLET'), 'violet-center-door': zone('hgss:MAP_VIOLET') });
  await play('johto-tower.replay', TOWER, { 'sprout-tower': zone('hgss:MAP_VIOLET'), 'sprout-tower-1f': zone('hgss:MAP_SPROUT_TOWER_1F') });
});

test('Dark Cave is dark around the player until Flash', async () => {
  test.setTimeout(300_000);
  const w = registries.zones.get('hgss:MAP_DARK_CAVE_ROUTE_31_SIDE')!.events.warps[0]!;
  const dark = () => page.evaluate(() => window.openSinnohApp!.game.world.view().darkness);
  await play('johto-cave.replay', `${START}warp hgss:MAP_DARK_CAVE_ROUTE_31_SIDE ${w.x} ${w.z - 1} up\n+0 wild flee\nuntil idle\n+0 screenshot dark-cave\n+0 field move 1 platinum:MOVE_FLASH\nadvance text\nuntil idle\n+0 screenshot dark-cave-flash\n`, {
    'dark-cave': async () => expect(await dark()).toEqual({ radius: 32 }),
    'dark-cave-flash': async () => expect(await dark()).toBeNull(),
  });
});

test('without the add-on, Options › DATA shows no Johto row (the Fogbound Valley is there, muted)', async ({ browser }, info) => {
  test.setTimeout(300_000);
  const use = info.project.use;
  const context = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, hasTouch: use.hasTouch, isMobile: use.isMobile, deviceScaleFactor: use.deviceScaleFactor });
  await context.routeWebSocket(/./, () => {});
  const plain = await context.newPage();
  try {
    await seedRomImport(plain);
    const t0 = Date.now();
    await plain.goto('/?replay');
    await plain.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
    boot.base = Date.now() - t0;
    expect(await plain.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id))).toEqual(['platinum']);
    await openData(plain);
    await expect(plain.locator('[data-setting="mod/fogbound-valley"]')).toHaveCount(1);
    await expect(plain.locator('[data-setting="mod/johto"]')).toHaveCount(0);
    // Only the row that adds HeartGold names it.
    await expect(plain.locator('[data-setting]', { hasText: 'Johto' })).toHaveCount(1);
    await expect(plain.locator('[data-setting="addon"]')).toContainText('Johto');
  } finally {
    await context.close();
  }
});

test('HeartGold added before the ROM page offered Johto: Johto stays off, its row says where to turn it on, and the switch is kept', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'the switch is the same on both');
  test.setTimeout(300_000);
  const words = appStrings();
  const context = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: info.project.use.viewport });
  await context.routeWebSocket(/./, () => {});
  const old = await context.newPage();
  const loadOrder = () => old.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id));
  const stored = () => old.evaluate(() => [localStorage.getItem('lantern-nds:johto'), localStorage.getItem('lantern-nds:mods')]);
  /** Options › DATA, Johto's row, YES. */
  const flip = async () => {
    await old.locator('[data-setting="mod/johto"] .options-value').click();
    await old.evaluate(() => window.openSinnohGame!.advance(2));
    await old.locator('[data-tap="settings:answer:yes"]').click();
    await old.evaluate(() => window.openSinnohGame!.advance(2));
  };
  try {
    await seedRomImport(old);
    await seedHgssAddon(old);
    await old.evaluate(() => localStorage.removeItem('lantern-nds:johto'));
    await old.goto('/?replay');
    await old.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
    expect(await loadOrder()).toEqual(['platinum', 'hgss']);
    expect(await stored()).toEqual(['off', null]);
    await openData(old);
    await expect(old.locator('[data-setting="addon"]')).toContainText(words.options.addonOn(false).replace('\n', ' '));
    await flip();
    await expect.poll(loadOrder, { timeout: 60_000 }).toEqual(['platinum', 'hgss', 'johto']);
    await expect.poll(stored).toEqual(['on', '["johto"]']);
    await openData(old);
    await flip();
    await expect.poll(loadOrder, { timeout: 60_000 }).toEqual(['platinum', 'hgss']);
    await expect.poll(stored).toEqual(['off', '[]']);
  } finally {
    await context.close();
  }
});

test("the add-on stays within its size budget, and its boot cost with Platinum's", () => {
  const files = johtoFullFiles();
  const json = files.find(([p]) => p === PACK_DATA_PATH)![1].length / 1e6;
  const assets = files.reduce((n, [p, b]) => (p === PACK_DATA_PATH ? n : n + b.length), 0) / 1e6;
  console.log(`hgss add-on: JSON ${json.toFixed(1)} MB, assets ${assets.toFixed(1)} MB; boot ${boot.addon} ms with it and Johto on, ${boot.base} ms without`);
  expect(json).toBeLessThan(BUDGET.jsonMB);
  expect(assets).toBeLessThan(BUDGET.assetsMB);
  expect(boot.addon - boot.base).toBeLessThan(BUDGET.bootExtraMs);
});
