/**
 * The upgrade steps on the real import (OPENSINNOH_NDS_ROM; packages/app/src/import-steps.ts): what the older importer
 * stored (tests/old-import.ts), upgraded, is what this one stores of the same ROM, byte for byte. Every step in the list is
 * tested by being in it. Run it with each language's ROM: a step may do another thing there.
 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { importPlatinum } from '@opensinnoh/importer';
import type { Step } from '../../packages/app/src/import-steps.ts';
import { UPGRADES, upgradePath, type Upgrade } from '../../packages/app/src/import-upgrades.ts';
import { IMPORTER_VERSION } from '../../packages/app/src/importer.ts';
import { checkImport, deleteImport, importKey, listImports, openDb, PACK_DATA_PATH, putFiles, putMeta } from '../../packages/app/src/store.ts';
import { upgradeImport } from '../../packages/app/src/upgrade-import.ts';
import { oldImport } from '../old-import.ts';
import { keptImport, ROM, romSha1 } from '../rom.ts';

type Files = [string, Uint8Array][];
const sha1 = (bytes: Uint8Array) => createHash('sha1').update(bytes).digest('hex');
const digests = (files: Files) => Object.fromEntries(files.map(([path, bytes]) => [path, sha1(bytes)]).sort(([a], [b]) => (a! < b! ? -1 : 1)));

describe.skipIf(!ROM)('an upgraded import is a fresh one (OPENSINNOH_NDS_ROM)', () => {
  /** This importer's whole import, as the app stores it. */
  const fresh = () =>
    keptImport<Files>('full', async () => {
      const { pack, assets } = await importPlatinum(new Uint8Array(readFileSync(ROM!)), () => {}, {});
      return [[PACK_DATA_PATH, new TextEncoder().encode(JSON.stringify(pack))], ...assets];
    });

  /** Stores `files` as the import of `path`'s first version, upgrades it, and compares. */
  async function compare(files: Files, path: readonly Upgrade[], steps?: Record<string, Step>): Promise<void> {
    const from = path[0]!.from;
    const image = path.some((s) => s.rom) ? new Uint8Array(readFileSync(ROM!)) : null;
    const rom = image && { size: image.length, sha1: romSha1(), read: (start: number, end: number) => image.slice(start, end) };
    // Only this import: another test's file in the same worker leaves its own.
    globalThis.indexedDB = new IDBFactory();
    const db = await openDb();
    const key = importKey(romSha1(), from);
    const meta = { key, romSha1: romSha1(), romName: 'Pokémon Platinum', importerVersion: from, ...(await putFiles(db, key, files)), importedAt: 'then' };
    await putMeta(db, meta);
    await upgradeImport(db, meta, path, rom, undefined, steps);
    const [upgraded] = await listImports(db);
    await checkImport(db, upgraded!);
    const stored: Files = [];
    const all = db.transaction('files').objectStore('files').openCursor();
    await new Promise<void>((resolve, reject) => {
      all.onerror = () => reject(all.error!);
      all.onsuccess = () => {
        if (!all.result) return resolve();
        stored.push([(all.result.key as string[])[1]!, all.result.value as Uint8Array]);
        all.result.continue();
      };
    });
    await deleteImport(db, key);
    db.close();
    const now = await fresh();
    expect(digests(stored)).toEqual(digests(now));
    expect(upgraded).toEqual({ ...meta, importerVersion: IMPORTER_VERSION, files: now.length, bytes: now.reduce((n, [, b]) => n + b.length, 0) });
  }

  it('reading the records and writing them again changes no byte', async () => {
    await compare(await fresh(), [{ from: 'platinum-same', to: IMPORTER_VERSION, rom: false }], { 'platinum-same': () => {} });
  }, 600_000);

  const steps: readonly Upgrade[] = UPGRADES;
  for (const { from } of steps.filter((s) => upgradePath(s.from, IMPORTER_VERSION)))
    it(`from ${from}`, async (test) => {
      const old = await oldImport(from).catch((e: Error) => {
        // A ROM that version did not take yet (a build added later) has no import of it to upgrade.
        if (e.message.includes('ImportError: Unsupported ROM')) return null;
        throw e;
      });
      if (!old) return test.skip();
      await compare(old, upgradePath(from, IMPORTER_VERSION)!);
    }, 900_000);
});
