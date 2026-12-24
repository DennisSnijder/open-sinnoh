import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { batchedReader, checkImport, connect, deleteImport, ImportIncompleteError, importKey, listImports, openDb, PACK_DATA_PATH, putFiles, putMeta, StorageAbortedError, storageRefused, storageWriteFailed, type ImportMeta } from './store.ts';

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

  it('a missing file, a different size or no pack data is an incomplete import', async () => {
    const db = await openDb();
    const key = importKey('b', 'v');
    const meta = await importPack(db, key, [['models/1.gltf', bytes(100)], ['models/2.gltf', bytes(50)]]);
    await expect(checkImport(db, { ...meta, files: meta.files + 1 })).rejects.toThrow(ImportIncompleteError);
    await expect(checkImport(db, { ...meta, files: meta.files + 1 })).rejects.toThrow(/2 of 4 files|3 of 4 files/);
    await expect(checkImport(db, { ...meta, bytes: meta.bytes + 1 })).rejects.toThrow(/bytes/);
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

  it('checks every size once, stores the mark, and then only counts the files', async () => {
    const db = await openDb();
    const key = importKey('d', 'v');
    // As the import worker (and every import before the mark) leaves it: no `checked`.
    const meta = await importPack(db, key, [['models/1.gltf', bytes(100)], ['models/2.gltf', bytes(50)]]);
    expect(meta.checked).toBeUndefined();
    const getAll = vi.spyOn(IDBObjectStore.prototype, 'getAll');
    const fileReads = () => getAll.mock.contexts.filter((store) => (store as IDBObjectStore).name === 'files').length;
    const checked = await checkImport(db, meta);
    expect(checked).toEqual({ ...meta, checked: true });
    expect(fileReads()).toBe(1);
    // The stored row carries the mark: the next start reads no Blob handles.
    const stored = (await listImports(db)).find((m) => m.key === key)!;
    expect(stored.checked).toBe(true);
    expect(await checkImport(db, stored)).toBe(stored);
    expect(fileReads()).toBe(1);
    getAll.mockRestore();
    // A marked import that lost a file, or its pack data, still fails.
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').delete([key, 'models/2.gltf']);
    await new Promise((resolve) => (tx.oncomplete = resolve));
    await expect(checkImport(db, stored)).rejects.toThrow('2 of 3 files');
    const swap = db.transaction('files', 'readwrite');
    swap.objectStore('files').delete([key, PACK_DATA_PATH]);
    swap.objectStore('files').put(new Blob([bytes(10)]), [key, 'zzz']);
    swap.objectStore('files').put(new Blob([bytes(10)]), [key, 'zzzz']);
    await new Promise((resolve) => (swap.oncomplete = resolve));
    await expect(checkImport(db, stored)).rejects.toThrow('no pack data');
    db.close();
  });

  it('an unmarked import whose sizes do not add up fails and stays unmarked', async () => {
    const db = await openDb();
    const meta = await importPack(db, importKey('e', 'v'), [['models/1.gltf', bytes(100)]]);
    await putMeta(db, { ...meta, bytes: meta.bytes + 1 });
    await expect(checkImport(db, { ...meta, bytes: meta.bytes + 1 })).rejects.toThrow(`${meta.bytes} of ${meta.bytes + 1} bytes`);
    expect((await listImports(db)).find((m) => m.key === meta.key)!.checked).toBeUndefined();
    db.close();
  });

  it('a write the browser aborts is a StorageAbortedError; failing to store the mark does not stop the start', async () => {
    const db = await openDb();
    const meta = await importPack(db, importKey('f', 'v'), [['models/1.gltf', bytes(100)]]);
    // Safari suspending the page: the transaction aborts with no failed request.
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore) {
      this.transaction.abort();
      return {} as IDBRequest<IDBValidKey>;
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(putMeta(db, meta)).rejects.toThrow(StorageAbortedError);
    expect(await checkImport(db, meta)).toEqual({ ...meta, checked: true });
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/could not store the import's check: .*aborted by the browser/));
    put.mockRestore();
    warn.mockRestore();
    expect((await listImports(db)).find((m) => m.key === meta.key)!.checked).toBeUndefined();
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
    expect(await checkImport(db, meta)).toMatchObject({ key: meta.key });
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
