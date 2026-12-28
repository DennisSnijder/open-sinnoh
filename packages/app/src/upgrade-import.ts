/**
 * Upgrades the stored imports of older importer versions (import-upgrades.ts), in the import worker. An import is changed
 * where it is, under the key it was stored with, in one transaction: the pack's records, the assets the steps changed and
 * the row that says which version it is. So at every moment it is wholly the old one or wholly the new one, whatever ends
 * the page, and only what changes is written, not a second copy of the 120 MB.
 */
import { release, type HashedRom } from '@opensinnoh/nds';
import type { PackData } from '@opensinnoh/core';
import { STEPS, type Step, type StoredImport } from './import-steps.ts';
import type { Upgrade } from './import-upgrades.ts';
import { jsonBytes } from './json-bytes.ts';
import { changeImport, done, ImportIncompleteError, listImports, PACK_DATA_PATH, type ImportMeta } from './store.ts';

/**
 * Runs `path` over the import `meta`. `onProgress`: 0 to 1. Another tab may do the same, or remove the import, meanwhile:
 * then this one changes nothing.
 */
export async function upgradeImport(db: IDBDatabase, meta: ImportMeta, path: readonly Upgrade[], rom: HashedRom | null, onProgress: (share: number) => void = () => {}, steps: Record<string, Step> = STEPS): Promise<void> {
  const stored = (file: string) => done(db.transaction('files').objectStore('files').get([meta.key, file]) as IDBRequest<Uint8Array | undefined>);
  try {
    const json = await stored(PACK_DATA_PATH);
    if (!json) throw new ImportIncompleteError('no pack data');
    const was = json.length;
    onProgress(0.1);
    const pack = JSON.parse(new TextDecoder().decode(json)) as PackData;
    release([json.buffer]);
    onProgress(0.4);
    /** The assets the steps changed; null: removed. */
    const changed = new Map<string, Uint8Array | null>();
    const files: StoredImport = {
      pack,
      async read(file) {
        const bytes = changed.has(file) ? changed.get(file) : await stored(file);
        if (!bytes) throw new ImportIncompleteError(`missing ${file}`);
        return bytes;
      },
      put: (file, bytes) => void changed.set(file, bytes),
      remove: (file) => void changed.set(file, null),
    };
    for (const step of path) await steps[step.from]!(files, rom);
    onProgress(0.5);
    const to = { ...meta, importerVersion: path.at(-1)!.to };
    for (const [file, bytes] of changed) {
      const old = await stored(file);
      to.files += (bytes ? 1 : 0) - (old ? 1 : 0);
      to.bytes += (bytes?.length ?? 0) - (old?.length ?? 0);
    }
    const next = jsonBytes(pack);
    to.bytes += next.length - was;
    onProgress(0.8);
    await changeImport(db, meta, to, changed.set(PACK_DATA_PATH, next));
    onProgress(1);
  } catch (e) {
    // What another tab changed under it is no failure: its own is stored.
    if ((await listImports(db)).some((m) => m.key === meta.key && m.importerVersion === meta.importerVersion)) throw e;
  }
}
