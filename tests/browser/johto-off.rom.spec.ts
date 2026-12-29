/**
 * Johto and a save that stands in it (both ROMs: OPENSINNOH_NDS_ROM and OPENSINNOH_HGSS_ROM): Options
 * keeps Johto on and says where the save is; with Johto off at the start CONTINUE does not open it, says so and changes
 * nothing; with Johto on again it goes on there. And Johto turned on over a save on Canalave's dock: the sailor is there.
 * Screenshots go to test-artifacts/johto-off (gitignored: ROM content, never commit).
 */
import { expect, test, type Page } from '@playwright/test';
import { fastTitle, press, skipSetup } from './intro.ts';
import { openData, saveSlot } from './save.ts';
import { seedHgssAddon, seedRomImport } from './seed.ts';
import { appStrings } from './words.ts';

const SHOTS = process.env.OPENSINNOH_JOHTO_OFF_SHOTS ?? 'test-artifacts/johto-off';
test.skip(!process.env.OPENSINNOH_NDS_ROM || !process.env.OPENSINNOH_HGSS_ROM, 'OPENSINNOH_NDS_ROM and OPENSINNOH_HGSS_ROM are needed');
test.describe.configure({ mode: 'serial', timeout: 300_000 });

let page: Page;
test.beforeAll(async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop' && info.project.name !== 'phone', 'desktop and phone');
  test.setTimeout(300_000);
  const use = info.project.use;
  const context = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, hasTouch: use.hasTouch, isMobile: use.isMobile, deviceScaleFactor: use.deviceScaleFactor });
  await context.routeWebSocket(/./, () => {});
  page = await context.newPage();
  await skipSetup(page);
  await fastTitle(page);
  await seedRomImport(page);
  await seedHgssAddon(page);
});
test.afterAll(async () => {
  await page?.context().close();
});

const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${test.info().project.name}-${name}.png` });
const loadOrder = () => page.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id));
const zone = () => page.evaluate(() => window.openSinnohApp!.game.state.player.zone);
/** Which mods the next start has, as Options leaves it. */
const johto = (on: boolean) => page.evaluate((on) => (localStorage.setItem('lantern-nds:johto', on ? 'on' : 'off'), localStorage.setItem('lantern-nds:mods', on ? '["johto"]' : '[]')), on);
async function bridge(): Promise<void> {
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
}
/** A finished game that stands there, saved. */
async function savedAt(at: { zone: string; x: number; z: number; y: number; facing: string }): Promise<void> {
  await page.evaluate(async (at) => {
    const game = window.openSinnohGame!;
    await game.reset(1);
    const next = game.snapshot().state;
    Object.assign(next, { player: at, objects: [], follower: null });
    next.flags['platinum:FLAG_GAME_COMPLETED' as never] = true as never;
    await game.load(JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: '2026-01-01T00:00:00.000Z', state: next }), 'arrival');
    for (let i = 0; i < 3000 && !window.openSinnohApp!.game.canSave(); i++) game.advance(1);
  }, at);
  await saveSlot(page);
}
const stored = () =>
  page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const db = indexedDB.open('lantern-nds-saves');
        db.onerror = () => reject(db.error);
        db.onsuccess = () => {
          const get = db.result.transaction('saves').objectStore('saves').get('main');
          get.onsuccess = () => (db.result.close(), resolve(get.result as string));
        };
      }),
  );
/** Options › Data, Johto's row, YES. */
async function flip(): Promise<void> {
  await page.locator('[data-setting="mod/johto"] .options-value').click();
  await page.evaluate(() => window.openSinnohGame!.advance(2));
  await page.locator('[data-tap="settings:answer:yes"]').click();
  await page.evaluate(() => window.openSinnohGame!.advance(2));
}
/** The title's menu, then CONTINUE. */
async function continues(): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 120_000 });
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  await press(page, 'Enter');
  await expect.poll(() => page.evaluate(() => window.openSinnohTitle?.phase)).toBe('menu');
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  await press(page, 'Enter');
}

test('a save in Olivine City keeps Johto on; with Johto off CONTINUE does not open it, and with Johto on it goes on', async () => {
  const words = appStrings();
  await johto(true);
  await bridge();
  await savedAt({ zone: 'hgss:MAP_OLIVINE_POKECENTER_1F', x: 8, z: 14, y: 0, facing: 'up' });
  const save = await stored();
  // The map's name, in the game's language.
  const place = await page.evaluate(() => window.openSinnohApp!.game.registries.zones.get('hgss:MAP_OLIVINE_POKECENTER_1F')!.name);
  await openData(page);
  await flip();
  await expect(page.locator('[data-screen="options"] .options-desc.is-status')).toContainText(words.game.modKept(false, 'Johto', words.johtoSave.turnOff(place)), { timeout: 60_000 });
  // The desktop's box writes it out letter by letter, after the whole text for a screen reader.
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-screen="options"] .options-desc.is-status')?.lastChild?.textContent), { timeout: 30_000 }).toContain(words.johtoSave.turnOff(place));
  await shot('stays-on');
  expect(await loadOrder()).toEqual(['platinum', 'hgss', 'johto']);

  await johto(false);
  await continues();
  await expect(page.locator('.tm-status')).toHaveText(words.johtoSave.saved(place), { timeout: 60_000 });
  await expect(page.locator('#splash')).toHaveCount(0);
  await shot('continue-refused');
  expect(await page.evaluate(() => window.openSinnohTitle?.phase)).toBe('menu');
  expect(await stored()).toBe(save);

  await johto(true);
  await continues();
  await page.waitForFunction(() => !window.openSinnohTitle && window.openSinnohApp?.game.canSave() === true, undefined, { timeout: 60_000 });
  expect(await zone()).toBe('hgss:MAP_OLIVINE_POKECENTER_1F');
});

test("Johto turned on over a save on Canalave's dock: the sailor is there at once", async () => {
  await johto(false);
  await bridge();
  expect(await loadOrder()).toEqual(['platinum', 'hgss']);
  await savedAt({ zone: 'platinum:MAP_HEADER_CANALAVE_CITY', x: 44, z: 750, y: 16, facing: 'right' });
  await openData(page);
  await flip();
  await expect.poll(loadOrder, { timeout: 60_000 }).toEqual(['platinum', 'hgss', 'johto']);
  await page.evaluate(() => window.openSinnohGame!.advance(60));
  expect(await page.evaluate(() => window.openSinnohApp!.game.state.objects.some((o) => o.localId === 160))).toBe(true);
  await shot('dock');
});
