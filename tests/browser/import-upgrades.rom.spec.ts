/**
 * The upgrade steps on the real import (OPENSINNOH_NDS_ROM; skipped without it, and while there is no step): what the
 * oldest importer with a step stored (tests/old-import.ts) becomes, in the browser and with no ROM kept, exactly the
 * game a new import gives; the save is untouched and CONTINUE loads it; and a page that goes away while it is written
 * leaves the old game or the new one. Prints times. The page around it, and what fails: import-upgrades.spec.ts.
 */
import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { UPGRADES, upgradePath, type Upgrade } from '../../packages/app/src/import-upgrades.ts';
import { IMPORTER_VERSION } from '../../packages/app/src/importer.ts';
import { PACK_DATA_PATH } from '../../packages/app/src/store.ts';
import { oldImport, tookRom } from '../old-import.ts';
import { romFullFiles } from '../rom.ts';
import { fastTitle, skipSetup } from './intro.ts';
import { makeSave } from './save.ts';
import { seedOldImport, seedRomImport } from './seed.ts';

const steps: readonly Upgrade[] = UPGRADES;
const from = steps.filter((s) => upgradePath(s.from, IMPORTER_VERSION)?.every((s) => !s.rom)).at(0)?.from;
test.skip(!process.env.OPENSINNOH_NDS_ROM || !from, 'OPENSINNOH_NDS_ROM is not set, or no importer has a step without a ROM');

type Store = typeof import('../../packages/app/src/store.ts');
const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');

/** The stored game: its version, the digest of its records, and one over every file. */
const stored = (page: Page, all = true) =>
  page.evaluate(
    async ({ PACK, all }) => {
      const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
      const hex = async (bytes: BufferSource) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
      const db = await store.openDb();
      const [meta, ...others] = await store.listImports(db);
      const get = (path: string) => store.done(db.transaction('files').objectStore('files').get([meta!.key, path]) as IDBRequest<Uint8Array<ArrayBuffer>>);
      let list = '';
      if (all) for (const key of await store.done(db.transaction('files').objectStore('files').getAllKeys())) list += `${(key as string[])[1]}:${await hex(await get((key as string[])[1]!))}\n`;
      const out = { version: meta!.importerVersion, others: others.length, pack: await hex(await get(PACK)), all: all ? await hex(new TextEncoder().encode(list)) : '' };
      await store.checkImport(db, meta!);
      db.close();
      return out;
    },
    { PACK: PACK_DATA_PATH, all },
  );

const savedGame = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<unknown>((resolve, reject) => {
        const open = indexedDB.open('lantern-nds-saves');
        open.onerror = () => reject(open.error!);
        open.onsuccess = () => {
          const get = open.result.transaction('saves').objectStore('saves').get('main');
          get.onsuccess = () => (open.result.close(), resolve(get.result));
        };
      }),
  );

test('the import of an older importer becomes the one of this, whole at every moment, and the save goes on', async ({ page }) => {
  test.setTimeout(600_000);
  test.skip(!tookRom(from!), 'that importer did not take this ROM');
  const old = await oldImport(from!);
  const oldPack = old.find(([path]) => path === PACK_DATA_PATH)![1];
  const fresh = romFullFiles();
  const digest = sha256(fresh.map(([path, bytes]) => `${path}:${sha256(bytes)}\n`).sort().join(''));
  const [was, is] = [sha256(oldPack), sha256(fresh.find(([path]) => path === PACK_DATA_PATH)![1])];

  await skipSetup(page);
  await fastTitle(page);
  await seedRomImport(page);
  await makeSave(page);
  const save = await savedGame(page);
  expect(save).toBeDefined();
  await seedOldImport(page, from!, old);
  expect(await stored(page, false)).toMatchObject({ version: from, others: 0, pack: was });

  // The upgrade ends at a point of it (0.8: the records are handed to the database), or so long after: its worker first, at
  // once, as the page takes a moment to go and the upgrade no longer than that.
  await page.addInitScript(() => {
    const leave = sessionStorage.getItem('leave');
    if (leave === null) return;
    const [at, after] = JSON.parse(leave) as [number, number];
    const Own = Worker;
    window.Worker = class extends Own {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', (e: MessageEvent<{ type: string; value?: number }>) => {
          if (e.data.type === 'progress' && e.data.value === at) setTimeout(() => (this.terminate(), sessionStorage.setItem('left', '1')), after);
        });
      }
    };
  });
  const left: string[] = [];
  for (const leave of [[0.1, 0], [0.4, 0], [0.5, 0], [0.8, 0], [0.8, 20], [0.8, 80]]) {
    await page.evaluate((leave) => sessionStorage.setItem('leave', leave), JSON.stringify(leave));
    await page.goto('/');
    await page.waitForFunction(() => sessionStorage.getItem('left'), undefined, { timeout: 60_000 });
    await page.goto('/__opensinnoh/packs.json');
    await page.evaluate(() => {
      sessionStorage.removeItem('left');
      // More of them than a device tries (convert-again.ts).
      localStorage.removeItem('opensinnoh:upgrading');
    });
    const now = await stored(page, false);
    left.push(`${leave.join(' + ')} ms: ${now.version}`);
    expect([{ version: from, others: 0, pack: was, all: '' }, { version: IMPORTER_VERSION, others: 0, pack: is, all: '' }]).toContainEqual(now);
    if (now.version !== from) await seedOldImport(page, from!, old);
  }
  console.log(`left while it was written, ${left.join(', ')}`);

  await page.evaluate(() => sessionStorage.removeItem('leave'));
  const line = page.waitForEvent('console', { predicate: (m) => m.text().startsWith('stored game upgraded'), timeout: 60_000 });
  await page.goto('/');
  console.log((await line).text());
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 60_000 });
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 60_000 });
  await page.locator('#title').click();
  await page.locator('.tm-continue').click();
  await page.waitForFunction(() => window.openSinnohApp?.game.state.player.zone === 'platinum:MAP_HEADER_TWINLEAF_TOWN_PLAYER_HOUSE_2F' && window.openSinnohApp.game.canSave(), undefined, { timeout: 120_000 });
  expect(await savedGame(page)).toEqual(save);
  expect(await stored(page)).toEqual({ version: IMPORTER_VERSION, others: 0, pack: is, all: digest });
});
