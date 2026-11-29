/**
 * The mods a player installed from a file (Options › DATA), in their own IndexedDB database `lantern-nds-mods` (a new
 * name with the stored names' pre-rename prefix; the `lantern-nds` imports database is not touched):
 * - `mods`: one row per mod, keyed by pack id: its checked PackData (mod-install.ts), file count and bytes, and when.
 * - `files`: its asset files as Blobs keyed `<pack id>/<path>` (the AssetRef `<pack id>:<path>`).
 * A mod is written and removed in one transaction over both stores, so a half-installed mod is never listed.
 */
import type { PackData } from '@opensinnoh/core';
import { committed, done, mimeOf } from './store.ts';

const DB_NAME = 'lantern-nds-mods';
const DB_VERSION = 1;

export interface InstalledMod {
  id: string;
  pack: PackData;
  files: number;
  bytes: number;
  installedAt: string;
}

export function openModsDb(): Promise<IDBDatabase> {
  const req = indexedDB.open(DB_NAME, DB_VERSION);
  req.onupgradeneeded = () => {
    req.result.createObjectStore('mods', { keyPath: 'id' });
    req.result.createObjectStore('files');
  };
  return new Promise((resolve, reject) => {
    req.onsuccess = () => {
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
    req.onblocked = () => reject(new Error('OpenSinnoh is open in another tab and blocks a storage update. Close the other tabs and reload.'));
  });
}

/** The keys of one mod's files: `<id>/` and everything after it. */
const filesOf = (id: string) => IDBKeyRange.bound(`${id}/`, `${id}/￿`);

export async function listInstalled(db: IDBDatabase): Promise<InstalledMod[]> {
  return done(db.transaction('mods').objectStore('mods').getAll() as IDBRequest<InstalledMod[]>);
}

/** Stores a checked mod and its files, replacing an installed one with the same id (its old files go). */
export async function putInstalled(db: IDBDatabase, pack: PackData, assets: ReadonlyMap<string, Uint8Array>, now = new Date()): Promise<InstalledMod> {
  const id = pack.manifest.id;
  const row: InstalledMod = { id, pack, files: assets.size, bytes: [...assets.values()].reduce((n, b) => n + b.byteLength, 0), installedAt: now.toISOString() };
  const tx = db.transaction(['mods', 'files'], 'readwrite');
  const files = tx.objectStore('files');
  files.delete(filesOf(id));
  for (const [path, bytes] of assets) files.put(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mimeOf(path) }), `${id}/${path}`);
  tx.objectStore('mods').put(row);
  await committed(tx);
  return row;
}

export async function deleteInstalled(db: IDBDatabase, id: string): Promise<void> {
  const tx = db.transaction(['mods', 'files'], 'readwrite');
  tx.objectStore('files').delete(filesOf(id));
  tx.objectStore('mods').delete(id);
  await committed(tx);
}

export async function readInstalledFile(db: IDBDatabase, id: string, path: string): Promise<Blob | undefined> {
  return done(db.transaction('files').objectStore('files').get(`${id}/${path}`) as IDBRequest<Blob | undefined>);
}
