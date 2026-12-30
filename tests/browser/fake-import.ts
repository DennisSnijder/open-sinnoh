/**
 * The ROM page's import worker, stood in for (no ROM needed): the page's `Worker` becomes a stub that records what
 * it was asked to import, and the spec sends the worker's messages (progress, done, error) when it wants them. So a
 * spec controls when an import finishes and can see the page before and after. The real worker runs in the ROM
 * specs (platinum.rom.spec.ts, storage.rom.spec.ts, followers.rom.spec.ts).
 */
import type { Page } from '@playwright/test';
import type { ImportMessage, ImportRequest } from '../../packages/app/src/import-worker.ts';
import type { ImportStep } from '../../packages/app/src/import-progress.ts';
import type { ImportMeta } from '../../packages/app/src/store.ts';

interface Fake {
  request: { name: string; addon: boolean } | null;
  onmessage: ((e: { data: ImportMessage }) => void) | null;
  onerror: ((e: { message: string | undefined }) => void) | null;
}
type FakeWindow = Window & { fakeImports: Fake[] };

/** Installs the stub before the page's scripts run. */
export async function fakeImportWorker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as FakeWindow;
    w.fakeImports = [];
    const RealWorker = window.Worker;
    class FakeWorker {
      request: Fake['request'] = null;
      onmessage: Fake['onmessage'] = null;
      onerror: Fake['onerror'] = null;
      constructor() {
        w.fakeImports.push(this);
      }
      postMessage(m: ImportRequest): void {
        this.request = { name: m.rom instanceof File ? m.rom.name : 'the kept ROM', addon: !!m.addon };
      }
      terminate(): void {}
    }
    // The map's and the mods' workers have names.
    (window as unknown as { Worker: unknown }).Worker = function (url: URL, options?: WorkerOptions) {
      return options?.name ? new RealWorker(url, options) : new FakeWorker();
    };
  });
}

/** The imports the page has started, in order. */
export const fakeImports = (page: Page) => page.evaluate(() => (window as unknown as FakeWindow).fakeImports.map((f) => f.request));

/** Waits until the page has started import `i` (the imports it replaces for being outdated are removed by then). */
export async function importStarted(page: Page, i: number): Promise<void> {
  await page.waitForFunction((i) => (window as unknown as FakeWindow).fakeImports[i]?.onmessage, i);
}

/** Import `i` sends a message. */
export async function sendImport(page: Page, i: number, m: ImportMessage): Promise<void> {
  await importStarted(page, i);
  await page.evaluate(([i, m]) => (window as unknown as FakeWindow).fakeImports[i as number]!.onmessage!({ data: m as ImportMessage }), [i, m] as const);
}

/** Import `i` is at `step`, `value` (0 to 1) of the whole. */
export const importProgress = (page: Page, i: number, step: ImportStep, value: number) => sendImport(page, i, { type: 'progress', step, value });

/** The worker of import `i` ends with an error event: `message` as the browser gives it (none for a script it could not load). */
export async function crashImport(page: Page, i: number, message?: string): Promise<void> {
  await importStarted(page, i);
  await page.evaluate(([i, message]) => (window as unknown as FakeWindow).fakeImports[i as number]!.onerror!({ message }), [i, message] as const);
}

/** Import `i` finishes with `meta`, the row of an import the spec has stored. */
export const importDoneAs = (page: Page, i: number, meta: ImportMeta): Promise<void> => sendImport(page, i, { type: 'done', ms: 14_000, meta });

/** Import `i` finishes (a base game, or the HeartGold add-on). Nothing is stored: the meta names no stored files. */
export function importDone(page: Page, i: number, addon = false): Promise<void> {
  const sha1 = (addon ? 'a' : 'b').repeat(40);
  return sendImport(page, i, {
    type: 'done',
    ms: 14_000,
    meta: {
      key: `${sha1}:fake`,
      romSha1: sha1,
      romName: addon ? 'Pokémon HeartGold Version (USA)' : 'Pokémon Platinum Version (USA)',
      importerVersion: 'fake',
      files: 1,
      bytes: 1,
      importedAt: new Date(0).toISOString(),
      ...(addon ? { addon: 'hgss-followers' as const } : {}),
    },
  });
}

/**
 * A file the size of nothing much: it passes the page's size check (the stub never reads it). `code` is the game code in
 * its header (`CPUE` Platinum, `IPKE` HeartGold, `IPGE` SoulSilver, `IPKF` and `IPGJ` releases we do not support), which the page sends it to its place by.
 */
export function fakeRom(code: 'CPUE' | 'IPKE' | 'IPGE' | 'IPKF' | 'IPGJ' | '' = 'CPUE', name = { CPUE: 'platinum.nds', IPKE: 'heartgold.nds', IPGE: 'soulsilver.nds', IPKF: 'heartgold.nds', IPGJ: 'soulsilver.nds', '': 'file.nds' }[code]): { name: string; mimeType: string; buffer: Buffer } {
  const buffer = Buffer.alloc(4096);
  buffer.write(code, 0x0c, 'latin1');
  return { name, mimeType: 'application/octet-stream', buffer };
}
