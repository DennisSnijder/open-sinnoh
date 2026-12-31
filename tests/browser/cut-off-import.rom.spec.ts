/**
 * An import that stops halfway, with the real one (OPENSINNOH_NDS_ROM; skipped without it). Platinum's files are stored
 * while it is converted, so for most of the import some of them are there: the tab going then, or the storage refusing a
 * file, must leave nothing that counts as a game; and a second import of the same ROM that stops leaves the first whole.
 */
import { expect, test, type Page } from '@playwright/test';
import type { ImportMessage, ImportRequest } from '../../packages/app/src/import-worker.ts';
import { SUPPORTED_ROMS } from '@opensinnoh/nds';
import { romSha1 } from '../rom.ts';
import { skipSetup } from './intro.ts';
import { strings } from '../../packages/app/src/strings/all.ts';

const ROM = process.env.OPENSINNOH_NDS_ROM;
test.skip(!ROM, 'OPENSINNOH_NDS_ROM is not set');

type Store = typeof import('../../packages/app/src/store.ts');

/** The files stored, and what the rows of the finished imports say. */
const stored = (page: Page) =>
  page.evaluate(async () => {
    const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
    const db = await store.openDb();
    const imports = await store.listImports(db);
    const files = await store.done(db.transaction('files').objectStore('files').count());
    for (const meta of imports) await store.checkImport(db, meta);
    db.close();
    return { files, imports: imports.map((m) => m.files) };
  });

/**
 * Runs the import worker itself on the ROM, up to its end or to `stop`: once it has come that far (0 to 1) it is stopped as
 * a closed tab stops it. `full`: the storage refuses every file from the 5,000th on.
 */
async function runWorker(page: Page, options: { stop?: number; full?: boolean }): Promise<ImportMessage> {
  await page.evaluate(() => {
    const input = Object.assign(document.createElement('input'), { type: 'file', id: 'own-rom' });
    document.body.append(input);
  });
  await page.locator('#own-rom').setInputFiles(ROM!);
  const last = await page.evaluate(
    ({ stop, full, language }) =>
      new Promise<ImportMessage>((resolve) => {
        const url = localStorage.getItem('test:import-worker')!;
        const refuse = `let n = 0; const put = IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.put = function (...a) { if (this.name === 'files' && ++n >= 5000) throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, a); };`;
        const started = `const early = []; self.onmessage = (e) => early.push(e); await import(${JSON.stringify(url)}); for (const e of early) self.onmessage(e);`;
        const worker = new Worker(URL.createObjectURL(new Blob([full ? refuse : '', started], { type: 'text/javascript' })), { type: 'module' });
        worker.onmessage = ({ data }: MessageEvent<ImportMessage>) => {
          if (data.type === 'progress' && !(stop && data.value >= stop)) return;
          worker.terminate();
          resolve(data);
        };
        const rom = document.querySelector<HTMLInputElement>('#own-rom')!.files![0]!;
        worker.postMessage({ rom, language, heartgold: false } satisfies ImportRequest);
      }),
    { ...options, language: SUPPORTED_ROMS[romSha1()]!.language },
  );
  await page.locator('#own-rom').evaluate((e) => e.remove());
  return last;
}

test('an import that stops halfway leaves no game, and none that was there is lost', async ({ page }) => {
  test.setTimeout(420_000);
  await skipSetup(page);
  await page.addInitScript(() => {
    const Own = Worker;
    window.Worker = class extends Own {
      constructor(url: string | URL, options?: WorkerOptions) {
        if (String(url).includes('import-worker')) localStorage.setItem('test:import-worker', new URL(url, location.href).href);
        super(url, options);
      }
    };
  });

  // The tab goes while the pictures are converted: thousands of files are stored, and the next start offers no game.
  await page.goto('/?preview');
  await page.locator('#rom-input').setInputFiles(ROM!);
  await expect.poll(async () => (await stored(page)).files, { timeout: 120_000 }).toBeGreaterThan(1000);
  expect((await stored(page)).imports).toEqual([]);
  await page.goto('/robots.txt');
  await page.goto('/');
  await expect(page.locator('#picker')).toBeVisible();
  await expect.poll(() => stored(page)).toEqual({ files: 0, imports: [] });

  // The storage is full halfway.
  expect(await runWorker(page, { full: true })).toEqual({ type: 'error', heading: strings('en').rom.notEnoughStorage, message: strings('en').rom.quota });
  expect(await stored(page)).toEqual({ files: 0, imports: [] });

  // A whole one, and the same again, stopped where the files of the first one were stored.
  expect((await runWorker(page, {})).type).toBe('done');
  const whole = await stored(page);
  expect(whole.imports).toEqual([whole.files]);
  await runWorker(page, { stop: 0.7 });
  expect(await stored(page)).toEqual(whole);
});
