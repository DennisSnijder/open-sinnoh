/**
 * Mods and saves in the app on the real ROM (OPENSINNOH_NDS_ROM; skipped without it): the bundled Fogbound Valley
 * expansion turned on over a save made without it keeps the save's progress (game save.ts `savePackChange`), the
 * choice is kept across a reload (`lantern-nds:mods`, mods-store.ts) and the save loads with it, and turning it off
 * while the save still stands in the valley is refused and leaves it on.
 */
import { expect, test, type Page } from '@playwright/test';
import { openData, saveSlot } from './save.ts';
import { seedHgssStandIn, seedRomImport } from './seed.ts';
import { appStrings } from './words.ts';

test.describe.configure({ mode: 'serial' });

const ROM = process.env.OPENSINNOH_NDS_ROM;
const MOD = 'fogbound-valley';
const NAME = 'The Fogbound Valley';

test.skip(!ROM, 'OPENSINNOH_NDS_ROM is not set');

let page: Page;
const errors: string[] = [];

/** A replay-bridge page: a fresh game edited by `edit` and loaded as an arrival, then run to an idle field. */
async function place(state: { zone: string; x: number; z: number; facing: string; money: number }): Promise<void> {
  const error = await page.evaluate(async (s) => {
    const game = window.openSinnohGame!;
    await game.reset(1);
    const next = game.snapshot().state;
    next.player = { zone: s.zone as never, x: s.x, z: s.z, y: 0, facing: s.facing as never };
    next.objects = [];
    next.follower = null;
    next.money = s.money;
    await game.load(JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: '2026-01-01T00:00:00.000Z', state: next }), 'arrival');
    for (let i = 0; i < 3000 && !window.openSinnohApp!.game.canSave(); i++) game.advance(1);
    return window.openSinnohApp!.game.canSave() ? null : 'the field never became idle';
  }, state);
  expect(error).toBeNull();
}

const loadOrder = () => page.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id));
const money = () => page.evaluate(() => window.openSinnohApp!.game.state.money);
const row = () => page.locator(`[data-setting="mod/${MOD}"] .options-value`);

/** Options > DATA, the expansion's row from `from` (ON/OFF), and the confirm dialog's YES. */
async function toggle(from: 'on' | 'off'): Promise<void> {
  const words = appStrings();
  await openData(page);
  await expect(row()).toHaveText(from === 'on' ? words.options.on : words.options.off, { timeout: 60_000 });
  await row().click();
  await page.evaluate(() => window.openSinnohGame!.advance(2));
  await expect(page.locator('[data-screen="options"]')).toContainText(from === 'on' ? words.options.modConfirmOff.slice(0, 20) : words.options.modConfirmOn.slice(0, 20));
  await page.locator('[data-tap="settings:answer:yes"]').click();
  await page.evaluate(() => window.openSinnohGame!.advance(2));
}

async function boot(): Promise<void> {
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
}

test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(240_000);
  const use = info.project.use;
  const context = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, hasTouch: use.hasTouch, isMobile: use.isMobile, deviceScaleFactor: use.deviceScaleFactor });
  // No vite full-reload mid-test (mods.rom.spec.ts): the page reloads only when the test says so.
  await context.routeWebSocket(/./, () => {});
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await seedRomImport(page);
  await seedHgssStandIn(page);
  await boot();
});

test.afterAll(async () => {
  await page?.context().close();
});

test('the expansion turned on over a save keeps its progress, stays on after a reload, and stays on while the save is in it', async () => {
  test.setTimeout(240_000);
  const words = appStrings();
  // A save made without the expansion, on Route 210 north with some money to recognise it by.
  expect(await loadOrder()).toEqual(['platinum', 'hgss']);
  await place({ zone: 'platinum:MAP_HEADER_ROUTE_210_NORTH', x: 548, z: 525, facing: 'left', money: 4321 });
  await saveSlot(page);

  // On: the game is rebuilt with it at that save (not a new game), and the result is a calm notice.
  await toggle('off');
  await expect(page.locator('.ui-notice.is-info').last()).toContainText(words.game.modToggled(true, NAME, words.game.backAtSave), { timeout: 60_000 });
  expect(await loadOrder()).toEqual(['platinum', 'hgss', MOD]);
  expect(await money()).toBe(4321);
  expect(await page.evaluate(() => window.openSinnohApp!.game.state.packs.map((p) => p.id))).toEqual(['platinum', 'hgss', MOD]);
  expect(await page.evaluate(() => localStorage.getItem('lantern-nds:mods'))).toBe(JSON.stringify([MOD]));

  // A reload opens the game with it, and the save (still the one made without it) loads.
  await boot();
  expect(await loadOrder()).toEqual(['platinum', 'hgss', MOD]);
  await page.evaluate(async () => {
    const json = await new Promise<string>((resolve, reject) => {
      const open = indexedDB.open('lantern-nds-saves');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const get = open.result.transaction('saves').objectStore('saves').get('main');
        get.onsuccess = () => (open.result.close(), resolve(get.result as string));
        get.onerror = () => reject(get.error);
      };
    });
    await window.openSinnohGame!.load(json);
  });
  expect(await money()).toBe(4321);

  // Saved in the valley, the save still uses the expansion: turning it off is refused, with where, and it stays on.
  await place({ zone: `${MOD}:FOGBOUND_VALLEY`, x: 16, z: 20, facing: 'up', money: 4321 });
  await saveSlot(page);
  await toggle('on');
  await expect(page.locator('[data-screen="options"] .options-desc.is-status')).toContainText(words.game.modKept(false, NAME, '').trim(), { timeout: 60_000 });
  await expect(page.locator('[data-screen="options"] .options-desc.is-status')).toContainText(words.saveErrors.usePlace);
  expect(await loadOrder()).toEqual(['platinum', 'hgss', MOD]);
  await expect(row()).toHaveText(words.options.on);
  expect(await page.evaluate(() => localStorage.getItem('lantern-nds:mods'))).toBe(JSON.stringify([MOD]));
  expect(errors).toEqual([]);
});
