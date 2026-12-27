/**
 * Storage and saves on the fixture pack (no ROM), at desktop and phone:
 * - the import refuses to start when the browser has too little free space (a stubbed `estimate()`), and goes on
 *   when it has enough;
 * - a partial import (the meta row says more files than the store holds) shows the ROM page with the reason
 *   instead of booting into a crash, as a calm re-import notice; an import from an older importer shows the same notice,
 *   asks no setup again, and leaves the saves database alone;
 * - a save file from the previous release (git tag v0.8) imports at the title and CONTINUE loads it; a file that is
 *   not a save, a newer save, a save made with a mod that is off and a damaged save each say what is wrong and leave
 *   the stored save as it was;
 * - a save write that hits the browser's quota says so in the SAVE window, and the previous save stays in its slot;
 * - a browser that blocks its storage gets a screen that says so in place of a file picker, at the start or when a file is
 *   chosen, and an error nobody foresaw there is shown;
 * - the files of an import that was killed go at the next start and before the next import, never while another tab imports.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { IMPORTER_VERSION } from '../../packages/app/src/importer.ts';
import { midGame } from '../fixtures/cart-save.ts';
import { fileChooser } from './engine.ts';
import { fakeImports, fakeImportWorker, fakeRom, importDone } from './fake-import.ts';
import { fastOpening, fastTitle, skipSetup } from './intro.ts';
import { saveGame, sheetIn } from './save.ts';

const board = (page: Page) => page.locator('[data-screen="options"]');
const RELEASE_SAVE = join(import.meta.dirname, '../../packages/game/test/saves/release-v0.8.json');
const MB = 1024 * 1024;
type Store = typeof import('../../packages/app/src/store.ts');

/** The browser's `estimate()` answers with these numbers. */
const stubEstimate = (page: Page, usage: number, quota: number) =>
  page.addInitScript(
    ({ usage, quota }) => {
      StorageManager.prototype.estimate = async () => ({ usage, quota });
    },
    { usage, quota },
  );

test('the import refuses to start with too little free space, and says how much it needs', async ({ page }) => {
  await stubEstimate(page, 200 * MB, 300 * MB);
  await page.goto('/');
  await expect(page.locator('#picker')).toBeVisible();
  // The space check comes before the whole file is read: this one is a header and nothing else.
  await page.locator('#rom-input').setInputFiles(fakeRom());
  const error = page.locator('#picker-error');
  await expect(error).toContainText('Not enough storage');
  await expect(error).toContainText('about 250 MB free');
  await expect(error).toContainText('this browser has 100.0 MB');
  await expect(page.locator('#picker')).toBeVisible();
  await expect(page.locator('#importing')).toBeHidden();
});

test('with enough free space the same file is checked as a ROM', async ({ page }) => {
  await stubEstimate(page, 100 * MB, 4000 * MB);
  await page.goto('/');
  // The import's own worker reads the file and is ended with its answer: on a busy machine that took longer than an `expect` waits.
  const answered = page.waitForEvent('worker').then((w) => w.waitForEvent('close'));
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await answered;
  await expect(page.locator('#picker-error')).toContainText('not an exact copy of the cartridge');
  await expect(page.locator('#picker-error .rom-details')).toContainText(/[0-9a-f]{40}/);
  await expect(page.locator('#picker-error')).not.toContainText('Not enough storage');
});

test('a partial import leads to the ROM page with the reason', async ({ page }) => {
  await page.goto('/__opensinnoh/packs.json');
  await page.evaluate(async (version) => {
    const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
    const db = await store.openDb();
    const key = store.importKey('0123456789abcdef0123456789abcdef01234567', version);
    // Three files were meant to be stored; one made it.
    await store.putFiles(db, key, [['@pack-data.json', new Uint8Array(10)]]);
    await store.putMeta(db, { key, romSha1: '0123456789abcdef0123456789abcdef01234567', romName: 'Pokémon Platinum', importerVersion: version, files: 3, bytes: 30, importedAt: new Date().toISOString() });
    db.close();
  }, IMPORTER_VERSION);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('#picker')).toBeVisible();
  // A calm notice (the info tone, not an error): what happened, and that the save is safe.
  const notice = page.locator('#rom-notice .os-banner.info');
  await expect(notice).toContainText('We need to re-import your ROM');
  await expect(notice).toContainText('1 of 3 files');
  await expect(notice).toContainText('your save is safe');
  await expect(notice).toHaveAttribute('role', 'status');
  await expect(page.locator('#picker-error')).toBeHidden();
  await expect(page.locator('#rom-input')).toBeVisible();
  expect(errors).toEqual([]);
});

/** An import from an older importer, and a save in the saves database (its own database: an import never touches it). */
async function storeOldImportAndSave(page: Page): Promise<void> {
  await page.goto('/__opensinnoh/packs.json');
  await page.evaluate(async () => {
    const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
    const db = await store.openDb();
    const sha1 = '0123456789abcdef0123456789abcdef01234567';
    await store.putFiles(db, store.importKey(sha1, 'platinum-1'), [['@pack-data.json', new Uint8Array(10)]]);
    await store.putMeta(db, { key: store.importKey(sha1, 'platinum-1'), romSha1: sha1, romName: 'Pokémon Platinum', importerVersion: 'platinum-1', files: 1, bytes: 10, importedAt: new Date().toISOString() });
    db.close();
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('lantern-nds-saves', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('saves');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction('saves', 'readwrite');
        tx.objectStore('saves').put('{"a save":1}', 'main');
        tx.oncomplete = () => (open.result.close(), resolve());
      };
    });
  });
}

test('an engine update: the re-import notice, no setup for a player who answered, Start playing, the save untouched', async ({ page }) => {
  await fakeImportWorker(page);
  await skipSetup(page);
  await storeOldImportAndSave(page);
  await page.goto('/');
  const notice = page.locator('#rom-notice .os-banner.info');
  await expect(notice).toContainText('We need to re-import your ROM for the updated engine.');
  await expect(notice).toContainText("Don't worry, your save is safe.");
  await page.locator('#rom-input').setInputFiles(fakeRom());
  // Answered before: no setup, only the import and Start playing.
  await expect(page.locator('#importing')).toBeVisible();
  await expect(page.locator('#wizard')).toHaveCount(0);
  await expect(page.locator('#start-playing')).toHaveAttribute('aria-disabled', 'true');
  await importDone(page, 0);
  await expect(page.locator('#start-playing')).toBeFocused();
  await expect(page.locator('#start-playing')).not.toHaveAttribute('aria-disabled');
  const save = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('lantern-nds-saves');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const get = open.result.transaction('saves').objectStore('saves').get('main');
          get.onsuccess = () => (open.result.close(), resolve(get.result));
        };
      }),
  );
  expect(save).toBe('{"a save":1}');
});

/**
 * Each removal from the imports' database aborts with the browser's QuotaExceededError once its requests have run,
 * while `window.refuseDeletes` is set (a device with no room left: WebKit needs room to delete as well).
 */
async function refuseDeletes(page: Page, on = true): Promise<void> {
  await page.addInitScript((on) => {
    const w = window as unknown as { refuseDeletes: boolean };
    w.refuseDeletes = on;
    const original = IDBObjectStore.prototype.delete;
    const made = new WeakMap<IDBTransaction, number>();
    IDBObjectStore.prototype.delete = function (this: IDBObjectStore, query: IDBValidKey | IDBKeyRange) {
      const tx = this.transaction;
      const req = original.call(this, query);
      if (!w.refuseDeletes || tx.db.name !== 'lantern-nds') return req;
      const n = (made.get(tx) ?? 0) + 1;
      made.set(tx, n);
      req.addEventListener('success', () => {
        if (made.get(tx) !== n) return;
        Object.defineProperty(tx, 'error', { value: new DOMException('The quota has been exceeded.', 'QuotaExceededError') });
        tx.abort();
      });
      return req;
    };
  }, on);
}

test('an engine update on a full device: the old import the browser will not remove stops the import with what to do, the save untouched', async ({ page }) => {
  await fakeImportWorker(page);
  await skipSetup(page);
  await refuseDeletes(page);
  await storeOldImportAndSave(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const warned = page.waitForEvent('console', (m) => m.type() === 'warning' && m.text().includes('did not remove the old imported game'));
  await page.goto('/');
  await expect(page.locator('#rom-notice .os-banner.info')).toContainText('We need to re-import your ROM for the updated engine.');
  // The removal as the page comes up is refused: no crash, no report; the ROM page stays as it is.
  await warned;
  await page.locator('#rom-input').setInputFiles(fakeRom());
  // The import does not start beside the old data: what happened, that the save is safe, what to do.
  const error = page.locator('#picker-error');
  await expect(error).toContainText('The old game data is still stored');
  await expect(error).toContainText('Your save is stored apart and stays safe.');
  await expect(error).toContainText('Free some space on your device, then choose the file again.');
  await expect(page.locator('#importing')).toBeHidden();
  expect(await fakeImports(page)).toEqual([]);
  // Space freed: the same file again removes the old import and imports.
  await page.evaluate(() => ((window as unknown as { refuseDeletes: boolean }).refuseDeletes = false));
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await expect(page.locator('#importing')).toBeVisible();
  expect(await fakeImports(page)).toEqual([{ name: 'platinum.nds', addon: false }]);
  const imports = await page.evaluate(async () => {
    const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
    const db = await store.openDb();
    const list = await store.listImports(db);
    db.close();
    return list.map((m) => m.key);
  });
  expect(imports).toEqual([]);
  expect(await slot(page)).toBe('{"a save":1}');
  expect(errors).toEqual([]);
});

test("an import that replaces another ROM's on a full device: the browser refuses the removal, no bug report, the old data banner", async ({ page }) => {
  await fakeImportWorker(page);
  await skipSetup(page);
  await refuseDeletes(page, false);
  await page.goto('/');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await expect(page.locator('#importing')).toBeVisible();
  // While it imports, another ROM's import is stored and the device runs out of room: the new import cannot replace it.
  await page.evaluate(async () => {
    const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
    const db = await store.openDb();
    const sha1 = 'c'.repeat(40);
    await store.putMeta(db, { key: store.importKey(sha1, 'fake'), romSha1: sha1, romName: 'Another Platinum', importerVersion: 'fake', files: 0, bytes: 0, importedAt: new Date().toISOString() });
    db.close();
    (window as unknown as { refuseDeletes: boolean }).refuseDeletes = true;
  });
  await importDone(page, 0);
  const error = page.locator('#picker-error');
  await expect(error).toContainText('The old game data is still stored');
  await expect(error).toContainText('Free some space on your device, then choose the file again.');
  await expect(page.locator('#importing')).toBeHidden();
  expect(errors).toEqual([]);
});

/** The title (already loading) to its main menu. */
async function toMenu(page: Page): Promise<void> {
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title');
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  await page.locator('#title').click();
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu');
}

/** To the title's main menu, then its Options window on the DATA page. */
async function toData(page: Page): Promise<void> {
  await skipSetup(page);
  await fastTitle(page);
  await page.goto('/?packs=fixture&title');
  await toMenu(page);
  await page.locator('.tm-options').click();
  await expect(board(page)).toBeVisible();
  await board(page).locator('[role="tab"][data-section="data"]').click();
}

/** DATA › IMPORT SAVE with this file. */
async function chooseSave(page: Page, file: string): Promise<void> {
  const [chooser] = await Promise.all([fileChooser(page), board(page).locator('[data-setting="importSave"] .options-value').click()]);
  await chooser.setFiles(file);
}

/** The same, answering YES to the question. */
async function importSave(page: Page, file: string): Promise<void> {
  await chooseSave(page, file);
  await board(page).locator('[data-tap="settings:answer:yes"]').click();
}

/** The stored save slot's text, or null. */
const slot = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string | null>((resolve, reject) => {
        const open = indexedDB.open('lantern-nds-saves');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const get = open.result.transaction('saves').objectStore('saves').get('main');
          get.onsuccess = () => {
            open.result.close();
            resolve((get.result as string | undefined) ?? null);
          };
        };
      }),
  );

test('the previous release\'s save imports and CONTINUE loads it; files that are not usable saves say why and change nothing', async ({ page }, info) => {
  test.setTimeout(180_000);
  page.on('dialog', (d) => {
    throw new Error(`a browser dialog: ${d.message()}`);
  });
  const release = JSON.parse(readFileSync(RELEASE_SAVE, 'utf8')) as { state: Record<string, unknown> };
  const write = (name: string, text: string) => {
    const file = info.outputPath(name);
    writeFileSync(file, text);
    return file;
  };

  // The save the v0.8 release wrote.
  await toData(page);
  await importSave(page, RELEASE_SAVE);
  await toMenu(page);
  await expect(page.locator('.tm-continue')).toContainText('Ari');
  const stored = await slot(page);
  expect(stored).not.toBeNull();

  // Each file that cannot be used: its reason on a sheet, the stored save as it was.
  const cases: [string, string, string][] = [
    ['notes.json', 'These are just my notes, not a save.', 'This file is not a save: choose one exported from OpenSinnoh (.json)'],
    ['other.json', JSON.stringify({ hello: 'world' }), 'This file is not a save'],
    ['newer.json', JSON.stringify({ ...release, state: { ...release.state, schemaVersion: 99 } }), 'newer version of OpenSinnoh'],
    // A save that stands in a mod's map needs the mod (one that only lists it loads without it).
    ['mod.json', JSON.stringify({ ...release, state: { ...release.state, packs: [{ id: 'fixture', version: '0.1.0' }, { id: 'demo-mod', version: '0.1.0' }], player: { ...(release.state.player as object), zone: 'demo-mod:HOLLOW' } } }), 'It still uses Demo mod 0.1.0 (where you are)'],
    ['damaged.json', JSON.stringify({ ...release, state: { ...release.state, names: undefined } }), 'damaged or incomplete'],
  ];
  await toData(page);
  for (const [name, text, message] of cases) {
    // Without a question first: the file is checked before the player is asked to give a game up for it.
    await chooseSave(page, write(name, text));
    await expect(board(page).locator('.options-sheet-text'), name).toContainText(message);
    expect(await slot(page), name).toBe(stored);
    await sheetIn(page);
    await board(page).locator('.options-sheet-action').click();
  }
  // A cartridge save (told by its bytes, whatever its name) goes on in Platinum only; this game is the fixture.
  for (const [name, bytes, message] of [['mine.json', midGame().file(), 'needs Pokémon Platinum'], ['mine.sav', new Uint8Array(100), 'needs Pokémon Platinum']] as const) {
    const [chooser] = await Promise.all([fileChooser(page), board(page).locator('[data-setting="importSave"] .options-value').click()]);
    await chooser.setFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) });
    await expect(board(page).locator('.options-sheet-text'), name).toContainText(message);
    expect(await slot(page), name).toBe(stored);
    await sheetIn(page);
    await board(page).locator('.options-sheet-action').click();
  }
  await expect(board(page)).toBeVisible();
});

/** The game on its idle field (wall clock). */
async function toField(page: Page): Promise<void> {
  await skipSetup(page);
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 20_000 });
  await page.keyboard.press('KeyZ');
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running());
}

test('a save the browser has no room for says so and keeps the old save', async ({ page }) => {
  test.setTimeout(120_000);
  await toField(page);
  await saveGame(page);
  const before = await slot(page);
  expect(before).not.toBeNull();

  // The next write hits the quota.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
      if (this.name === 'saves') throw new DOMException('full', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await page.getByRole('button', { name: 'Start menu', exact: true }).click();
  await page.locator('[data-screen="start-menu"] [data-entry="save"]').click();
  // A save already exists: the game asks before replacing it.
  await page.locator('[data-screen="save"]').getByRole('button', { name: 'YES' }).click();
  const error = page.locator('[data-screen="save"] .ui-error');
  await expect(error).toContainText('out of storage space');
  await expect(error).toContainText('previous save is kept');
  // Said once, where the player looks.
  await expect(page.locator('.ui-notice')).toHaveCount(0);
  expect(await slot(page)).toBe(before);
});

/** From now on the browser gives no database. */
const blockStorage = () => {
  IDBFactory.prototype.open = () => {
    throw new DOMException('The operation is insecure.', 'SecurityError');
  };
};

test('a browser that blocks its storage: what it is and what to try, no file picker', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(blockStorage);
  await page.goto('/');
  const screen = page.getByRole('alertdialog', { name: 'Your browser blocks its storage' });
  await expect(screen).toContainText('OpenSinnoh has not deleted anything.');
  await expect(screen.getByRole('button', { name: 'Reload' })).toBeFocused();
  await expect(page.locator('#rom-input')).toBeHidden();
  await expect(screen.locator('details')).toContainText('The operation is insecure.');
  const box = (await screen.locator('.crash-card').boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.screenshot({ path: `test-artifacts/storage/blocked-${info.project.name}.png` });
  expect(errors).toEqual([]);
});

test('choosing a file never does nothing: an error nobody foresaw is shown, storage that stopped has its screen', async ({ page }) => {
  await fakeImportWorker(page);
  await page.goto('/');
  await expect(page.locator('#picker')).toBeVisible();
  await page.evaluate(() => {
    const getAll = IDBObjectStore.prototype.getAll;
    IDBObjectStore.prototype.getAll = function () {
      IDBObjectStore.prototype.getAll = getAll;
      throw new TypeError('nobody foresaw this');
    };
  });
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await expect(page.locator('#picker-error')).toContainText('nobody foresaw this');
  await expect(page.locator('#picker')).toBeVisible();
  await page.evaluate(blockStorage);
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await expect(page.getByRole('alertdialog', { name: 'Your browser blocks its storage' })).toBeVisible();
  expect(await fakeImports(page)).toEqual([]);
});

/** Files of an import that was killed: no meta row. */
const leaveFiles = (page: Page, sha1: string) =>
  page.evaluate(
    async ({ sha1, version }) => {
      const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
      const db = await store.openDb();
      await store.putFiles(db, store.importKey(sha1, version), [['a.png', new Uint8Array(1000)], ['b.png', new Uint8Array(1000)]]);
      db.close();
    },
    { sha1, version: IMPORTER_VERSION },
  );
const storedFiles = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open('lantern-nds');
        open.onsuccess = () => {
          const count = open.result.transaction('files').objectStore('files').count();
          count.onsuccess = () => (open.result.close(), resolve(count.result));
        };
      }),
  );

test('what a killed import left goes at the next start and before the next import, not while another tab imports', async ({ page, context }) => {
  await fakeImportWorker(page);
  await skipSetup(page);
  await page.goto('/__opensinnoh/packs.json');
  await leaveFiles(page, 'a'.repeat(40));
  await page.goto('/');
  await expect(page.locator('#picker')).toBeVisible();
  await expect.poll(() => storedFiles(page)).toBe(0);

  // Another tab writes its import: its files look the same.
  const other = await context.newPage();
  await other.goto('/robots.txt');
  await other.evaluate(() => new Promise<void>((held) => void navigator.locks.request('opensinnoh:import', { mode: 'shared' }, () => (held(), new Promise(() => {})))));
  await leaveFiles(page, 'b'.repeat(40));
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await expect(page.locator('#importing')).toBeVisible();
  expect(await storedFiles(page)).toBe(2);

  // The tab was killed too: the next import starts with its files gone.
  await other.close();
  await page.reload();
  await expect.poll(() => storedFiles(page)).toBe(0);
  await leaveFiles(page, 'c'.repeat(40));
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await expect(page.locator('#importing')).toBeVisible();
  expect(await storedFiles(page)).toBe(0);
});
