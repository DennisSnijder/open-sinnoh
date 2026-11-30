/**
 * Seeds a browser context with the ROM import, as if the player had picked the ROM: the files the import
 * worker writes (from the run's cached import, tests/rom.ts) go into IndexedDB through the app's own store
 * (packages/app/src/store.ts), with the same key and meta. Specs that need the imported game but do not
 * test the import use this; platinum.rom.spec.ts keeps the real in-browser import (desktop).
 */
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { HGSS_ROMS, SUPPORTED_ROMS } from '@opensinnoh/nds';
import { importHgssFollowers, platinumSpeciesOf } from '@opensinnoh/importer';
import { ADDON_VERSION, HEARTGOLD_VERSION, IMPORTER_VERSION } from '../../packages/app/src/importer.ts';
import { PACK_DATA_PATH } from '../../packages/app/src/store.ts';
import { HGSS_STAND_IN } from '../hgss-stand-in.ts';
import { hgssFullFiles, hgssSha1 } from '../hgss-rom.ts';
import { romFullFiles, romSha1 } from '../rom.ts';
import { SETUP_DONE } from './intro.ts';

const ROUTE = '/__test-rom-import';
/** Bytes per transfer: the DevTools pipe takes at most 100 MB per message (base64 included). */
const PART_BYTES = 16 * 1024 * 1024;

type Store = typeof import('../../packages/app/src/store.ts');

/** Writes the import into the page's origin. Navigates the page (to a static pack endpoint). */
export async function seedRomImport(page: Page): Promise<void> {
  const files = romFullFiles();
  const sha1 = romSha1();
  await writeImport(page, files, { romSha1: sha1, romName: SUPPORTED_ROMS[sha1]!.name, importerVersion: IMPORTER_VERSION });
  // The setup's answers too (onboarding.spec.ts tests the setup): the title goes straight to the main menu.
  await page.evaluate((entries) => {
    for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
  }, SETUP_DONE);
}

/**
 * Seeds the HeartGold base game (OPENSINNOH_HGSS_ROM; the run's cached full import, tests/hgss-rom.ts) as the game's
 * picker leaves it with the HeartGold preview on, and the setup answered. Navigates the page.
 */
export async function seedHgssImport(page: Page): Promise<void> {
  const sha1 = hgssSha1();
  await writeImport(page, hgssFullFiles(), { romSha1: sha1, romName: SUPPORTED_ROMS[sha1]!.name, importerVersion: HEARTGOLD_VERSION, base: 'heartgold' });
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

/**
 * Writes an import's files and its meta row (store.ts), as the import worker does, in parts the DevTools pipe takes.
 * Navigates the page (to a static pack endpoint).
 */
async function writeImport(page: Page, files: [string, Uint8Array][], meta: { romSha1: string; romName: string; importerVersion: string; addon?: 'hgss-followers'; base?: 'heartgold' }): Promise<void> {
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
  // Any same-origin page will do; this one boots nothing.
  await page.goto('/__opensinnoh/packs.json');
  // The browser-test build exposes the app's store as a module (a Function, so the test transpiler leaves the import alone).
  const STORE = '/__test/store.js';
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
  const row = { key, ...meta, files: files.length, bytes: files.reduce((n, [, b]) => n + b.byteLength, 0), importedAt: new Date().toISOString() };
  await page.evaluate(
    async ({ row, STORE }) => {
      const store = (await new Function('u', 'return import(u)')(STORE)) as Store;
      const db = await store.openDb();
      await store.putMeta(db, row);
      db.close();
    },
    { row, STORE },
  );
  await page.unroute(`**${ROUTE}/*`);
}

let hgss: Promise<{ files: [string, Uint8Array][]; sha1: string; name: string }> | null = null;

/**
 * Seeds the HGSS asset pack (OPENSINNOH_HGSS_ROM) as the ROM page's add-on picker leaves it: the add-on's import,
 * made once per worker in Node (importer `importHgssFollowers`). Call after `seedRomImport`.
 */
export async function seedHgssAddon(page: Page): Promise<void> {
  const rom = process.env.OPENSINNOH_HGSS_ROM;
  if (!rom) throw new Error('seedHgssAddon: OPENSINNOH_HGSS_ROM is not set');
  hgss ??= (async () => {
    const { pack, assets, rom: id } = await importHgssFollowers(new Uint8Array(readFileSync(rom)), platinumSpeciesOf);
    const files: [string, Uint8Array][] = [[PACK_DATA_PATH, new TextEncoder().encode(JSON.stringify(pack))], ...assets];
    return { files, sha1: Object.entries(HGSS_ROMS).find(([, r]) => r === id)![0], name: id.name };
  })();
  const { files, sha1, name } = await hgss;
  await writeImport(page, files, { romSha1: sha1, romName: name, importerVersion: ADDON_VERSION, addon: 'hgss-followers' });
}

/**
 * Seeds the HGSS asset pack's stand-in (tests/hgss-stand-in.ts: its manifest, no records; no HeartGold ROM) as the
 * add-on import, so the bundled mods that need it can be turned on. Call after `seedRomImport`.
 */
export async function seedHgssStandIn(page: Page): Promise<void> {
  const files: [string, Uint8Array][] = [[PACK_DATA_PATH, new TextEncoder().encode(JSON.stringify(HGSS_STAND_IN))]];
  await writeImport(page, files, { romSha1: 'f'.repeat(40), romName: 'HeartGold (stand-in)', importerVersion: ADDON_VERSION, addon: 'hgss-followers' });
}
