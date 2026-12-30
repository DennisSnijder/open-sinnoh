/**
 * The kept ROM with the real import (OPENSINNOH_NDS_ROM; skipped without it): a ROM imported from its file is kept, and an
 * update converts it by itself to the very same game, up to the title, with the save as it was; so does a start that finds
 * a file of the game gone; Options › Data says how large it is and deletes it; a browser without the room for it imports all the same. Prints times and sizes.
 */
import { expect, type Page } from '@playwright/test';
import { inWebKit } from './engine.ts';
import { fastTitle, skipSetup } from './intro.ts';
import { keptInBrowser, test } from './kept.ts';
import { romSha1 } from '../rom.ts';
import { appStrings, pageStrings } from './words.ts';

const ROM = process.env.OPENSINNOH_NDS_ROM;
test.skip(!ROM, 'OPENSINNOH_NDS_ROM is not set');
test.describe.configure({ mode: 'serial' });

type Store = typeof import('../../packages/app/src/store.ts');
const SAVE = '{"a save":1}';
const board = (page: Page) => page.locator('[data-screen="options"]');

/** The stored game: its row, and one digest over every file's path and bytes. */
const stored = (page: Page) =>
  page.evaluate(async () => {
    const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
    const db = await store.openDb();
    const meta = (await store.listImports(db))[0]!;
    const hex = async (bytes: BufferSource) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const range = IDBKeyRange.bound([meta.key], [meta.key, []]);
    const files = db.transaction('files').objectStore('files');
    const keys = await store.done(files.getAllKeys(range));
    let all = '';
    for (const key of keys) {
      const value: unknown = await store.done(db.transaction('files').objectStore('files').get(key));
      all += `${(key as string[])[1]}:${await hex(value instanceof Blob ? await value.arrayBuffer() : (value as BufferSource))}\n`;
    }
    db.close();
    return { meta, files: keys.length, digest: await hex(new TextEncoder().encode(all)) };
  });

/** Picks the ROM file on the ROM page and waits for the end of the import. */
async function importFile(page: Page): Promise<number> {
  // `preview`: a build we have not opened to players yet is imported all the same.
  await page.goto('/?preview');
  const t0 = Date.now();
  await page.locator('#rom-input').setInputFiles(ROM!);
  await expect(page.locator('#start-playing')).not.toHaveAttribute('aria-disabled', { timeout: 300_000 });
  return Date.now() - t0;
}

/** The slot this spec fills: another base pack's, so the title does not read it. */
const SLOT = 'other:main';
const storedSave = (page: Page) =>
  page.evaluate(
    (slot) =>
      new Promise<unknown>((resolve, reject) => {
        const open = indexedDB.open('lantern-nds-saves');
        open.onerror = () => reject(open.error!);
        open.onsuccess = () => {
          const get = open.result.transaction('saves').objectStore('saves').get(slot);
          get.onsuccess = () => (open.result.close(), resolve(get.result));
        };
      }),
    SLOT,
  );

const usage = (page: Page) => page.evaluate(async () => (await navigator.storage.estimate()).usage ?? 0);

test('an update, and a game with a file gone, convert the kept ROM to the same game by themselves; Options › Data deletes it', async ({ page }, info) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await skipSetup(page);
  await fastTitle(page);
  const fromFile = await importFile(page);
  await expect(page.locator('#rom-not-kept')).toBeHidden();
  const kept = await keptInBrowser(page);
  expect(kept?.sha1).toBe(romSha1());
  const first = await stored(page);
  console.log(`import from the file: ${fromFile} ms; kept ROM ${kept!.bytes} bytes; import ${first.meta.bytes} bytes in ${first.files} files; storage used ${await usage(page)}`);

  // As after an update that bumped IMPORTER_VERSION, with a save.
  await page.goto('/__opensinnoh/packs.json');
  await page.evaluate(
    async ({ meta, SAVE, SLOT }) => {
      const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
      const db = await store.openDb();
      await store.putMeta(db, { ...meta, importerVersion: 'platinum-0' });
      db.close();
      await new Promise<void>((resolve) => {
        const open = indexedDB.open('lantern-nds-saves', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('saves');
        open.onsuccess = () => {
          const tx = open.result.transaction('saves', 'readwrite');
          tx.objectStore('saves').put(SAVE, SLOT);
          tx.oncomplete = () => (open.result.close(), resolve());
        };
      });
    },
    { meta: first.meta, SAVE, SLOT },
  );
  await page.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => {
      new MutationObserver(() => {
        const p = document.getElementById('picker');
        if (p && p.getClientRects().length) sessionStorage.setItem('picker-shown', '1');
      }).observe(document.body, { subtree: true, childList: true, attributes: true });
    });
  });
  const t0 = Date.now();
  await page.goto('/');
  await expect(page.locator('#importing')).toBeVisible();
  await expect(page.locator('#rom')).toContainText(appStrings().rom.updating);
  // The title comes up by itself: no picker, no button.
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 300_000 });
  console.log(`conversion of the kept ROM, to the title: ${Date.now() - t0} ms; storage used ${await usage(page)}`);
  expect(await page.evaluate(() => sessionStorage.getItem('picker-shown'))).toBeNull();
  const second = await stored(page);
  expect({ files: second.files, digest: second.digest }).toEqual({ files: first.files, digest: first.digest });
  expect(second.meta.importedAt).not.toBe(first.meta.importedAt);
  expect(await keptInBrowser(page)).toEqual(kept);
  expect(await storedSave(page)).toBe(SAVE);

  // The browser lost a file of the game: the next start makes it whole again, the same way.
  await page.goto('/__opensinnoh/packs.json');
  await page.evaluate(async (key) => {
    const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
    const db = await store.openDb();
    const files = db.transaction('files', 'readwrite').objectStore('files');
    const [lost] = (await store.done(files.getAllKeys(IDBKeyRange.bound([key], [key, []]), 100))).slice(-1);
    await store.done(files.delete(lost!));
    db.close();
  }, second.meta.key);
  await page.goto('/');
  await expect(page.locator('#importing')).toBeVisible();
  await expect(page.locator('#rom')).toContainText(appStrings().rom.repairing);
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 300_000 });
  expect(await page.evaluate(() => sessionStorage.getItem('picker-shown'))).toBeNull();
  const repaired = await stored(page);
  expect({ files: repaired.files, digest: repaired.digest }).toEqual({ files: first.files, digest: first.digest });
  expect(await storedSave(page)).toBe(SAVE);

  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 60_000 });
  await page.locator('#title').click();
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu');
  await page.locator('.tm-options').click();
  await board(page).locator('[role="tab"][data-section="data"]').click();
  const row = board(page).locator('[data-setting="keptRom"]');
  await expect(row).toContainText(`${(kept!.bytes / 1048576).toFixed(1)} MB`);
  await row.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-artifacts/kept-rom/options-${info.project.name}.png` });
  await row.locator('.options-value').click();
  await board(page).locator('[data-tap="settings:answer:yes"]').click();
  await expect(row.locator('.options-value')).toHaveAttribute('aria-disabled', 'true');
  expect(await keptInBrowser(page)).toBeNull();
  expect(errors).toEqual([]);
});

test('a private window in Safari keeps no ROM: the import counts, and says it once', async ({ page, browser, baseURL }) => {
  test.skip(!inWebKit(page), 'Chromium keeps it in a private window too');
  test.setTimeout(420_000);
  const own = await (await browser.newContext({ baseURL, locale: 'en-US' })).newPage();
  await skipSetup(own);
  await fastTitle(own);
  await importFile(own);
  await expect(own.locator('#rom-not-kept')).toHaveText((await pageStrings(page)).rom.notKept);
  expect(await keptInBrowser(own)).toBeNull();
  await own.locator('#start-playing').click();
  await own.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 60_000 });
  await own.context().close();
});

test('without the room for the ROM the import counts, and says it once', async ({ page, baseURL }) => {
  test.skip(inWebKit(page), 'the quota is set through the DevTools protocol');
  test.setTimeout(420_000);
  // Room for the import (Chromium stores it in about 45 MB), but not for the ROM beside it: `estimate()` still answers
  // 10 GB, so the write that fails is what tells.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(baseURL!).origin, quotaSize: 120 * 1024 * 1024 });
  await skipSetup(page);
  await fastTitle(page);
  await importFile(page);
  await expect(page.locator('#rom-not-kept')).toHaveText((await pageStrings(page)).rom.notKept);
  expect(await keptInBrowser(page)).toBeNull();
  await page.locator('#start-playing').click();
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 60_000 });
});
