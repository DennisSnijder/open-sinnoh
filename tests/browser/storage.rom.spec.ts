/**
 * Storage with the real import (OPENSINNOH_NDS_ROM; skipped without it), at desktop and phone:
 * - Options › Data lists the browser's storage with whether it keeps the data (`navigator.storage.persisted`), and
 *   KEEP DATA asks the browser to (`persist()`), saying what came of it;
 * - the boot check passes on a whole import (and how long it takes is printed); an import without the size check's
 *   mark (stored before it) is checked fully once on its first start and marked, a new import as it finishes;
 * - a file missing from the import (the Sentry issue "imported pack platinum has no file ...") leads to the ROM page
 *   with a calm re-import notice instead of a crash; choosing the ROM again repairs it and Start playing opens the title;
 *   This one imports the ROM; in the two below the import worker is stood in for (fake-import.ts), as they are about the
 *   page around it.
 * - Options › Data's re-import works when the game started from the stored import, before the ROM screen was ever built
 *   (the Sentry issue "Cannot set properties of null" in clearRomError);
 * - an import from an older importer (an engine update) shows the same notice, asks no setup again, and the save
 *   made before it is untouched and CONTINUE loads it; clearing the imported game in Options leaves it too;
 * - a second tab that takes the game over goes on from the first one's place.
 */
import { expect, test, type Page } from '@playwright/test';
import { IMPORTER_VERSION } from '../../packages/app/src/importer.ts';
import { romSha1 } from '../rom.ts';
import type { ImportMeta } from '../../packages/app/src/store.ts';
import { fileChooser, inWebKit } from './engine.ts';
import { fakeImportWorker, fakeRom, importDoneAs, importStarted } from './fake-import.ts';
import { fastTitle, skipSetup } from './intro.ts';
import { cartridge, keptInBrowser, putKept } from './kept.ts';
import { openOptionsData, saveSlot } from './save.ts';
import { seedRomImport } from './seed.ts';
import { appStrings } from './words.ts';

const ROM = process.env.OPENSINNOH_NDS_ROM;
test.skip(!ROM, 'OPENSINNOH_NDS_ROM is not set');

type Store = typeof import('../../packages/app/src/store.ts');
const board = (page: Page) => page.locator('[data-screen="options"]');

async function toMenu(page: Page): Promise<void> {
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 60_000 });
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 60_000 });
  await page.locator('#title').click();
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu');
}

test('Options › Data shows the storage and asks the browser to keep it; a missing file leads to a re-import', async ({ page }) => {
  test.setTimeout(420_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // The browser's answer to persist(): refuse until the test says otherwise.
  await page.addInitScript(() => {
    let kept = false;
    // On the prototype: WebKit forgets what is set on `navigator.storage` itself.
    StorageManager.prototype.persisted = async () => kept;
    StorageManager.prototype.persist = async () => (kept = (window as { grantPersist?: boolean }).grantPersist === true);
  });
  await seedRomImport(page, { stored: true });
  await skipSetup(page);
  await fastTitle(page);
  await page.goto('/');
  await toMenu(page);
  await page.locator('.tm-options').click();
  await expect(board(page)).toBeVisible();
  await board(page).locator('[role="tab"][data-section="data"]').click();
  const row = board(page).locator('[data-setting="storage"]');
  await row.locator('.options-value').click();
  await expect(board(page).locator('.options-desc')).toContainText(appStrings().game.keepRefused);
  await page.evaluate(() => ((window as { grantPersist?: boolean }).grantPersist = true));
  await row.locator('.options-value').click();
  await expect(board(page).locator('.options-desc')).toContainText(appStrings().game.keepDone);

  // The whole import passes the boot check; a file gone from it does not.
  const sha1 = romSha1();
  const check = await page.evaluate(
    async ({ sha1, version }) => {
      const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
      const db = await store.openDb();
      const key = store.importKey(sha1, version);
      const meta = (await store.listImports(db)).find((m) => m.key === key)!;
      const started = performance.now();
      await store.checkImport(db, meta);
      const ms = performance.now() - started;
      // Remove one model file, as the Sentry issue found it.
      const path = await new Promise<string>((resolve, reject) => {
        const range = IDBKeyRange.bound([key, 'models/'], [key, 'models/￿']);
        const req = db.transaction('files').objectStore('files').openKeyCursor(range);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve((req.result!.key as [string, string])[1]);
      });
      const tx = db.transaction('files', 'readwrite');
      tx.objectStore('files').delete([key, path]);
      await new Promise((resolve) => (tx.oncomplete = resolve));
      db.close();
      return { ms, path, files: meta.files };
    },
    { sha1, version: IMPORTER_VERSION },
  );
  console.log(`boot check of ${check.files} files: ${check.ms.toFixed(0)} ms`);
  expect(check.ms).toBeLessThan(3000);

  await page.goto('/');
  const notice = page.locator('#rom-notice .os-banner.info');
  await expect(notice).toContainText(appStrings().rom.reimport);
  await expect(notice).toContainText(`${check.files - 1} of ${check.files} files`);
  await expect(notice).toContainText(appStrings().rom.saveSafe);

  // Choosing the ROM again repairs it; Start playing opens the title.
  await page.locator('#rom-input').setInputFiles(ROM!);
  await reimported(page);
  await toMenu(page);
  expect(errors).toEqual([]);
});

test('Options › Data re-imports the ROM when the game started from the stored import (the ROM screen not built yet)', async ({ page }) => {
  test.setTimeout(420_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await seedRomImport(page);
  await fakeImportWorker(page);
  await skipSetup(page);
  await fastTitle(page);
  const meta = await storedImport(page);
  await page.goto('/');
  await toMenu(page);
  await page.locator('.tm-options').click();
  await board(page).locator('[role="tab"][data-section="data"]').click();
  const [chooser] = await Promise.all([fileChooser(page), board(page).locator('[data-setting="reimport"] .options-value').click()]);
  await chooser.setFiles(fakeRom());
  await reimported(page, () => importAgain(page, meta));
  await toMenu(page);
  expect(errors).toEqual([]);
});

/** The stored Platinum import's row. */
const storedImport = (page: Page) =>
  page.evaluate(async (sha1) => {
    const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
    const db = await store.openDb();
    const meta = (await store.listImports(db)).find((m) => m.romSha1 === sha1 && !m.addon)!;
    db.close();
    return meta;
  }, romSha1());

const putImport = (page: Page, meta: ImportMeta) =>
  page.evaluate(async (meta) => {
    const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
    const db = await store.openDb();
    await store.putMeta(db, meta);
    db.close();
  }, meta);

/** The stood-in worker's end: the import stored as `meta` (its files are the test server's), then done, as the real worker leaves it. */
async function importAgain(page: Page, meta: ImportMeta): Promise<void> {
  await importStarted(page, 0);
  await putImport(page, meta);
  await importDoneAs(page, 0, meta);
}

/** The re-import's session: no setup (answered before), the import (`finish` ends a stood-in one), then Start playing to the title. */
async function reimported(page: Page, finish?: () => Promise<void>): Promise<void> {
  await expect(page.locator('#importing')).toBeVisible();
  await expect(page.locator('#wizard')).toHaveCount(0);
  await expect(page.locator('#start-playing')).toHaveAttribute('aria-disabled', 'true');
  await finish?.();
  await expect(page.locator('#start-playing')).not.toHaveAttribute('aria-disabled', { timeout: 300_000 });
  await page.locator('#start-playing').click();
}

/** The app's save slot, as stored (the saves database is apart from the imports). */
const storedSave = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<unknown>((resolve, reject) => {
        const open = indexedDB.open('lantern-nds-saves');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const get = open.result.transaction('saves').objectStore('saves').get('main');
          get.onsuccess = () => (open.result.close(), resolve(get.result));
        };
      }),
  );

/** A save in the slot, made in the game; the page is left on the replay bridge. */
async function makeSave(page: Page): Promise<void> {
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
  // The replay page does not tick on its own: tick to the idle field after the opening message, which waits for A (the
  // field is idle for a moment before it too).
  const idle = await page.evaluate(() => {
    const g = window.openSinnohGame!;
    let read = false;
    for (let i = 0; i < 3000 && !(read && window.openSinnohApp!.game.canSave()); i++) {
      if (g.snapshot().view.message?.waitingForInput) {
        g.press('a');
        read = true;
      }
      g.advance(1);
      g.release('a');
    }
    return read && window.openSinnohApp!.game.canSave();
  });
  expect(idle).toBe(true);
  await saveSlot(page);
}

test('an engine update re-imports the ROM: the notice, no setup again, and the save is still there to CONTINUE', async ({ page }) => {
  test.setTimeout(420_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await seedRomImport(page);
  await fakeImportWorker(page);
  await skipSetup(page);
  await fastTitle(page);
  await makeSave(page);
  const save = await storedSave(page);
  expect(save).toBeDefined();
  // As after an update that bumped IMPORTER_VERSION.
  const meta = await storedImport(page);
  await putImport(page, { ...meta, importerVersion: 'platinum-0' });

  await page.goto('/');
  const notice = page.locator('#rom-notice .os-banner.info');
  await expect(notice).toContainText(appStrings().rom.reimportUpdated);
  await expect(notice).toContainText(appStrings().rom.saveSafe);
  await expect(page.locator('#picker-error')).toBeHidden();
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await reimported(page, () => importAgain(page, meta));
  await toMenu(page);
  // The save is untouched, and CONTINUE loads it.
  expect(await storedSave(page)).toEqual(save);
  await expect(page.locator('.tm-continue')).toBeVisible();
  await page.locator('.tm-continue').click();
  await expect(page.locator('#title')).toHaveCount(0, { timeout: 60_000 });
  await page.waitForFunction(() => window.openSinnohApp?.game.state.player.zone === 'platinum:MAP_HEADER_TWINLEAF_TOWN_PLAYER_HOUSE_2F', undefined, { timeout: 60_000 });

  // Clearing the imported game in Options leaves the save, and the place it was left at.
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave());
  // A private window in WebKit keeps none (kept.ts).
  if (!inWebKit(page)) await putKept(page, cartridge('kept'), romSha1());
  await openOptionsData(page);
  await board(page).locator('[data-setting="deleteRom"] .options-value').click();
  await board(page).locator('[data-tap="settings:answer:yes"]').click();
  await expect(page.locator('#picker')).toBeVisible({ timeout: 60_000 });
  expect(await storedImport(page)).toBeUndefined();
  // The kept ROM goes with it (else the next start would convert the game again).
  expect(await keptInBrowser(page)).toBeNull();
  expect(await storedSave(page)).toEqual(save);
  expect(errors).toEqual([]);
});

test("Play here in a second tab goes on from the first one's place", async ({ page, context }) => {
  test.setTimeout(420_000);
  await seedRomImport(page);
  await skipSetup(page);
  await fastTitle(page);
  await makeSave(page);
  const saved = (JSON.parse((await storedSave(page)) as string) as { state: { tick: number } }).state.tick;
  const inGame = (p: Page) => p.waitForFunction((t) => !document.querySelector('.at-title') && !window.openSinnohTitle && (window.openSinnohApp?.game.state.tick ?? 0) > t + 90 && window.openSinnohApp!.game.canSave(), saved, { timeout: 120_000 });
  await page.goto('/?continue');
  await inGame(page);
  const second = await context.newPage();
  await skipSetup(second);
  await fastTitle(second);
  await second.goto('/?continue');
  const left = await page.evaluate(() => window.openSinnohApp!.game.state.tick);
  await second.getByRole('button', { name: appStrings().otherTab.play }).click();
  await inGame(second);
  // The place, not the save: the first tab wrote it as it gave way, and shows the screen itself now.
  expect(await second.evaluate(() => window.openSinnohApp!.game.state.tick)).toBeGreaterThanOrEqual(left);
  await expect(page.getByRole('button', { name: appStrings().otherTab.play })).toBeVisible();
  expect(await storedSave(page)).toBeDefined();
});
