/**
 * Seeds a browser context with the ROM import, as if the player had picked the ROM: its row is written through the app's
 * own store (packages/app/src/store.ts), with the same key and meta, and its files are read from the run's cached import
 * (tests/rom.ts) on the test server (served-import.ts). Specs that need the imported game but do not test the import use
 * this; platinum.rom.spec.ts keeps the real in-browser import (desktop), and `stored` writes the files to IndexedDB too,
 * for specs about storage or without a network.
 */
import { basename } from 'node:path';
import type { Page } from '@playwright/test';
import { HGSS_ROMS, SUPPORTED_ROMS } from '@opensinnoh/nds';
import { ADDON_VERSION, HEARTGOLD_VERSION, IMPORTER_VERSION } from '../../packages/app/src/importer.ts';
import { PACK_DATA_PATH } from '../../packages/app/src/store.ts';
import { HGSS_STAND_IN } from '../hgss-stand-in.ts';
import { TEST_IMPORTS } from '../../tools/test-imports.ts';
import { hgssCacheDir, hgssSha1 } from '../hgss-rom.ts';
import { romCacheDir, romFullFiles, romSha1 } from '../rom.ts';
import { quietLeaving } from './engine.ts';
import { SETUP_DONE } from './intro.ts';
import { serveImport } from './served-import.ts';

const ROUTE = '/__test-rom-import';
/** Bytes per transfer: the DevTools pipe takes at most 100 MB per message (base64 included). */
const PART_BYTES = 16 * 1024 * 1024;

type Store = typeof import('../../packages/app/src/store.ts');

/** Gives the page's context the import. Navigates the page (to a static pack endpoint). */
export async function seedRomImport(page: Page, options: { stored?: boolean } = {}): Promise<void> {
  const files = options.stored ? romFullFiles() : `tests/${basename(romCacheDir())}/full.v8`;
  const sha1 = romSha1();
  await writeImport(page, files, { romSha1: sha1, romName: SUPPORTED_ROMS[sha1]!.name, importerVersion: IMPORTER_VERSION });
  // The setup's answers too (onboarding.spec.ts tests the setup): the title goes straight to the main menu.
  await page.evaluate((entries) => {
    for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
  }, SETUP_DONE);
}

/** Puts what importer `version` made of the ROM (tests/old-import.ts) in the place of the import, stored as a player's is. Navigates the page. */
export async function seedOldImport(page: Page, version: string, files: [string, Uint8Array][]): Promise<void> {
  const sha1 = romSha1();
  await writeImport(page, files, { romSha1: sha1, romName: SUPPORTED_ROMS[sha1]!.name, importerVersion: version });
  await page.evaluate(
    async ({ version, STORE }) => {
      const store = (await new Function('u', 'return import(u)')(STORE)) as Store;
      const db = await store.openDb();
      for (const m of await store.listImports(db)) if (m.importerVersion !== version) await store.deleteImport(db, m.key);
      db.close();
    },
    { version, STORE },
  );
}

/**
 * Seeds the HeartGold base game (OPENSINNOH_HGSS_ROM; the run's cached full import, tests/hgss-rom.ts) as the game's
 * picker leaves it with the HeartGold preview on, and the setup answered. Navigates the page.
 */
export async function seedHgssImport(page: Page): Promise<void> {
  const sha1 = hgssSha1();
  await writeImport(page, `tests-hgss/${basename(hgssCacheDir())}/full.v8`, { romSha1: sha1, romName: SUPPORTED_ROMS[sha1]!.name, importerVersion: HEARTGOLD_VERSION, base: 'heartgold' });
  // The HeartGold preview on (packages/app/src/heartgold-preview.ts), and the setup answered.
  await page.evaluate((entries) => {
    for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
  }, { ...SETUP_DONE, 'lantern-nds:heartgold-preview': '1' });
}

/**
 * A Platinum import's stand-in (no Platinum ROM): a meta row and a pack file that is never read, so the app sees two
 * games and asks which to play. Choosing it would fail; heartgold.rom.spec.ts chooses HeartGold.
 */
export async function seedPlatinumStandIn(page: Page): Promise<void> {
  const [sha1, rom] = Object.entries(SUPPORTED_ROMS).find(([, r]) => r.base === 'platinum')!;
  await writeImport(page, [[PACK_DATA_PATH, new TextEncoder().encode('{}')]], { romSha1: sha1, romName: rom.name, importerVersion: IMPORTER_VERSION });
}

type Meta = { romSha1: string; romName: string; importerVersion: string; addon?: 'hgss-followers'; base?: 'heartgold' };

/** The browser-test build exposes the app's store as a module (a Function, so the test transpiler leaves the import alone). */
const STORE = '/__test/store.js';

/** Writes an import's meta row (store.ts) and its files, or for a cached import's path has the server give them. Navigates the page. */
async function writeImport(page: Page, files: [string, Uint8Array][] | string, meta: Meta): Promise<void> {
  await quietLeaving(page.context());
  // Any same-origin page will do; this one boots nothing.
  await page.goto('/__opensinnoh/packs.json');
  const key = await page.evaluate(
    async ({ sha1, version, STORE }) => {
      const store = (await new Function('u', 'return import(u)')(STORE)) as Store;
      const key = store.importKey(sha1, version);
      const db = await store.openDb();
      await store.deleteImport(db, key);
      db.close();
      return key;
    },
    { sha1: meta.romSha1, version: meta.importerVersion, STORE },
  );
  let size: { files: number; bytes: number };
  if (typeof files === 'string') {
    const url = `${TEST_IMPORTS}/${files}`;
    size = await page.evaluate(async (url) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: ${res.status} ${await res.text()}`);
      return (await res.json()) as { files: number; bytes: number };
    }, url);
    await serveImport(page.context(), { key, url, files: size.files });
  } else {
    await putFiles(page, key, files);
    size = { files: files.length, bytes: files.reduce((n, [, b]) => n + b.byteLength, 0) };
  }
  const row = { key, ...meta, ...size, importedAt: new Date().toISOString() };
  await page.evaluate(
    async ({ row, STORE }) => {
      const store = (await new Function('u', 'return import(u)')(STORE)) as Store;
      const db = await store.openDb();
      await store.putMeta(db, row);
      db.close();
    },
    { row, STORE },
  );
}

/** Writes files as the import worker does, in parts the DevTools pipe takes. */
async function putFiles(page: Page, key: string, files: [string, Uint8Array][]): Promise<void> {
  const parts: [string, Uint8Array][][] = [[]];
  let size = 0;
  for (const file of files) {
    if (size + file[1].byteLength > PART_BYTES && parts.at(-1)!.length) {
      parts.push([]);
      size = 0;
    }
    parts.at(-1)!.push(file);
    size += file[1].byteLength;
  }
  await page.route(`**${ROUTE}/*`, (route) => {
    const part = parts[Number(new URL(route.request().url()).pathname.split('/').pop())]!;
    return route.fulfill({ body: Buffer.concat(part.map(([, bytes]) => bytes)), contentType: 'application/octet-stream' });
  });
  for (const [n, part] of parts.entries()) {
    await page.evaluate(
      async ({ key, STORE, url, index }) => {
        const store = (await new Function('u', 'return import(u)')(STORE)) as Store;
        const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
        let at = 0;
        const files = index.map(([path, size]): [string, Uint8Array] => [path, bytes.subarray(at, (at += size))]);
        if (at !== bytes.length) throw new Error(`seed: ${bytes.length} bytes for ${at} indexed`);
        const db = await store.openDb();
        await store.putFiles(db, key, files);
        db.close();
      },
      { key, STORE, url: `${ROUTE}/${n}`, index: part.map(([path, bytes]) => [path, bytes.byteLength] as const) },
    );
  }
  await page.unroute(`**${ROUTE}/*`);
}

/**
 * Seeds the HGSS asset pack (OPENSINNOH_HGSS_ROM) as the ROM page's add-on picker leaves it: the add-on's full import,
 * Johto included (the run's cached import). Call after `seedRomImport`.
 */
export async function seedHgssAddon(page: Page): Promise<void> {
  if (!process.env.OPENSINNOH_HGSS_ROM) throw new Error('seedHgssAddon: OPENSINNOH_HGSS_ROM is not set');
  const sha1 = hgssSha1();
  await writeImport(page, `tests-hgss/${basename(hgssCacheDir())}/addon-full.v8`, { romSha1: sha1, romName: HGSS_ROMS[sha1]!.name, importerVersion: ADDON_VERSION, addon: 'hgss-followers' });
}

/**
 * Seeds the HGSS asset pack's stand-in (tests/hgss-stand-in.ts: its manifest, no records; no HeartGold ROM) as the
 * add-on import, so the bundled mods that need it can be turned on. Call after `seedRomImport`. `importerVersion`: the
 * importer it was made by.
 */
export async function seedHgssStandIn(page: Page, importerVersion: string = ADDON_VERSION): Promise<void> {
  const files: [string, Uint8Array][] = [[PACK_DATA_PATH, new TextEncoder().encode(JSON.stringify(HGSS_STAND_IN))]];
  await writeImport(page, files, { romSha1: 'f'.repeat(40), romName: 'HeartGold (stand-in)', importerVersion, addon: 'hgss-followers' });
}
