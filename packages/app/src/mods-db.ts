/**
 * The mods a player installed from a file (Options › DATA), in their own IndexedDB database `lantern-nds-mods` (a new
 * name with the stored names' pre-rename prefix; the `lantern-nds` imports database is not touched):
 * - `mods`: one row per mod, keyed by pack id: its checked PackData (mod-install.ts), file count and bytes, and when.
 * - `files`: its asset files' bytes keyed `<pack id>/<path>` (the AssetRef `<pack id>:<path>`). Safari's private windows store
 *   no Blobs, which mods installed before 0.31 have there.
 * A mod is written and removed in one transaction over both stores, so a half-installed mod is never listed.
 */
import type { PackData } from '@opensinnoh/core';
import { committed, done, mimeOf, whole } from './store.ts';

const DB_NAME = 'lantern-nds-mods';
const DB_VERSION = 1;

export interface InstalledMod {
  id: string;
  pack: PackData;
  files: number;
  bytes: number;
  installedAt: string;
}

type Stored = Uint8Array<ArrayBuffer> | Blob;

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
  for (const [path, bytes] of assets) files.put(whole(bytes), `${id}/${path}`);
  tx.objectStore('mods').put(row);
  await committed(tx);
  return row;
}

/** An installed mod as it was put there, its files read whole (they outlive a new version put over them); null when it is not installed. */
export async function readInstalled(db: IDBDatabase, id: string): Promise<{ pack: PackData; assets: Map<string, Uint8Array> } | null> {
  const tx = db.transaction(['mods', 'files']);
  const files = tx.objectStore('files');
  const [row, keys, stored] = await Promise.all([
    done(tx.objectStore('mods').get(id) as IDBRequest<InstalledMod | undefined>),
    done(files.getAllKeys(filesOf(id))),
    done(files.getAll(filesOf(id)) as IDBRequest<Stored[]>),
  ]);
  if (!row) return null;
  const bytes = await Promise.all(stored.map(async (b) => (b instanceof Blob ? new Uint8Array(await b.arrayBuffer()) : b)));
  return { pack: row.pack, assets: new Map(keys.map((key, i) => [String(key).slice(id.length + 1), bytes[i]!])) };
}

export async function deleteInstalled(db: IDBDatabase, id: string): Promise<void> {
  const tx = db.transaction(['mods', 'files'], 'readwrite');
  tx.objectStore('files').delete(filesOf(id));
  tx.objectStore('mods').delete(id);
  await committed(tx);
}

export async function readInstalledFile(db: IDBDatabase, id: string, path: string): Promise<Blob | undefined> {
  const file = await done(db.transaction('files').objectStore('files').get(`${id}/${path}`) as IDBRequest<Stored | undefined>);
  return file && (file instanceof Blob ? file : new Blob([file], { type: mimeOf(path) }));
}
