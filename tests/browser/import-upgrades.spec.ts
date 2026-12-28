/**
 * The stored game of an older importer brought to this version by upgrade steps (packages/app/src/import-upgrades.ts), with
 * steps of the specs' own (upgrade-steps.ts) and the fixture pack in the game's place, so no ROM is needed: it opens with no
 * ROM kept and nothing asked; a page that goes away in the middle, a full disk and a second tab each leave a whole game, and
 * the next start goes on; a step that throws is reported and ends where an import without steps does. The real steps on the
 * real import: import-upgrades.rom.spec.ts.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { IMPORTER_VERSION } from '../../packages/app/src/importer.ts';
import type { ImportMeta } from '../../packages/app/src/store.ts';
import { inWebKit } from './engine.ts';
import { skipSetup } from './intro.ts';
import { cartridge, keepInBrowser, keptInBrowser, test } from './kept.ts';
import { HOLD, OLDEST, READS_ROM, THROWS } from './upgrade-steps.ts';

type Store = typeof import('../../packages/app/src/store.ts');
const ROOT = join(import.meta.dirname, '../../packs/fixture');
const ASSETS = (readdirSync(ROOT, { recursive: true, withFileTypes: true }) as { isFile(): boolean; parentPath: string; name: string }[])
  .filter((e) => e.isFile() && e.parentPath !== ROOT)
  .map((e) => join(e.parentPath, e.name).slice(ROOT.length + 1));
const SHA1 = '0123456789abcdef0123456789abcdef01234567';
const TEXT = 'fixture:Lantern_Options_AutoRun';

/** Stores the fixture as this device's import, made by importer `version`, and a save. */
async function stored(page: Page, version: string, sha1 = SHA1): Promise<void> {
  await skipSetup(page);
  await page.goto('/__opensinnoh/packs.json');
  await page.evaluate(
    async ({ sha1, version, assets }) => {
      const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
      const { packs } = (await (await fetch('/__opensinnoh/packs.json?packs=fixture')).json()) as { packs: object[] };
      const files: [string, Uint8Array][] = [['@pack-data.json', new TextEncoder().encode(JSON.stringify(packs[0]))], ['test/gone.bin', new Uint8Array(9)]];
      for (const path of assets) files.push([path, new Uint8Array(await (await fetch(`/__opensinnoh/assets/fixture/${path}`)).arrayBuffer())]);
      const key = store.importKey(sha1, version);
      const db = await store.openDb();
      const size = await store.putFiles(db, key, files);
      await store.putMeta(db, { key, romSha1: sha1, romName: 'Pokémon Platinum', importerVersion: version, ...size, importedAt: 'then' });
      db.close();
      // A stamp of the build under this key: the upgraded import is checked in full all the same.
      localStorage.setItem('opensinnoh:import-checked', `${key} anything`);
    },
    { sha1, version, assets: ASSETS },
  );
}

/** What is stored: the row, whether its counts are the files', and what the steps touch. */
const found = (page: Page) =>
  page.evaluate(async (TEXT) => {
    const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
    const db = await store.openDb();
    const imports = await store.listImports(db);
    const files = db.transaction('files').objectStore('files');
    const [keys, values] = await Promise.all([store.done(files.getAllKeys()), store.done(files.getAll() as IDBRequest<Uint8Array[]>)]);
    db.close();
    const at = (path: string) => values[keys.findIndex((k) => (k as string[])[1] === path)];
    const pack = at('@pack-data.json');
    return {
      imports: imports.map((m: ImportMeta) => m.importerVersion),
      whole: imports.every((m: ImportMeta) => m.files === keys.length && m.bytes === values.reduce((n, v) => n + v.length, 0)),
      text: pack ? (JSON.parse(new TextDecoder().decode(pack)) as { registries: { texts: { id: string; text: string }[] } }).registries.texts.find((t) => t.id === TEXT)?.text : undefined,
      own: ['test/gone.bin', 'test/new.bin', 'test/size.bin', 'test/rom.bin'].filter(at),
    };
  }, TEXT);
type Found = Awaited<ReturnType<typeof found>>;
const OLD: Found = { imports: [OLDEST], whole: true, text: 'AUTO-DASH', own: ['test/gone.bin'] };
const NEW: Found = { imports: [IMPORTER_VERSION], whole: true, text: 'STEP 2', own: ['test/new.bin', 'test/size.bin'] };

const updating = (page: Page) => page.locator('#importing');
/** The game is open on the stored import. */
const opened = (page: Page) => page.waitForFunction(() => window.openSinnohApp, undefined, { timeout: 30_000 });
/** Another page of the browser that keeps the first step waiting until it is closed. */
async function hold(page: Page): Promise<Page> {
  const own = await page.context().newPage();
  await own.goto('/__opensinnoh/packs.json');
  await own.evaluate((name) => new Promise<void>((resolve) => void navigator.locks.request(name, () => (resolve(), new Promise(() => {})))), HOLD);
  return own;
}

test('an old import opens with no ROM kept and nothing asked, whole and checked', async ({ page }) => {
  await stored(page, OLDEST);
  const asked: string[] = [];
  page.on('request', (r) => asked.push(r.url()));
  await page.goto('/');
  await opened(page);
  await expect(page.locator('#picker')).toBeHidden();
  expect(await found(page)).toEqual(NEW);
  expect(await page.evaluate(() => window.openSinnohApp!.game.registries.texts.get('fixture:Lantern_Options_AutoRun' as never)?.text)).toBe('STEP 2');
  // Checked record by record, under the key it was first stored with.
  expect(await page.evaluate(() => localStorage.getItem('opensinnoh:import-checked'))).toMatch(new RegExp(`^${SHA1}:${OLDEST} game-view-`));
  expect(await page.evaluate(() => localStorage.getItem('opensinnoh:upgrading'))).toBeNull();
  // The next start has nothing to do.
  await page.reload();
  await opened(page);
  expect(await found(page)).toEqual(NEW);
});

test('one that takes a while is shown; cut off in the middle, the old game is whole and the next start goes on', async ({ page }, info) => {
  await stored(page, OLDEST);
  const holder = await hold(page);
  for (let i = 0; i < 2; i++) {
    await page.goto('/');
    await expect(updating(page)).toBeVisible();
    await expect(page.locator('#rom')).toContainText('Updating your game');
    await expect(updating(page)).toContainText('Preparing your game for the new version');
    await expect(updating(page)).toContainText('your save is safe. Keep this page open. This takes a few seconds');
    for (const id of ['#picker', '#johto', '#start-playing']) await expect(page.locator(id)).toBeHidden();
    if (!i) await page.screenshot({ path: `test-artifacts/import-upgrades/updating-${info.project.name}.png` });
    // The tab goes.
    await page.goto('/__opensinnoh/packs.json');
    expect(await found(page)).toEqual(OLD);
  }
  await page.goto('/');
  await expect(updating(page)).toBeVisible();
  await holder.close();
  await opened(page);
  await expect(page.locator('#rom')).toBeHidden();
  expect(await found(page)).toEqual(NEW);
});

test('one that the page never lives through is given up after three starts', async ({ page }) => {
  await stored(page, OLDEST);
  await hold(page);
  for (let i = 0; i < 3; i++) {
    await page.goto('/');
    await expect(updating(page)).toBeVisible();
  }
  await page.goto('/');
  await expect(page.locator('#rom-notice')).toContainText('We need to re-import your ROM for the updated engine.');
});

test('a full disk leaves the old game whole and says so; with room again it goes on', async ({ page, baseURL }, info) => {
  const origin = new URL(baseURL!).origin;
  let room: () => Promise<void>;
  if (inWebKit(page)) {
    // No quota can be set there: the storage ends the transaction instead, as Safari does.
    await page.addInitScript(() => {
      if (sessionStorage.getItem('room')) return;
      const Own = Worker;
      window.Worker = class extends Own {
        constructor(url: string | URL, options?: WorkerOptions) {
          const refuse = `const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (...a) { const r = put.apply(this, a); if (this.name === 'imports') r.onsuccess = () => this.transaction.abort(); return r; };`;
          const start = `const early = []; self.onmessage = (e) => early.push(e); await import(${JSON.stringify(new URL(url, location.href).href)}); for (const e of early) self.onmessage(e);`;
          super(URL.createObjectURL(new Blob([refuse, start], { type: 'text/javascript' })), options);
        }
      };
    });
    await stored(page, OLDEST);
    room = () => page.evaluate(() => sessionStorage.setItem('room', '1'));
  } else {
    // Room for the import, and not for the 3 MB of the first step. Set before anything is stored: Chromium goes on for a
    // while with the room it last found.
    await page.goto('/__opensinnoh/packs.json');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: 2_500_000 });
    await stored(page, OLDEST);
    room = () => cdp.send('Storage.overrideQuotaForOrigin', { origin }).then(() => undefined);
  }
  // At every start, and more often than an upgrade that is cut off is tried.
  for (let i = 0; i < 4; i++) {
    await page.goto('/');
    await expect(page.locator('#picker-error')).toContainText('Your game could not be updated yet.');
    await expect(page.locator('#picker-error')).toContainText('you do not need your ROM file');
    expect(await found(page)).toEqual(OLD);
  }
  await page.screenshot({ path: `test-artifacts/import-upgrades/stopped-${info.project.name}.png` });
  await room();
  await page.getByRole('button', { name: 'Try again' }).click();
  await opened(page);
  expect(await found(page)).toEqual(NEW);
});

test('a step that throws is reported, and the page asks for the ROM as without steps', async ({ page }, info) => {
  const reports: string[] = [];
  page.on('request', (r) => /\/api\/1\/envelope\//.test(r.url()) && reports.push(r.postData() ?? ''));
  await page.route(/\/api\/1\/envelope\//, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await stored(page, THROWS);
  const url = new URL(info.project.use.baseURL!);
  await page.addInitScript((dsn) => {
    (window as { openSinnohTestDsn?: string }).openSinnohTestDsn = dsn;
    localStorage.setItem('lantern-nds:error-reports', 'true');
  }, `${url.protocol}//public@${url.host}/1`);
  await page.goto('/');
  await expect(page.locator('#rom-notice')).toContainText('We need to re-import your ROM for the updated engine.');
  await expect(page.locator('#rom-input')).toBeEnabled();
  await expect.poll(() => reports.length, { timeout: 20_000 }).toBe(1);
  expect(reports[0]).toContain('a step of the tests that throws');
  // As after any update without steps: the old game goes, and the next start is the ROM page again.
  await expect.poll(async () => (await found(page)).imports).toEqual([]);
});

test('a step that throws has the kept ROM converted again', async ({ page }) => {
  const { sha1 } = await keepInBrowser(page, cartridge('kept'));
  await stored(page, THROWS, sha1);
  await page.goto('/');
  // The cartridge is no game, so the conversion that follows says that it could not be done.
  await expect(page.locator('#picker-error')).toContainText('Something went wrong while the game was converted');
});

test('a step that reads the ROM takes the kept one, and is no way for a game without it', async ({ page }) => {
  const image = cartridge('kept');
  const { sha1 } = await keepInBrowser(page, image);
  await stored(page, READS_ROM, sha1);
  await page.goto('/');
  await opened(page);
  expect(await found(page)).toEqual({ imports: [IMPORTER_VERSION], whole: true, text: 'FROM THE ROM', own: ['test/gone.bin', 'test/rom.bin'] });
  expect(await keptInBrowser(page)).not.toBeNull();
});

test('a game whose step reads the ROM asks for it when none is kept', async ({ page }) => {
  await stored(page, READS_ROM);
  await page.goto('/');
  await expect(page.locator('#rom-notice')).toContainText('We need to re-import your ROM for the updated engine.');
});

test('a second tab that takes over in the middle goes on, and the game is upgraded once', async ({ page, context }) => {
  await stored(page, OLDEST);
  const holder = await hold(page);
  await page.goto('/');
  await expect(updating(page)).toBeVisible();
  const second = await context.newPage();
  await skipSetup(second);
  await second.goto('/');
  await second.getByRole('button', { name: 'Play here' }).click();
  await expect(updating(second)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play here' })).toBeVisible();
  await holder.close();
  await opened(second);
  expect(await found(second)).toEqual(NEW);
});
