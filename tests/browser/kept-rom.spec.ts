/**
 * The kept ROM without a ROM (packages/app/src/kept-rom.ts, convert-again.ts), at desktop and phone: a start after an
 * update converts it by itself, once; one that was cut off, or that cannot be remembered, waits for the button; a full
 * device says so and tries at the next start; a damaged copy is deleted and the ROM page asks for the file; a file the
 * player picks takes its room; a ROM that is not kept is said once; an error report carries none of its bytes. The import
 * worker is stood in for, except where the kept ROM itself is read. The real conversion: kept-rom.rom.spec.ts.
 */
import { expect, test, type Page } from '@playwright/test';
import { IMPORTER_VERSION } from '../../packages/app/src/importer.ts';
import { crashImport, fakeImports, fakeImportWorker, fakeRom, importDone, importProgress, sendImport } from './fake-import.ts';
import { skipSetup } from './intro.ts';
import { cartridge, keepInBrowser, keptInBrowser } from './kept.ts';

type Store = typeof import('../../packages/app/src/store.ts');
const MB = 1024 * 1024;
const SAVE = '{"a save":1}';
const picker = (page: Page) => page.locator('#picker');
const importing = (page: Page) => page.locator('#importing');
const tryAgain = (page: Page) => page.getByRole('button', { name: 'Try again' });

/** A player after an update: the older importer's game, a save, and the ROM kept (`sha1`: as another ROM's, a damaged copy). */
async function updated(page: Page, image = cartridge('kept'), sha1?: string): Promise<void> {
  await skipSetup(page);
  const kept = await keepInBrowser(page, image, sha1);
  await page.evaluate(
    async ({ romSha1, SAVE }) => {
      const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
      const db = await store.openDb();
      const key = store.importKey(romSha1, 'platinum-1');
      await store.putFiles(db, key, [['@pack-data.json', new Uint8Array(10)]]);
      await store.putMeta(db, { key, romSha1, romName: 'Pokémon Platinum', importerVersion: 'platinum-1', files: 1, bytes: 10, importedAt: new Date().toISOString() });
      db.close();
      await new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('lantern-nds-saves', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('saves');
        open.onerror = () => reject(open.error!);
        open.onsuccess = () => {
          const tx = open.result.transaction('saves', 'readwrite');
          tx.objectStore('saves').put(SAVE, 'main');
          tx.oncomplete = () => (open.result.close(), resolve());
        };
      });
    },
    { romSha1: kept.sha1, SAVE },
  );
}

const save = (page: Page) =>
  page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('lantern-nds-saves');
        open.onerror = () => reject(open.error!);
        open.onsuccess = () => {
          const get = open.result.transaction('saves').objectStore('saves').get('main');
          get.onsuccess = () => (open.result.close(), resolve(get.result));
        };
      }),
  );

/** `estimate()` answers `free` bytes. */
const stubFree = (page: Page, free: number) =>
  page.addInitScript((free) => {
    StorageManager.prototype.estimate = async () => ({ usage: 1000, quota: 1000 + free });
  }, free);

test('an update converts the kept ROM by itself; cut off, it waits for the button', async ({ page }, info) => {
  await updated(page);
  await fakeImportWorker(page);
  await page.goto('/');
  await expect(importing(page)).toBeVisible();
  await expect(page.locator('#rom')).toContainText('Updating your game');
  await expect(importing(page)).toContainText('your save is safe');
  // Nothing to choose, answer or press.
  for (const id of ['#picker', '#johto', '#start-playing']) await expect(page.locator(id)).toBeHidden();
  await expect(page.locator('#wizard')).toHaveCount(0);
  await importProgress(page, 0, 'world', 0.4);
  expect(await fakeImports(page)).toEqual([{ name: 'the kept ROM', addon: false }]);
  await page.screenshot({ path: `test-artifacts/kept-rom/updating-${info.project.name}.png` });

  // The tab ends in the middle (a phone short of memory): the next start does not run into the same end by itself.
  for (let i = 0; i < 2; i++) {
    await page.reload();
    await expect(picker(page)).toBeVisible();
    await expect(page.locator('#rom-notice')).toContainText('OpenSinnoh still has your ROM, so you do not need the file');
    expect(await fakeImports(page)).toEqual([]);
  }
  await page.screenshot({ path: `test-artifacts/kept-rom/waits-${info.project.name}.png` });
  await tryAgain(page).click();
  await importProgress(page, 0, 'world', 0.4);
  await expect(page.locator('#rom')).toContainText('Updating your game');
  // The browser ends the worker: said, with the button again, and the file as the other way.
  await crashImport(page, 0, '');
  await expect(page.locator('#picker-error')).toContainText('Your device may have run out of memory. Close other tabs and apps, then try again.');
  await expect(page.locator('#johto')).toBeVisible();
  await expect(page.locator('#rom-notice')).toBeHidden();
  await tryAgain(page).click();
  await importProgress(page, 1, 'world', 0.4);
  expect(await keptInBrowser(page)).not.toBeNull();
  expect(await save(page)).toBe(SAVE);
});

test('a browser that does not remember the try never starts one by itself', async ({ page }) => {
  await updated(page);
  await fakeImportWorker(page);
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k === 'opensinnoh:converting') throw new DOMException('refused', 'QuotaExceededError');
      set.call(this, k, v);
    };
  });
  await page.goto('/');
  await expect(tryAgain(page)).toBeVisible();
  expect(await fakeImports(page)).toEqual([]);
});

test('no room for the conversion: said, and tried again at the next start', async ({ page }) => {
  await updated(page);
  await fakeImportWorker(page);
  await stubFree(page, 100 * MB);
  await page.goto('/');
  await expect(page.locator('#picker-error')).toContainText('Not enough storage');
  await expect(tryAgain(page)).toBeVisible();
  expect(await fakeImports(page)).toEqual([]);
  // The ROM the conversion needs is not what gives way.
  expect(await keptInBrowser(page)).not.toBeNull();
  await stubFree(page, 4000 * MB);
  await page.reload();
  await importProgress(page, 0, 'world', 0.4);
  await expect(importing(page)).toBeVisible();
});

test('a damaged copy is not converted: it is deleted, and the page asks for the file', async ({ page }) => {
  await updated(page, cartridge('damaged'), 'a'.repeat(40));
  await page.goto('/');
  await expect(page.locator('#picker-error')).toContainText('It is damaged, so OpenSinnoh deleted it. Your save is safe.');
  await expect(tryAgain(page)).toHaveCount(0);
  await expect(page.locator('#rom-input')).toBeEnabled();
  expect(await keptInBrowser(page)).toBeNull();
  expect(await save(page)).toBe(SAVE);
});

test("the kept ROM gives its room to a file the player picks", async ({ page }) => {
  await keepInBrowser(page, cartridge('kept'));
  await fakeImportWorker(page);
  // Short by less than the kept ROM is long.
  await stubFree(page, 250 * MB - 50_000);
  await page.goto('/?reimport');
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await importProgress(page, 0, 'world', 0.4);
  expect(await keptInBrowser(page)).toBeNull();
});

test('a ROM that is not kept is said beside the import, which counts', async ({ page }, info) => {
  await fakeImportWorker(page);
  await skipSetup(page);
  await page.goto('/');
  await expect(picker(page)).toContainText('OpenSinnoh keeps your Platinum ROM on this device');
  await page.screenshot({ path: `test-artifacts/kept-rom/rom-page-${info.project.name}.png` });
  await page.locator('#rom-input').setInputFiles(fakeRom());
  const note = page.locator('#rom-not-kept');
  await importProgress(page, 0, 'world', 0.4);
  await expect(note).toBeHidden();
  const meta = { key: 'k', romSha1: 'b'.repeat(40), romName: 'Pokémon Platinum Version (USA)', importerVersion: IMPORTER_VERSION, files: 1, bytes: 1, importedAt: new Date(0).toISOString() };
  await sendImport(page, 0, { type: 'done', ms: 14_000, meta, notKept: 'no room' });
  await expect(note).toHaveText('Your Platinum ROM could not be kept on this device, so an update can ask for it again.');
  await expect(page.locator('#start-playing')).not.toHaveAttribute('aria-disabled');
  await page.screenshot({ path: `test-artifacts/kept-rom/not-kept-${info.project.name}.png` });
});

test('an update that needs HeartGold too asks for it while Platinum converts, and waits for Start playing', async ({ page }) => {
  await updated(page);
  await page.evaluate(async () => {
    const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
    const db = await store.openDb();
    await store.putMeta(db, { key: 'hg', romSha1: 'c'.repeat(40), romName: 'HeartGold', importerVersion: 'hgss-1', addon: 'hgss-followers', files: 0, bytes: 0, importedAt: new Date().toISOString() });
    db.close();
  });
  await fakeImportWorker(page);
  await page.goto('/');
  await expect(importing(page)).toBeVisible();
  await expect(page.locator('#johto')).toBeVisible();
  await importDone(page, 0);
  await expect(page.locator('#start-playing')).toBeVisible();
  await expect(page.locator('#start-playing')).not.toHaveAttribute('aria-disabled');
});

test('an error report of a failed conversion has none of the ROM in it', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'the report path does not depend on the viewport');
  const TEXT = 'KEPTROMBYTES';
  const reports: string[] = [];
  page.on('request', (r) => /\/api\/1\/envelope\//.test(r.url()) && reports.push(r.postData() ?? ''));
  await page.route(/\/api\/1\/envelope\//, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  // A whole copy of a cartridge that is no game: it passes the check of its SHA-1, and the importer throws.
  await updated(page, cartridge(TEXT));
  const url = new URL(info.project.use.baseURL!);
  await page.addInitScript((dsn) => {
    (window as { openSinnohTestDsn?: string }).openSinnohTestDsn = dsn;
    localStorage.setItem('lantern-nds:error-reports', 'true');
  }, `${url.protocol}//public@${url.host}/1`);
  await page.goto('/');
  await expect(page.locator('#picker-error')).toContainText('Something went wrong while the game was converted');
  await expect.poll(() => reports.length, { timeout: 20_000 }).toBe(1);
  // As text, and as base64 at each of its three offsets.
  const encoded = [0, 1, 2].map((n) => Buffer.from(TEXT.repeat(3)).subarray(n).toString('base64').slice(0, 16));
  for (const bytes of [TEXT, ...encoded]) expect(reports[0]).not.toContain(bytes);
  expect(reports[0]!.length).toBeLessThan(200_000);
});
