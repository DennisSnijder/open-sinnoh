import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { IndexedDbSaveStore } from '@opensinnoh/game';
import { unlessImporting, whileImporting } from './import-lock.ts';
import { batchedReader, checkImport, connect, deleteImport, done, ImportIncompleteError, importKey, listImports, openDb, PACK_DATA_PATH, putFiles, putMeta, readFile, removeOrphans, StorageAbortedError, storageRefused, storageUnavailable, storageWriteFailed, type ImportMeta } from './store.ts';

const bytes = (n: number) => new Uint8Array(n).fill(7);
const metaFor = (key: string, files: number, size: number): ImportMeta => ({ key, romSha1: 'abc', romName: 'Test ROM', importerVersion: 'v', files, bytes: size, importedAt: 'now' });

async function importPack(db: IDBDatabase, key: string, extra: [string, Uint8Array][]): Promise<ImportMeta> {
  const written = await putFiles(db, key, [[PACK_DATA_PATH, bytes(10)], ...extra]);
  const meta = { ...metaFor(key, written.files, written.bytes) };
  await putMeta(db, meta);
  return meta;
}

describe('import integrity', () => {
  it('a complete import passes, and so does one for a key that shares a prefix with another', async () => {
    const db = await openDb();
    const a = await importPack(db, importKey('a', 'v'), [['models/1.gltf', bytes(100)]]);
    await importPack(db, importKey('a', 'v2'), [['models/1.gltf', bytes(5)]]);
    await checkImport(db, a);
    db.close();
  });

  it('a missing file or no pack data is an incomplete import', async () => {
    const db = await openDb();
    const key = importKey('b', 'v');
    const meta = await importPack(db, key, [['models/1.gltf', bytes(100)], ['models/2.gltf', bytes(50)]]);
    await expect(checkImport(db, { ...meta, files: meta.files + 1 })).rejects.toThrow(ImportIncompleteError);
    await expect(checkImport(db, { ...meta, files: meta.files + 1 })).rejects.toThrow(/2 of 4 files|3 of 4 files/);
    // The pack data row is gone but the count still matches another file.
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').delete([key, PACK_DATA_PATH]);
    tx.objectStore('files').put(new Blob([bytes(10)]), [key, 'zzz']);
    await new Promise((resolve) => (tx.oncomplete = resolve));
    await expect(checkImport(db, meta)).rejects.toThrow(/no pack data/);
    db.close();
  });

  it('a deleted import is gone from the list and the store', async () => {
    const db = await openDb();
    const meta = await importPack(db, importKey('c', 'v'), []);
    await deleteImport(db, meta.key);
    expect((await listImports(db)).find((m) => m.key === meta.key)).toBeUndefined();
    await expect(checkImport(db, meta)).rejects.toThrow(ImportIncompleteError);
    db.close();
  });

  it('reads no file to check an import', async () => {
    const db = await openDb();
    const meta = await importPack(db, importKey('d', 'v'), [['models/1.gltf', bytes(100)]]);
    const reads = (['get', 'getAll'] as const).map((m) => vi.spyOn(IDBObjectStore.prototype, m));
    await checkImport(db, meta);
    for (const r of reads) {
      expect(r).not.toHaveBeenCalled();
      r.mockRestore();
    }
    db.close();
  });

  it('a file is stored as its own bytes, not as a Blob nor with the buffer it is a view of, and read back typed', async () => {
    const db = await openDb();
    const key = importKey('e', 'v');
    const big = new Uint8Array(1000).map((_, i) => i);
    await putFiles(db, key, [['ui2d/a.png', big.subarray(10, 14)]]);
    const stored: unknown = await done(db.transaction('files').objectStore('files').get([key, 'ui2d/a.png']));
    expect(stored).toBeInstanceOf(Uint8Array);
    expect((stored as Uint8Array).buffer.byteLength).toBe(4);
    const read = (await readFile(db, key, 'ui2d/a.png'))!;
    expect(read.type).toBe('image/png');
    expect([...new Uint8Array(await read.arrayBuffer())]).toEqual([10, 11, 12, 13]);
    expect(await readFile(db, key, 'ui2d/b.png')).toBeUndefined();
    db.close();
  });

  it('a write the browser aborts is a StorageAbortedError', async () => {
    const db = await openDb();
    // Safari suspending the page: the transaction aborts with no failed request.
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore) {
      this.transaction.abort();
      return {} as IDBRequest<IDBValidKey>;
    });
    await expect(putFiles(db, importKey('f', 'v'), [['models/1.gltf', bytes(100)]])).rejects.toThrow(StorageAbortedError);
    put.mockRestore();
    db.close();
  });

  it('a removal the browser refuses (no room, or an abort) is storageRefused and leaves the import whole', async () => {
    const db = await openDb();
    const meta = await importPack(db, importKey('g', 'old'), [['models/1.gltf', bytes(100)]]);
    // A full device: the transaction aborts with the browser's QuotaExceededError as its error.
    const quota = new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    // The browser aborts the transaction once its requests have run, as a commit that finds no room does.
    const original = IDBObjectStore.prototype.delete;
    const made = new WeakMap<IDBTransaction, number>();
    let error: DOMException | undefined = quota;
    const del = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (this: IDBObjectStore, query: IDBValidKey | IDBKeyRange) {
      const tx = this.transaction;
      const req = original.call(this, query);
      const n = (made.get(tx) ?? 0) + 1;
      made.set(tx, n);
      req.addEventListener('success', () => {
        if (made.get(tx) !== n) return;
        if (error) Object.defineProperty(tx, 'error', { value: error });
        tx.abort();
      });
      return req;
    });
    const refused = await deleteImport(db, meta.key).catch((e: unknown) => e);
    expect(refused).toBe(quota);
    expect(storageRefused(refused)).toBe(true);
    // Safari's abort with no failed request.
    error = undefined;
    const stopped = await deleteImport(db, meta.key).catch((e: unknown) => e);
    expect(stopped).toBeInstanceOf(StorageAbortedError);
    expect(storageRefused(stopped)).toBe(true);
    del.mockRestore();
    expect(storageRefused(new Error('IndexedDB transaction failed'))).toBe(false);
    await checkImport(db, meta);
    db.close();
  });

  it("a write the device fails (Chrome's Failed to write blobs (IOError), a full disk) is storageWriteFailed", async () => {
    const db = await openDb();
    // Sentry OPEN-SINNOH-F: the files' commit fails with the browser's UnknownError as the transaction's error.
    const failed = new DOMException('Failed to write blobs (IOError)', 'UnknownError');
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore) {
      Object.defineProperty(this.transaction, 'error', { value: failed });
      this.transaction.abort();
      return {} as IDBRequest<IDBValidKey>;
    });
    const thrown = await putFiles(db, importKey('h', 'v'), [['models/1.gltf', bytes(100)]]).catch((e: unknown) => e);
    put.mockRestore();
    expect(thrown).toBe(failed);
    expect(storageWriteFailed(thrown)).toBe(true);
    expect(storageRefused(thrown)).toBe(false);
    expect(storageWriteFailed(new StorageAbortedError())).toBe(false);
    expect(storageWriteFailed(new Error('IndexedDB transaction failed'))).toBe(false);
    db.close();
  });
});

describe('what a killed import left', () => {
  it('its files go, those of every import with a meta row stay, and no file is read', async () => {
    const db = await openDb();
    const kept = [await importPack(db, importKey('k1', 'v'), [['a.png', bytes(3)]]), await importPack(db, importKey('k3', 'v'), [['z.png', bytes(3)]])];
    for (const sha of ['k0', 'k2', 'k4']) await putFiles(db, importKey(sha, 'v'), [['a.png', bytes(5)], ['models/1.gltf', bytes(5)]]);
    const get = vi.spyOn(IDBObjectStore.prototype, 'get');
    await removeOrphans(db);
    expect(get).not.toHaveBeenCalled();
    get.mockRestore();
    for (const sha of ['k0', 'k2', 'k4']) expect(await readFile(db, importKey(sha, 'v'), 'a.png'), sha).toBeUndefined();
    for (const meta of kept) await checkImport(db, meta);
    db.close();
  });

  it('waits while an import writes, in this tab or another, and is not run at all by a browser that cannot tell', async () => {
    const run = vi.fn(async () => {});
    vi.stubGlobal('navigator', {});
    await unlessImporting(run);
    expect(await whileImporting(async () => 5)).toBe(5);
    expect(run).not.toHaveBeenCalled();
    // The browser's locks, as far as these two use them.
    let shared = 0;
    const locks = {
      async request(_name: string, o: { mode?: string; ifAvailable?: boolean }, body: (lock: object | null) => Promise<unknown>) {
        if (o.ifAvailable) return body(shared ? null : {});
        shared++;
        try {
          return await body({});
        } finally {
          shared--;
        }
      },
    };
    vi.stubGlobal('navigator', { locks });
    await whileImporting(() => unlessImporting(run));
    expect(run).not.toHaveBeenCalled();
    await unlessImporting(run);
    expect(run).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

describe('a browser that gives no access to its storage', () => {
  it('is told from every other error, whatever wraps it, and by the save database too', async () => {
    const open = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });
    const e = await openDb().catch((err: unknown) => err);
    const saves = await new IndexedDbSaveStore('x').get('main').catch((err: unknown) => err);
    open.mockRestore();
    expect(storageUnavailable(e)).toMatchObject({ blocked: false, message: 'The operation is insecure.' });
    expect(storageUnavailable(new Error('the start failed', { cause: saves }))).toMatchObject({ blocked: false });
    expect(storageUnavailable(new Error('no'))).toBeNull();
    // Another tab in the way.
    const req = {} as IDBOpenDBRequest;
    const blocked = vi.spyOn(indexedDB, 'open').mockImplementation(() => (queueMicrotask(() => req.onblocked!(new Event('blocked') as IDBVersionChangeEvent)), req));
    expect(storageUnavailable(await openDb().catch((err: unknown) => err))).toMatchObject({ blocked: true });
    blocked.mockRestore();
  });
});

describe('batched reads', () => {
  it('reads asked for in one task share one transaction, each with its own result', async () => {
    const db = await connect(openDb);
    const key = importKey('f', 'v');
    await db.use((d) => putFiles(d, key, [['a.png', bytes(1)], ['b.png', bytes(2)], ['c.png', bytes(3)]]));
    const read = batchedReader(db);
    const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction');
    const first = await Promise.all([read(key, 'a.png'), read(key, 'b.png'), read(key, 'missing.png'), read(key, 'c.png')]);
    expect(first.map((b) => b?.size)).toEqual([1, 2, undefined, 3]);
    expect(transaction).toHaveBeenCalledTimes(1);
    // A later task's reads: a transaction of their own.
    expect((await read(key, 'b.png'))!.size).toBe(2);
    expect(transaction).toHaveBeenCalledTimes(2);
    transaction.mockRestore();
    db.close();
  });

  it('a read after the page closed the database fails, and so does every read of its batch', async () => {
    const db = await connect(openDb);
    const read = batchedReader(db);
    db.close();
    const results = await Promise.allSettled([read('k', 'a.png'), read('k', 'b.png')]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
  });
});

describe('a connection the browser drops', () => {
  /** `connect(openDb)` with every connection it opened, for the test to drop. */
  async function droppable() {
    const opened: IDBDatabase[] = [];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const open = vi.fn(async () => {
      const db = await openDb();
      opened.push(db);
      return db;
    });
    return { db: await connect(open), open, drop: () => opened.at(-1)!.close(), warn };
  }

  it('is opened again once for all the reads that lost it, and again the next time', async () => {
    const { db, open, drop, warn } = await droppable();
    const key = importKey('g', 'v');
    await db.use((d) => putFiles(d, key, [['a.png', bytes(1)], ['b.png', bytes(2)]]));
    const read = batchedReader(db);
    drop();
    const both = await Promise.all([read(key, 'a.png'), read(key, 'b.png'), db.use(listImports)]);
    expect([both[0]?.size, both[1]?.size]).toEqual([1, 2]);
    expect(open).toHaveBeenCalledTimes(2);
    drop();
    expect((await read(key, 'a.png'))?.size).toBe(1);
    expect(open).toHaveBeenCalledTimes(3);
    warn.mockRestore();
    db.close();
  });

  it('retries once only, tries again at the next read, and passes any other failure on', async () => {
    const { db, open, drop, warn } = await droppable();
    const gone = new DOMException('Connection to Indexed Database server lost', 'UnknownError');
    open.mockRejectedValueOnce(gone);
    drop();
    await expect(db.use(listImports)).rejects.toBe(gone);
    await expect(db.use(listImports)).resolves.toBeInstanceOf(Array);
    const calls = open.mock.calls.length;
    await expect(db.use(async () => Promise.reject(new ImportIncompleteError('x')))).rejects.toThrow(ImportIncompleteError);
    expect(open).toHaveBeenCalledTimes(calls);
    warn.mockRestore();
    db.close();
  });
});
