/**
 * IndexedDB storage (main thread and the import worker).
 * - `imports`: one meta row per imported pack (the base, and the optional HGSS asset pack with
 *   `addon` set), keyed `romSha1:importerVersion` of the importer that made it: an upgrade (upgrade-import.ts) keeps the
 *   key, and the row's `importerVersion` says what it is now. Written last, so an interrupted import never looks complete.
 * - `files`: the pack's files as bytes keyed [key, path]: its PackData JSON at PACK_DATA_PATH and its
 *   assets (models, textures, fonts) at their pack paths. Bytes, not Blobs: browsers keep each Blob in a file of its
 *   own on the disk, and most of the 16,000 are smaller than a disk block.
 * Saves are not here: they live in packages/game's IndexedDbSaveStore, database `lantern-nds-saves`. (Version 1 of this
 * database had an unused `saves` store; version 2 drops it.)
 */
import type { StoredFiles } from '@opensinnoh/contracts';

const DB_NAME = 'lantern-nds'; // pre-rename name, kept: players' stored data uses it
const DB_VERSION = 2;

/** The stored import is missing files or does not match its meta row. The message is for the player; the fix is to import the ROM again. */
export class ImportIncompleteError extends Error {
  constructor(
    /** What is missing or wrong, for the ROM page's re-import notice. */
    readonly detail: string,
  ) {
    super(`Your imported game data is incomplete (${detail}). Import your ROM again to repair it; your saves are kept.`);
  }
}

/**
 * The browser aborted a write with no failed request to blame: Safari does this when the page is suspended (sent to the
 * background, the phone locked) or closed, and a full device can show this way too.
 */
export class StorageAbortedError extends Error {
  override readonly name = 'StorageAbortedError';
  constructor() {
    super('IndexedDB transaction aborted by the browser (the page was suspended or closed, or storage is full)');
  }
}

/**
 * The browser refused a write for its own reasons, not a bug: no room (a QuotaExceededError) or an abort with no failed
 * request (StorageAbortedError). The player can act on it (free space, keep the page in front); a report cannot.
 */
export function storageRefused(e: unknown): boolean {
  return e instanceof StorageAbortedError || (e instanceof Error && e.name === 'QuotaExceededError');
}

/**
 * The browser's storage failed to write what it had accepted: an IndexedDB UnknownError, such as Chrome's "Failed to
 * write blobs (IOError)" when the device's disk fills up although the quota says there is room (the quota is a share of
 * the disk, not of its free space). The player can act on it (free space); a report says how often it happens.
 */
export function storageWriteFailed(e: unknown): boolean {
  return e instanceof Error && e.name === 'UnknownError';
}

export interface ImportMeta {
  key: string;
  romSha1: string;
  romName: string;
  importerVersion: string;
  files: number;
  bytes: number;
  importedAt: string;
  /**
   * An add-on pack (the HGSS asset pack, pack id `hgss`), not a base game; absent for the base import. The value is a
   * stored name from before the pack's rename (`hgss-followers`): it marks the kind of import, not the pack id.
   */
  addon?: 'hgss-followers';
  /**
   * The base game of a base import other than Platinum (`heartgold`, its own importer version); absent for Platinum's,
   * whose stored metas predate the field.
   */
  base?: 'heartgold';
}

/** Where the imported PackData JSON is stored (not a valid asset path). */
export const PACK_DATA_PATH = '@pack-data.json';

export const importKey = (romSha1: string, importerVersion: string): string => `${romSha1}:${importerVersion}`;

export function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

export function committed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new StorageAbortedError());
  });
}

/** The browser gives no access to a database (blocked site data, a broken profile), or another tab is in its way (`blocked`). */
export class StorageUnavailableError extends Error {
  override readonly name = 'StorageUnavailableError';
  constructor(
    cause: unknown,
    readonly blocked = false,
  ) {
    super((cause as Error).message, { cause });
  }
}

/** The database that could not be opened behind `e`, by its name: the saves' is the game package's (SaveStorageUnavailableError). */
export function storageUnavailable(e: unknown): { blocked: boolean } | null {
  for (let c = e; c instanceof Error; c = c.cause) if (c.name === 'StorageUnavailableError') return c as StorageUnavailableError;
  return null;
}

/** Opens a database, made or upgraded by `upgrade`; rejects with StorageUnavailableError. */
export function openDatabase(name: string, version: number, upgrade: (db: IDBDatabase, from: number) => void): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let gaveUp = false;
    const unavailable = (cause: unknown, blocked = false) => {
      gaveUp = true;
      reject(new StorageUnavailableError(cause, blocked));
    };
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(name, version);
    } catch (e) {
      // Blocked site data: some browsers throw at once.
      return unavailable(e);
    }
    req.onupgradeneeded = (e) => upgrade(req.result, e.oldVersion);
    req.onsuccess = () => {
      // The other tab let go after all: nobody waits for this one any more.
      if (gaveUp) return req.result.close();
      // A newer version of the app upgrading the database asks this connection to step aside.
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
    req.onerror = () => unavailable(req.error ?? new Error('IndexedDB open failed'));
    req.onblocked = () => unavailable(new Error('another tab holds the database'), true);
  });
}

export const openDb = (): Promise<IDBDatabase> =>
  openDatabase(DB_NAME, DB_VERSION, (db, from) => {
    if (from < 1) {
      db.createObjectStore('imports', { keyPath: 'key' });
      db.createObjectStore('files');
    } else if (from < 2) db.deleteObjectStore('saves');
  });

/** A database for a whole session: `use` runs an operation on its connection, on a new one when the browser dropped it. */
export interface Connection {
  /** Runs `op`; when the connection was lost it is opened again and `op` runs once more, so `op` must be safe to repeat. */
  use<T>(op: (db: IDBDatabase) => Promise<T>): Promise<T>;
  /** Closes it for good. */
  close(): void;
}

/**
 * What an operation on a connection the browser closed fails with: `transaction()` throws InvalidStateError, a request
 * under way ends with AbortError, and Safari answers UnknownError ("Connection to Indexed Database server lost").
 */
const connectionLost = (e: unknown): boolean => e instanceof Error && ['InvalidStateError', 'AbortError', 'UnknownError'].includes(e.name);

/** Opens a database with `open` (openDb, openModsDb) and keeps it usable: a phone can drop the connection of a page long in the background. */
export async function connect(open: () => Promise<IDBDatabase>): Promise<Connection> {
  let current = open();
  await current;
  let closed = false;
  return {
    async use(op) {
      const mine = current;
      try {
        return await op(await mine);
      } catch (e) {
        if (closed || !connectionLost(e)) throw e;
        // The first operation to find it lost opens it again; the others that fail with it use the same new one.
        if (current === mine) {
          console.warn(`storage connection lost, opening it again: ${(e as Error).message}`);
          mine.then((db) => db.close(), () => {});
          current = open();
        }
        return op(await current);
      }
    },
    close() {
      closed = true;
      current.then((db) => db.close(), () => {});
    },
  };
}

export async function listImports(db: IDBDatabase): Promise<ImportMeta[]> {
  return done(db.transaction('imports').objectStore('imports').getAll() as IDBRequest<ImportMeta[]>);
}

const MIME: Record<string, string> = { json: 'application/json', gltf: 'model/gltf+json', png: 'image/png', ir: 'text/plain' };
export const mimeOf = (path: string) => MIME[path.slice(path.lastIndexOf('.') + 1)] ?? 'application/octet-stream';

/** `data` with a buffer of its own: storing a view of a larger buffer would store all of that buffer. */
export const whole = (data: Uint8Array): Uint8Array => (data.byteLength === data.buffer.byteLength ? data : data.slice());

/** Writes files in batches (one transaction each) so a large pack does not sit in one huge transaction. */
export async function putFiles(db: IDBDatabase, key: string, files: Iterable<[string, Uint8Array]>, batchBytes = 16 * 1024 * 1024, onWritten: (files: number) => void = () => {}): Promise<{ files: number; bytes: number }> {
  let count = 0;
  let bytes = 0;
  let batch: [string, Uint8Array][] = [];
  let batchSize = 0;
  const flush = async () => {
    if (!batch.length) return;
    const tx = db.transaction('files', 'readwrite');
    const store = tx.objectStore('files');
    for (const [path, data] of batch) store.put(whole(data), [key, path]);
    await committed(tx);
    batch = [];
    batchSize = 0;
    onWritten(count);
  };
  for (const entry of files) {
    batch.push(entry);
    batchSize += entry[1].byteLength;
    count++;
    bytes += entry[1].byteLength;
    if (batchSize >= batchBytes) await flush();
  }
  await flush();
  return { files: count, bytes };
}

export async function putMeta(db: IDBDatabase, meta: ImportMeta): Promise<void> {
  const tx = db.transaction('imports', 'readwrite');
  tx.objectStore('imports').put(meta);
  await committed(tx);
}

/**
 * Changes a stored import where it is, in one transaction: all of it is written or nothing is. `files`: what changes (null:
 * removed); the rest is not touched. Nothing happens when the import is not as `from` says any more (another tab).
 */
export async function changeImport(db: IDBDatabase, from: ImportMeta, to: ImportMeta, files: ReadonlyMap<string, Uint8Array | null>): Promise<void> {
  const tx = db.transaction(['imports', 'files'], 'readwrite');
  const [imports, store] = [tx.objectStore('imports'), tx.objectStore('files')];
  // Not `committed`: of a transaction that a failed request ends, only its abort knows the reason.
  const written = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new StorageAbortedError());
  });
  const row = imports.get(from.key) as IDBRequest<ImportMeta | undefined>;
  row.onsuccess = () => {
    if (row.result?.importerVersion !== from.importerVersion) return;
    for (const [path, data] of files) {
      if (data) store.put(whole(data), [from.key, path]);
      else store.delete([from.key, path]);
    }
    imports.put(to);
  };
  await written;
}

/** Where the files of the import `key` are, for a worker that reads them itself. */
export const storedFiles = (key: string): StoredFiles => ({ database: DB_NAME, store: 'files', key });

/** One stored file, as the app's assets are handed out (contracts `AssetSource`). */
async function fileIn(files: IDBObjectStore, key: string, path: string): Promise<Blob | undefined> {
  const bytes = await done(files.get([key, path]) as IDBRequest<Uint8Array<ArrayBuffer> | undefined>);
  return bytes && new Blob([bytes], { type: mimeOf(path) });
}

export async function readFile(db: IDBDatabase, key: string, path: string): Promise<Blob | undefined> {
  return fileIn(db.transaction('files').objectStore('files'), key, path);
}

/**
 * `readFile` for many reads at once: the reads asked for in one task (a scene's models, then their buffers and textures)
 * share one transaction, and each resolves as its own request does, so decoding starts while the rest are read. A
 * transaction per file queued in the browser: a first visit's 130 reads took 160 ms each on average (up to 700 ms).
 */
export function batchedReader(db: Connection): (key: string, path: string) => Promise<Blob | undefined> {
  let queue: { key: string; path: string; resolve: (b: Blob | undefined) => void; reject: (e: unknown) => void }[] = [];
  // A message, not a timer: a timer in a background tab waits up to a second.
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    const batch = queue;
    queue = [];
    // Repeated on a new connection, a read that already has its answer keeps it (a promise settles once).
    db.use((d) => {
      const store = d.transaction('files').objectStore('files');
      return Promise.all(batch.map((r) => fileIn(store, r.key, r.path).then(r.resolve)));
    }).catch((e: unknown) => {
      for (const r of batch) r.reject(e);
    });
  };
  return (key, path) =>
    new Promise((resolve, reject) => {
      if (!queue.length) channel.port2.postMessage(null);
      queue.push({ key, path, resolve, reject });
    });
}

/** Meta first, so a half-deleted import is never offered. */
export async function deleteImport(db: IDBDatabase, key: string): Promise<void> {
  const tx = db.transaction(['imports', 'files'], 'readwrite');
  tx.objectStore('imports').delete(key);
  tx.objectStore('files').delete(IDBKeyRange.bound([key, ''], [key, '￿']));
  await committed(tx);
}

/**
 * Removes the files of an import that never finished: it was killed halfway (the tab closed, the phone took it), so no
 * meta row names them. Only while no import runs (import-lock.ts): one that does looks the same. Reads a key for each
 * import there is, and no file.
 */
export async function removeOrphans(db: IDBDatabase): Promise<void> {
  const known = new Set((await listImports(db)).map((m) => m.key));
  const orphans: string[] = [];
  const files = db.transaction('files').objectStore('files');
  let after: IDBKeyRange | null = null;
  for (;;) {
    const cursor: IDBCursor | null = await done(files.openKeyCursor(after));
    if (!cursor) break;
    const [key] = cursor.key as [string, string];
    if (!known.has(key)) orphans.push(key);
    after = IDBKeyRange.lowerBound([key, '\uffff'], true);
  }
  for (const key of orphans) await deleteImport(db, key);
}

/**
 * Checks one import against its meta row, on every start: every file is there (a count of the import's keys, which reads
 * no file) and so is the pack data. Throws ImportIncompleteError for a partial or missing import. The sizes need no
 * check: a file's bytes are one value in the database, there whole or not at all.
 */
export async function checkImport(db: IDBDatabase, meta: ImportMeta): Promise<void> {
  const store = db.transaction('files').objectStore('files');
  const [files, packData] = await Promise.all([done(store.count(IDBKeyRange.bound([meta.key, ''], [meta.key, '\uffff']))), done(store.count([meta.key, PACK_DATA_PATH]))]);
  if (files !== meta.files) throw new ImportIncompleteError(`${files} of ${meta.files} files`);
  if (!packData) throw new ImportIncompleteError('no pack data');
}
