import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { NotASaveError } from './save-errors.ts';
import { IndexedDbSaveStore, SaveStorageFullError, saveFileName, saveFromJson, saveToJson } from './storage.ts';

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
