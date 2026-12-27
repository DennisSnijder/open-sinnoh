import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { NotASaveError } from './save-errors.ts';
import { IndexedDbSaveStore, SaveStorageFullError, SaveStorageUnavailableError, saveFileName, saveFromJson, saveToJson } from './storage.ts';

const save = { format: 'lantern-nds-save', version: 1, savedAt: '2026-10-14T08:00:00.000Z', state: { names: { player: 'Ari', rival: 'Bo' } } } as unknown as SaveEnvelope;

describe('save storage', () => {
  it('puts, lists, gets and removes slots in IndexedDB', async () => {
    const store = new IndexedDbSaveStore('opensinnoh-test');
    await store.put('slot-1', save);
    expect(await store.list()).toEqual([{ slot: 'slot-1', savedAt: save.savedAt, player: 'Ari' }]);
    expect(saveFromJson((await store.get('slot-1'))!)).toEqual(save);
    await store.remove('slot-1');
    expect(await store.get('slot-1')).toBeUndefined();
    expect(await store.list()).toEqual([]);
  });

  it('a malformed row fails the listing loudly', async () => {
    const store = new IndexedDbSaveStore('opensinnoh-test-bad');
    await store.put('bad', { ...save, state: {} } as unknown as SaveEnvelope);
    await expect(store.list()).rejects.toThrow('save slot "bad" is malformed');
  });

  it('opens a lost connection again, once, and the call goes through', async () => {
    const store = new IndexedDbSaveStore('opensinnoh-test-lost');
    await store.put('main', save);
    // The connection dies under the store (iOS, after a long time in the background): every transaction on it throws.
    const lose = () => (store as unknown as { handle: IDBDatabase }).handle.close();
    lose();
    expect(saveFromJson((await store.get('main'))!)).toEqual(save);
    lose();
    const newer = { ...save, savedAt: '2026-10-15T08:00:00.000Z' };
    await Promise.all([store.put('main', newer), store.get('main'), store.put('other', save)]);
    expect(saveFromJson((await store.get('main'))!)).toEqual(newer);
    // Still failing on a new connection: the error is told.
    const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => {
      throw new DOMException('Connection to Indexed Database server lost', 'UnknownError');
    });
    await expect(store.put('main', save)).rejects.toThrow('server lost');
    expect(transaction).toHaveBeenCalledTimes(2);
    transaction.mockRestore();
  });

  it('a failed open is not kept: the next call opens again', async () => {
    const open = vi.fn(indexedDB.open.bind(indexedDB));
    const store = new IndexedDbSaveStore('opensinnoh-test-open', { open } as unknown as IDBFactory);
    for (let i = 0; i < 2; i++)
      open.mockImplementationOnce(() => {
        const req = { error: new DOMException('no', 'UnknownError') } as unknown as IDBOpenDBRequest;
        queueMicrotask(() => req.onerror?.(new Event('error')));
        return req;
      });
    await expect(store.get('main')).rejects.toThrow('no');
    await store.put('main', save);
    expect(saveFromJson((await store.get('main'))!)).toEqual(save);
  });

  it('a change of nothing is done at once', async () => {
    const store = new IndexedDbSaveStore('opensinnoh-test-nothing');
    await store.change({});
    await store.put('main', save);
    await store.change({});
    expect(saveFromJson((await store.get('main'))!)).toEqual(save);
  });

  it('steps aside when another tab upgrades the database, and says so when it is the one that waits', async () => {
    const name = 'opensinnoh-test-aside';
    const store = new IndexedDbSaveStore(name);
    await store.put('main', save);
    // Another tab's newer version: without the handler its open stays blocked for as long as this page lives.
    const newer = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(name, 2);
      req.onsuccess = () => resolve(req.result);
      req.onblocked = () => reject(new Error('blocked'));
    });
    newer.close();
    // The other way round: the browser says the open waits for another tab.
    const late = { close: vi.fn() };
    const req = { result: late } as unknown as IDBOpenDBRequest;
    const waiting = new IndexedDbSaveStore(name, { open: () => (queueMicrotask(() => req.onblocked!(new Event('blocked') as IDBVersionChangeEvent)), req) } as unknown as IDBFactory);
    const error = await waiting.get('main').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SaveStorageUnavailableError);
    expect((error as SaveStorageUnavailableError).blocked).toBe(true);
    // It opens after all: nobody waits any more, so it is not left open in the way of others.
    req.onsuccess!(new Event('success'));
    expect(late.close).toHaveBeenCalled();
  });

  it('saves again after it stepped aside for one that asked and changed nothing', async () => {
    const name = 'opensinnoh-test-back';
    const store = new IndexedDbSaveStore(name);
    await store.put('main', save);
    await new Promise<void>((resolve) => {
      const req = indexedDB.open(name, 2);
      // The upgrade is given up: the database stays as it was.
      req.onupgradeneeded = () => req.transaction!.abort();
      req.onerror = (e) => (e.preventDefault(), resolve());
    });
    await store.put('second', save);
    expect((await store.list()).map((s) => s.slot)).toEqual(['main', 'second']);
  });

  it('a browser that gives no access says so by name, at once or by an error; one with no room is still the full disk', async () => {
    const refusing = (error: DOMException, throws: boolean) =>
      new IndexedDbSaveStore('x', {
        open: () => {
          if (throws) throw error;
          const req = { error } as unknown as IDBOpenDBRequest;
          queueMicrotask(() => req.onerror?.(new Event('error')));
          return req;
        },
      } as unknown as IDBFactory);
    for (const throws of [true, false])
      await expect(refusing(new DOMException('denied', 'SecurityError'), throws).get('main')).rejects.toMatchObject({ name: 'StorageUnavailableError', message: 'denied', blocked: false });
    await expect(refusing(new DOMException('no room', 'QuotaExceededError'), false).put('main', save)).rejects.toThrow(SaveStorageFullError);
  });

  it('exports and imports JSON files', () => {
    expect(saveFromJson(saveToJson(save))).toEqual(save);
    expect(saveFileName(save)).toBe('opensinnoh-Ari-20261014T080000.json');
    expect(() => saveFromJson('{oops')).toThrow(/not an OpenSinnoh save \(it is not JSON/);
    expect(() => saveFromJson('{oops')).toThrow(NotASaveError);
  });

  it('a full disk says so and leaves the old slot as it was', async () => {
    const store = new IndexedDbSaveStore('opensinnoh-test-quota');
    await store.put('main', save);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('no room', 'QuotaExceededError');
    });
    const newer = { ...save, savedAt: '2026-10-15T08:00:00.000Z' };
    await expect(store.put('main', newer)).rejects.toThrow(SaveStorageFullError);
    await expect(store.put('main', newer)).rejects.toThrow(/previous save is kept/);
    put.mockRestore();
    expect(saveFromJson((await store.get('main'))!)).toEqual(save);
    await store.put('main', newer);
    expect(saveFromJson((await store.get('main'))!)).toEqual(newer);
  });

  it("Safari's bare abort on a full device (no error on the transaction) is the same full-disk message, and the old slot stays", async () => {
    const store = new IndexedDbSaveStore('opensinnoh-test-bare-abort');
    await store.put('main', save);
    const commit = vi.spyOn(IDBTransaction.prototype, 'commit').mockImplementation(function (this: IDBTransaction) {
      this.abort();
    });
    await expect(store.put('main', { ...save, savedAt: '2026-10-15T08:00:00.000Z' })).rejects.toThrow(SaveStorageFullError);
    commit.mockRestore();
    expect(saveFromJson((await store.get('main'))!)).toEqual(save);
  });

  it('any other write failure is not turned into the full-disk message', async () => {
    const store = new IndexedDbSaveStore('opensinnoh-test-other');
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('closed', 'InvalidStateError');
    });
    await expect(store.put('main', save)).rejects.not.toThrow(SaveStorageFullError);
    put.mockRestore();
  });
});
