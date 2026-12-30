/**
 * The kept HeartGold ROM without a ROM (packages/app/src/kept-rom.ts, convert-again.ts), at desktop and phone, with the
 * fixture pack as the player's game: a start after an update that changes HeartGold's importer converts it by itself and
 * opens the game; Platinum's comes first when both are due; one that was cut off, has no room or is damaged is said once and
 * the game plays; without a copy the start is as before; HeartGold's gives way to Platinum. The import worker is stood in
 * for, except where the kept ROM itself is read. The real conversion: kept-heartgold.rom.spec.ts.
 */
import { createHash } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { ADDON_VERSION, IMPORTER_VERSION } from '../../packages/app/src/importer.ts';
import type { ImportMeta } from '../../packages/app/src/store.ts';
import { HGSS_STAND_IN } from '../hgss-stand-in.ts';
import { crashImport, fakeImports, fakeImportWorker, fakeRom, importDone, importDoneAs, importProgress, importStarted, sendImport } from './fake-import.ts';
import { FIXTURE_SHA1, storeFixture } from './fixture-import.ts';
import { cartridge, keptInBrowser, putKept, test } from './kept.ts';

type Store = typeof import('../../packages/app/src/store.ts');
const MB = 1024 * 1024;
const ROM = cartridge('heartgold');
const ROM_SHA1 = createHash('sha1').update(ROM).digest('hex');
const SHOTS = 'test-artifacts/kept-heartgold';
const johto = (page: Page) => page.locator('#johto');
const start = (page: Page) => page.locator('#start-playing');
const tryAgain = (page: Page) => page.getByRole('button', { name: 'Try again' });
const played = (page: Page) => page.waitForFunction(() => window.openSinnohApp, undefined, { timeout: 30_000 });
const heartgold = { name: 'the kept ROM', addon: true };
const platinum = { name: 'the kept ROM', addon: false };

/** Stores an add-on import by importer `version`: the stand-in's manifest (for the fixture, not Platinum), no records. Returns its row. */
const storeAddon = (page: Page, version: string, sha1 = ROM_SHA1): Promise<ImportMeta> =>
  page.evaluate(
    async ({ sha1, version, json }) => {
      const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
      const db = await store.openDb();
      const key = store.importKey(sha1, version);
      const size = await store.putFiles(db, key, [['@pack-data.json', new TextEncoder().encode(json)]]);
      const meta = { key, romSha1: sha1, romName: 'Pokémon HeartGold', importerVersion: version, addon: 'hgss-followers' as const, ...size, importedAt: 'then' };
      await store.putMeta(db, meta);
      db.close();
      return meta;
    },
    { sha1, version, json: JSON.stringify({ ...HGSS_STAND_IN, manifest: { ...HGSS_STAND_IN.manifest, dependencies: {} } }) },
  );
const addons = (page: Page) =>
  page.evaluate(async () => {
    const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
    const db = await store.openDb();
    const found = (await store.listImports(db)).filter((m) => m.addon).map((m) => m.importerVersion);
    db.close();
    return found;
  });

/** A player with HeartGold after an update: a game by importer `game`, an older HeartGold import, and its ROM kept (`copy`: under this SHA-1). */
async function updated(page: Page, { game = IMPORTER_VERSION as string, copy = ROM_SHA1 as string | null } = {}): Promise<void> {
  await storeFixture(page, game);
  await storeAddon(page, 'hgss-1', copy ?? ROM_SHA1);
  // Its mods stay as they are: the fixture is no Platinum, and Johto would not open on it.
  await page.evaluate(() => localStorage.setItem('lantern-nds:johto', 'off'));
  if (copy !== null) await putKept(page, ROM, copy, 'heartgold');
}

/** The stood-in import `i` ends as a real one does: its import is stored. */
async function addonDone(page: Page, i: number): Promise<void> {
  await importStarted(page, i);
  await importDoneAs(page, i, await storeAddon(page, ADDON_VERSION));
}

const stubFree = (page: Page, free: number) =>
  page.addInitScript((free) => {
    StorageManager.prototype.estimate = async () => ({ usage: 1000, quota: 1000 + free });
  }, free);

test('an update converts it by itself, with its progress, and the game opens with HeartGold', async ({ page }, info) => {
  await updated(page);
  await fakeImportWorker(page);
  await page.goto('/');
  await importProgress(page, 0, 'world', 0.4);
  await expect(page.locator('#rom')).toContainText('Updating your game');
  await expect(johto(page)).toContainText('Pokémon HeartGold');
  await expect(johto(page)).toContainText('Building the world');
  await expect(johto(page)).toContainText('your save is safe. Keep this page open.');
  for (const id of ['#picker', '#start-playing', '#johto-offer']) await expect(page.locator(id)).toBeHidden();
  expect(await fakeImports(page)).toEqual([heartgold]);
  await page.screenshot({ path: `${SHOTS}/updating-${info.project.name}.png` });
  await addonDone(page, 0);
  await played(page);
  expect(await addons(page)).toEqual([ADDON_VERSION]);
  expect(await page.evaluate(() => localStorage.getItem('opensinnoh:converting-heartgold'))).toBeNull();
  expect(await keptInBrowser(page, 'heartgold')).not.toBeNull();
  // The next start has nothing to do.
  await page.reload();
  await played(page);
  expect(await fakeImports(page)).toEqual([]);
});

test('cut off, it is said once with the button, and the game plays without it from then on', async ({ page }, info) => {
  await updated(page);
  await fakeImportWorker(page);
  await page.goto('/');
  await importProgress(page, 0, 'world', 0.4);
  // The tab ends in the middle.
  await page.reload();
  await expect(johto(page)).toContainText('Your Johto ROM is not ready yet.');
  await expect(johto(page)).toContainText('OpenSinnoh still has your Johto ROM, so you do not need the file.');
  await expect(start(page)).not.toHaveAttribute('aria-disabled');
  expect(await fakeImports(page)).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/cut-off-${info.project.name}.png`, fullPage: true });

  // The browser ends the worker of another try.
  await tryAgain(page).click();
  await importProgress(page, 0, 'world', 0.4);
  await expect(start(page)).toBeHidden();
  await crashImport(page, 0, '');
  await expect(johto(page)).toContainText('Your device may have run out of memory.');
  await expect(johto(page)).toContainText('You can play without it for now');
  await start(page).click();
  await played(page);
  // No loop: neither the page nor a conversion comes up again.
  await page.reload();
  await played(page);
  expect(await fakeImports(page)).toEqual([]);
  expect(await keptInBrowser(page, 'heartgold')).not.toBeNull();
});

test('its button converts it after all', async ({ page }) => {
  await updated(page);
  await fakeImportWorker(page);
  await page.goto('/');
  await importStarted(page, 0);
  await page.reload();
  await tryAgain(page).click();
  await addonDone(page, 0);
  await played(page);
  expect(await addons(page)).toEqual([ADDON_VERSION]);
});

test("both games in one update: Platinum's first, then HeartGold's; cut off in between, only HeartGold's is left", async ({ page }, info) => {
  await updated(page, { game: 'platinum-1' });
  await putKept(page, cartridge('platinum'), FIXTURE_SHA1);
  await fakeImportWorker(page);
  await page.goto('/');
  await importProgress(page, 0, 'world', 0.4);
  await expect(johto(page)).toContainText('Waiting for Pokémon Platinum to finish.');
  await expect(start(page)).toBeHidden();
  await page.screenshot({ path: `${SHOTS}/both-${info.project.name}.png` });
  // The game cut off: HeartGold waits for it, and has lost no try.
  await page.reload();
  await expect(page.locator('#picker')).toBeVisible();
  await tryAgain(page).click();
  await importDone(page, 0);
  await importProgress(page, 1, 'world', 0.4);
  expect(await fakeImports(page)).toEqual([platinum, heartgold]);
  await expect(johto(page)).toContainText('Building the world');
  await storeFixture(page, IMPORTER_VERSION);
  await page.goto('/');
  await expect(johto(page)).toContainText('Your Johto ROM is not ready yet.');
  expect(await fakeImports(page)).toEqual([]);
});

test('without a copy the update asks for HeartGold as before, and the game opens', async ({ page }) => {
  await updated(page, { copy: null });
  await fakeImportWorker(page);
  await page.goto('/');
  await played(page);
  expect(await fakeImports(page)).toEqual([]);
});

test('Platinum needs its file and HeartGold is kept: it is converted after the file, not asked for', async ({ page }) => {
  await updated(page, { game: 'platinum-1' });
  await fakeImportWorker(page);
  await page.goto('/');
  await expect(page.locator('#rom-notice')).toContainText('This update needs your ROM again.');
  await expect(page.locator('#addon-input')).toBeHidden();
  await expect(johto(page)).toContainText('Waiting for Pokémon Platinum to finish.');
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await importDone(page, 0);
  await addonDone(page, 1);
  await expect(johto(page)).toContainText('Your Johto ROM is added');
  await expect(start(page)).not.toHaveAttribute('aria-disabled');
  expect(await fakeImports(page)).toEqual([{ name: 'platinum.nds', addon: false }, heartgold]);
});

test('no room for its conversion: said, and the game plays', async ({ page }) => {
  await updated(page);
  await fakeImportWorker(page);
  await stubFree(page, 100 * MB);
  await page.goto('/');
  await expect(johto(page)).toContainText('Not enough storage.');
  await expect(tryAgain(page)).toBeVisible();
  expect(await keptInBrowser(page, 'heartgold')).not.toBeNull();
  await start(page).click();
  await played(page);
});

test('a damaged copy is deleted and its file asked for, and the game plays', async ({ page }, info) => {
  await updated(page, { copy: 'a'.repeat(40) });
  await page.goto('/');
  await expect(johto(page)).toContainText('It is damaged, so OpenSinnoh deleted it. Add your Johto ROM file again.');
  await expect(tryAgain(page)).toHaveCount(0);
  await expect(page.locator('#addon-input')).toBeEnabled();
  expect(await keptInBrowser(page, 'heartgold')).toBeNull();
  await page.screenshot({ path: `${SHOTS}/damaged-${info.project.name}.png`, fullPage: true });
  await start(page).click();
  await played(page);
});

test("it gives its room to Platinum's conversion, and then its file is asked for", async ({ page }) => {
  await updated(page, { game: 'platinum-1' });
  await putKept(page, cartridge('platinum'), FIXTURE_SHA1);
  await fakeImportWorker(page);
  // Short by less than HeartGold's is long.
  await stubFree(page, 250 * MB - 50_000);
  await page.goto('/');
  await importProgress(page, 0, 'world', 0.4);
  expect([await keptInBrowser(page), await keptInBrowser(page, 'heartgold')]).toEqual([expect.anything(), null]);
  await importDone(page, 0);
  await expect(johto(page)).toContainText('This version of OpenSinnoh needs your HeartGold or SoulSilver ROM once more.');
  await expect(johto(page)).toContainText('Your Johto ROM could not be kept on this device');
  await expect(start(page)).not.toHaveAttribute('aria-disabled');
  expect(await fakeImports(page)).toEqual([platinum]);
});

test("a HeartGold ROM that is not kept is said in Johto's place, and the import counts", async ({ page }, info) => {
  await fakeImportWorker(page);
  await page.goto('/');
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await importDone(page, 0);
  await page.locator('#addon-input').setInputFiles(fakeRom('IPKE'));
  const meta = { key: 'k', romSha1: 'a'.repeat(40), romName: 'Pokémon HeartGold Version (USA)', importerVersion: ADDON_VERSION, addon: 'hgss-followers' as const, files: 1, bytes: 1, importedAt: new Date(0).toISOString() };
  await importStarted(page, 1);
  await expect(page.locator('#johto-not-kept')).toBeHidden();
  await sendImport(page, 1, { type: 'done', ms: 14_000, meta, notKept: 'no room' });
  await expect(johto(page)).toContainText('Your Johto ROM is added');
  await expect(page.locator('#johto-not-kept')).toHaveText('Your Johto ROM could not be kept on this device, so an update can ask for it again.');
  await expect(page.locator('#rom-not-kept')).toBeHidden();
  await page.screenshot({ path: `${SHOTS}/not-kept-${info.project.name}.png`, fullPage: true });
});
