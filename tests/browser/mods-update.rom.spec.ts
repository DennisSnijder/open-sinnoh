/**
 * An update for a player with everything on: the HeartGold ROM, every bundled mod, the followers and the HeartGold look
 * (OPENSINNOH_NDS_ROM and OPENSINNOH_HGSS_ROM; skipped without them). The browser holds what v0.36.0 and v0.35.1 left in
 * localStorage and the databases (the import rows, the save with those versions' packs); then this build starts on it.
 * Nothing that was on may be off without the player knowing why and what to do.
 */
import { expect, test, type Page } from '@playwright/test';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { fileChooser } from './engine.ts';
import { fastTitle, press } from './intro.ts';
import { saveSlot } from './save.ts';
import { seedHgssAddon, seedHgssStandIn, seedRomImport } from './seed.ts';
import { appStrings } from './words.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM || !process.env.OPENSINNOH_HGSS_ROM, 'OPENSINNOH_NDS_ROM or OPENSINNOH_HGSS_ROM is not set');
test.describe.configure({ timeout: 300_000 });

const SHOTS = process.env.OPENSINNOH_UPDATE_SHOTS ?? 'test-artifacts/mods-update';
const ALL = ['johto', 'aurora-isle', 'fogbound-valley'];
/** What two releases left: the versions of their packs and of their HeartGold import. */
const RELEASES = {
  'v0.36.0': { hgss: 'hgss-17', mods: { johto: '0.11.0', 'aurora-isle': '1.1.0', 'fogbound-valley': '0.5.1' } },
  'v0.35.1': { hgss: 'hgss-14', mods: { johto: '0.8.0', 'aurora-isle': '1.1.0', 'fogbound-valley': '0.5.1' } },
} as const;
/** Their device settings after the setup, with the followers and the HeartGold look on. */
const SETTINGS = {
  'lantern-nds:setup': '["reports","addon","textSpeed","visualStyle","menuStyle"]',
  'lantern-nds:error-reports': 'false',
  'lantern-nds:auto-quality': 'off',
  'lantern-nds:visual-style': 'cinematic',
  'lantern-nds:angled-camera': 'on',
  'lantern-nds:menu-style': 'modern',
  'lantern-nds:options': JSON.stringify({ textSpeed: 2, sound: 0, battleScene: 0, battleStyle: 0, buttonMode: 0, frame: 4, tradeEvolution: 0, followers: 0, followerStyle: 1, autoLowercase: 1, autoRun: 0, repelPrompt: 0, itemWheel: 0, followerTalk: 0, statView: 1, summaryRename: 1, dexNameSearch: 0, character: 1, spiritombVendors: 0, objective: 0 }),
};

const store = (page: Page, entries: Record<string, string>) =>
  page.evaluate((entries) => {
    for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
  }, entries);
const slots = (page: Page, write: Record<string, string> = {}): Promise<Record<string, SaveEnvelope>> =>
  page.evaluate(
    (write) =>
      new Promise((resolve, reject) => {
        const db = indexedDB.open('lantern-nds-saves', 1);
        db.onerror = () => reject(db.error);
        db.onsuccess = () => {
          const tx = db.result.transaction('saves', 'readwrite');
          const saves = tx.objectStore('saves');
          for (const [slot, json] of Object.entries(write)) saves.put(json, slot);
          const [keys, values] = [saves.getAllKeys(), saves.getAll()];
          tx.oncomplete = () => (db.result.close(), resolve(Object.fromEntries(keys.result.map((k, i) => [String(k), JSON.parse(values.result[i] as string) as SaveEnvelope]))));
        };
      }),
    write,
  );
/** The stored HeartGold import goes: `seedHgssStandIn` puts an older version's in its place. */
const dropHeartGold = (page: Page) =>
  page.evaluate(async () => {
    const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as typeof import('../../packages/app/src/store.ts');
    const db = await store.openDb();
    for (const m of await store.listImports(db)) if (m.addon) await store.deleteImport(db, m.key);
    db.close();
  });

/** The browser as release `from` left it, with the mods in `list` on: a save in Canalave made with all of them, with a badge of Johto. */
async function leftBy(page: Page, from: keyof typeof RELEASES, list: readonly string[]): Promise<void> {
  const release = RELEASES[from];
  await seedRomImport(page);
  await seedHgssAddon(page);
  await store(page, { ...SETTINGS, 'lantern-nds:mods': JSON.stringify(ALL) });
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
  await page.evaluate(async () => {
    const game = window.openSinnohGame!;
    const next = game.snapshot().state;
    next.player = { zone: 'platinum:MAP_HEADER_CANALAVE_CITY', x: 44, z: 751, y: 0, facing: 'right' } as never;
    next.objects = [];
    next.follower = null;
    await game.load(JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: '2026-01-01T00:00:00.000Z', state: next }), 'arrival');
    for (let i = 0; i < 3000 && !window.openSinnohApp!.game.canSave(); i++) game.advance(1);
  });
  await saveSlot(page);
  const save = (await slots(page)).main!;
  save.state.badges = ['platinum:BADGE_ID_COAL', 'platinum:BADGE_ID_FOREST', 'hgss:BADGE_ZEPHYR'] as never;
  for (const pack of save.state.packs) pack.version = (release.mods as Record<string, string>)[pack.id] ?? pack.version;
  await slots(page, { main: JSON.stringify(save) });
  await page.goto('/__opensinnoh/packs.json');
  if (release.hgss !== 'hgss-17') {
    await dropHeartGold(page);
    await seedHgssStandIn(page, release.hgss);
  }
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (/^lantern-nds:mods-|^opensinnoh:suspend/.test(key)) localStorage.removeItem(key);
  });
  await store(page, { 'lantern-nds:mods': JSON.stringify(list), 'lantern-nds:johto': 'on' });
  await fastTitle(page);
}

const status = (page: Page) => page.locator('.tm-status');
const question = (page: Page) => page.locator('.save-retry');
const on = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('lantern-nds:mods') ?? '[]') as string[]);
async function menu(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 120_000 });
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  await press(page, 'Enter');
  await expect.poll(() => page.evaluate(() => window.openSinnohTitle?.phase)).toBe('menu');
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
}
const inField = (page: Page) => page.waitForFunction(() => !window.openSinnohTitle && window.openSinnohApp?.game.canSave() === true, undefined, { timeout: 120_000 });
const loaded = (page: Page) => page.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id));
async function shot(page: Page, name: string): Promise<void> {
  await expect(page.locator('#splash')).toHaveCount(0);
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity));
  await page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png` });
}

test('from v0.36.0, which left Johto off beside Aurora Isle: Johto is on again at the first start, and CONTINUE asks nothing', async ({ page }) => {
  await leftBy(page, 'v0.36.0', ['aurora-isle', 'fogbound-valley']);
  await menu(page);
  await expect(status(page)).toHaveText('Johto is on again.');
  await shot(page, 'johto-on-again');
  expect(await on(page)).toEqual(['aurora-isle', 'fogbound-valley', 'johto']);
  await press(page, 'Enter');
  await inField(page);
  expect((await loaded(page)).sort()).toEqual([...ALL, 'hgss', 'platinum'].sort());
});

test('from v0.36.0, which left Aurora Isle off beside Johto: CONTINUE asks to turn it on, also from the place played on without it', async ({ page }) => {
  await leftBy(page, 'v0.36.0', ['johto', 'fogbound-valley']);
  const place = structuredClone((await slots(page)).main!);
  place.state.packs = place.state.packs.filter((p) => p.id !== 'aurora-isle');
  place.state.tick += 9000;
  await slots(page, { suspend: JSON.stringify({ ...place, savedAt: '2026-12-28T00:00:00.000Z' }) });
  await menu(page);
  await expect(status(page)).toHaveText('');
  await press(page, 'Enter');
  await expect(question(page)).toContainText('Turn on Aurora Isle?');
  await shot(page, 'aurora-isle-asked');
  await Promise.all([page.waitForEvent('load'), page.keyboard.press('Enter')]);
  await inField(page);
  expect(await on(page)).toEqual(ALL);
  expect(await loaded(page)).toEqual(expect.arrayContaining(ALL));
  expect(await page.evaluate(() => window.openSinnohApp!.game.state.tick)).toBeGreaterThanOrEqual(place.state.tick);
});

test('from v0.35.1, whose HeartGold import is too old: the title says what is off, with the way to add it, until HeartGold is back; then all is on as it was', async ({ page }) => {
  const words = appStrings();
  const needed = 'This version of OpenSinnoh needs your HeartGold or SoulSilver ROM once more. Off until you add it: Johto, The Fogbound Valley, most following Pokémon and your Johto look.';
  await leftBy(page, 'v0.35.1', ALL);
  for (let i = 0; i < 2; i++) {
    await menu(page);
    await expect(status(page).locator('.os-banner')).toHaveCount(1);
    await expect(status(page)).toContainText(needed);
    expect(await on(page)).toEqual(['aurora-isle']);
    // Platinum's badges only, as with Johto on.
    await expect(page.locator('.tm-continue dd').nth(2)).toHaveText('2');
  }
  await shot(page, 'heartgold-needed');
  for (const b of await status(page).getByRole('button').all()) {
    const { x, width } = (await b.boundingBox())!;
    expect(x + width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
  // The keyboard and the pad reach its buttons after the windows.
  const add = status(page).getByRole('button', { name: words.johto.add });
  for (let i = 0; i < 3; i++) await press(page, 'ArrowDown');
  await expect(add).toBeFocused();
  await shot(page, 'heartgold-needed-focus');
  const chooser = fileChooser(page);
  await press(page, 'Enter');
  await (await chooser).setFiles([]);
  // Johto's row stays, and says what it needs.
  await page.locator('.tm-options').click();
  const options = page.locator('[data-screen="options"]');
  await expect(async () => {
    await options.locator('[data-section="data"]').click({ timeout: 3000 });
    await expect(options.locator('[data-section="data"]')).toHaveAttribute('aria-selected', 'true', { timeout: 1500 });
  }).toPass();
  const row = options.locator('[data-setting="mod/johto"]');
  await expect(row).toContainText('Needs your HeartGold or SoulSilver ROM.');
  await row.locator('.options-label').click();
  await shot(page, 'johto-row');
  // The player adds the ROM.
  await seedHgssAddon(page);
  await menu(page);
  await expect(status(page)).toHaveText('Johto and The Fogbound Valley are on again.');
  await shot(page, 'mods-on-again');
  expect(await on(page)).toEqual(ALL);
  await press(page, 'Enter');
  await inField(page);
  expect(await page.evaluate(() => window.openSinnohApp!.game.state.modsOff)).toBeUndefined();
  await menu(page);
  await expect(status(page)).not.toContainText('again');
});

test('"Don\'t show again" ends the HeartGold notice for good; Johto still waits', async ({ page }) => {
  await leftBy(page, 'v0.35.1', ALL);
  await menu(page);
  await status(page).getByRole('button', { name: "Don't show again" }).click();
  await expect(status(page)).toHaveText('');
  expect(await page.evaluate(() => window.openSinnohTitle!.focused)).toBe('options');
  await menu(page);
  await expect(status(page)).toHaveText('');
  await seedHgssAddon(page);
  await menu(page);
  expect(await on(page)).toEqual(ALL);
});

test('from v0.36.0 after "Start without mods": nothing comes back by itself, and CONTINUE asks once', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'the list is the same on both');
  await leftBy(page, 'v0.36.0', []);
  await menu(page);
  await expect(status(page)).toHaveText('');
  expect(await on(page)).toEqual([]);
  await press(page, 'Enter');
  await expect(question(page)).toContainText('Your save was made with Aurora Isle and The Fogbound Valley, which are off now.');
  await shot(page, 'mods-asked');
  await question(page).getByRole('button', { name: 'Leave off' }).click();
  await inField(page);
  await menu(page);
  await press(page, 'Enter');
  await inField(page);
  expect(await on(page)).toEqual([]);
});
