/** An upgrade of a stored import: what it writes, and that whatever stops it leaves the import whole, old or new. */
import 'fake-indexeddb/auto';
import type { PackData } from '@opensinnoh/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Step } from './import-steps.ts';
import type { Upgrade } from './import-upgrades.ts';
import { jsonBytes } from './json-bytes.ts';
import { checkImport, done, importKey, listImports, openDb, PACK_DATA_PATH, putFiles, putMeta, StorageAbortedError, storageRefused, type ImportMeta } from './store.ts';
import { upgradeImport } from './upgrade-import.ts';

const bytes = (n: number, fill = 7) => new Uint8Array(n).fill(fill);
const text = (id: string, words: string) => ({ id: `platinum:${id}`, text: words });
const packOf = (...texts: ReturnType<typeof text>[]) => ({ manifest: { id: 'platinum', name: 'P', version: '1' }, registries: { texts, newGame: [{ id: 'platinum:NEW_GAME', money: 3000 }] } }) as unknown as PackData;

let n = 0;
/** Stores an import made by `version`. */
async function imported(db: IDBDatabase, pack: PackData, assets: [string, Uint8Array][], version = 'a'): Promise<ImportMeta> {
  const romSha1 = `rom-${n++}`;
  const key = importKey(romSha1, version);
  const size = await putFiles(db, key, [[PACK_DATA_PATH, jsonBytes(pack)], ...assets]);
  const meta = { key, romSha1, romName: 'Test ROM', importerVersion: version, ...size, importedAt: 'then' };
  await putMeta(db, meta);
  return meta;
}
const row = async (db: IDBDatabase, key: string) => (await listImports(db)).find((m) => m.key === key);
/** Every file of an import, as text. */
async function filesOf(db: IDBDatabase, key: string): Promise<Record<string, string>> {
  const store = db.transaction('files').objectStore('files');
  const range = IDBKeyRange.bound([key, ''], [key, '\uffff']);
  const [keys, values] = await Promise.all([done(store.getAllKeys(range)), done(store.getAll(range) as IDBRequest<Uint8Array[]>)]);
  return Object.fromEntries(keys.map((k, i) => [(k as string[])[1]!, Buffer.from(values[i]!).toString('latin1')]));
}

const PATH: Upgrade[] = [{ from: 'a', to: 'b', rom: false }, { from: 'b', to: 'c', rom: false }];
const STEPS: Record<string, Step> = {
  a({ pack, put, remove }) {
    pack.registries.texts = pack.registries.texts!.filter((t) => t.id !== 'platinum:old');
    put('new.png', bytes(30, 1));
    remove('gone.png');
  },
  async b({ pack, read, put }) {
    // It sees what the step before it left.
    const [first] = await read('new.png');
    put('changed.png', bytes(5, first! + 1));
    (pack.registries.newGame![0] as unknown as { money: number }).money = 1;
    await expect(read('gone.png')).rejects.toThrow('missing gone.png');
  },
};
const old = packOf(text('old', 'x'), text('kept', 'Pokémon ♀'));
const ASSETS: [string, Uint8Array][] = [['changed.png', bytes(100)], ['gone.png', bytes(10)], ['same.png', bytes(1000)]];

afterEach(() => vi.restoreAllMocks());

describe('an upgrade of a stored import', () => {
  it('leaves what the new importer would have stored, under the same key, and writes only what changed', async () => {
    const db = await openDb();
    const meta = await imported(db, old, ASSETS);
    const puts = vi.spyOn(IDBObjectStore.prototype, 'put');
    await upgradeImport(db, meta, PATH, null, undefined, STEPS);
    expect(puts.mock.calls.map(([, key]) => (key as string[] | undefined)?.[1])).toEqual(['new.png', 'changed.png', PACK_DATA_PATH, undefined]);

    const fresh = packOf(text('kept', 'Pokémon ♀'));
    (fresh.registries.newGame![0] as unknown as { money: number }).money = 1;
    const made = await imported(db, fresh, [['changed.png', bytes(5, 2)], ['new.png', bytes(30, 1)], ['same.png', bytes(1000)]], 'c');
    expect(await filesOf(db, meta.key)).toEqual(await filesOf(db, made.key));
    const upgraded = await row(db, meta.key);
    expect(upgraded).toEqual({ ...meta, importerVersion: 'c', files: made.files, bytes: made.bytes });
    await checkImport(db, upgraded!);
    db.close();
  });

  /** Runs an upgrade that must fail, and looks that the import is the old one, whole. */
  async function failing(steps = STEPS): Promise<unknown> {
    const db = await openDb();
    const meta = await imported(db, old, ASSETS);
    const before = await filesOf(db, meta.key);
    const e: unknown = await upgradeImport(db, meta, PATH, null, undefined, steps).then(() => 'it went through', (e: unknown) => e);
    vi.restoreAllMocks();
    expect(await row(db, meta.key)).toEqual(meta);
    expect(await filesOf(db, meta.key)).toEqual(before);
    db.close();
    return e;
  }

  it('that throws in a later step changes nothing', async () => {
    const e = await failing({ ...STEPS, b: () => Promise.reject(new Error('a bug')) });
    expect((e as Error).message).toBe('a bug');
  });

  it('that the browser stops at any of its writes, the last one included, changes nothing', async () => {
    const { put } = IDBObjectStore.prototype;
    for (let at = 1; at <= 4; at++) {
      let seen = 0;
      // The page suspended or killed, or no room: the whole transaction goes.
      vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
        if (this.transaction.objectStoreNames.length < 2) return put.apply(this, args);
        const req = put.apply(this, args);
        if (++seen === at) req.addEventListener('success', () => this.transaction.abort());
        return req;
      });
      // The import the test makes is stored before the first of them.
      const e = await failing();
      expect(e, `write ${at}`).toBeInstanceOf(StorageAbortedError);
      expect(storageRefused(e)).toBe(true);
    }
  });

  it('without its pack data is a failure of the import', async () => {
    const db = await openDb();
    const meta = await imported(db, old, ASSETS);
    await done(db.transaction('files', 'readwrite').objectStore('files').delete([meta.key, PACK_DATA_PATH]));
    await expect(upgradeImport(db, meta, PATH, null, undefined, STEPS)).rejects.toThrow('no pack data');
    db.close();
  });

  it('in two tabs at once is done once, and the later one is no failure', async () => {
    const db = await openDb();
    const meta = await imported(db, old, ASSETS);
    await Promise.all([upgradeImport(db, meta, PATH, null, undefined, STEPS), upgradeImport(db, meta, PATH, null, undefined, STEPS)]);
    const after = await filesOf(db, meta.key);
    expect((await row(db, meta.key))!.importerVersion).toBe('c');
    // A tab that read the row before the other was through: its steps meet the new records.
    await upgradeImport(db, meta, PATH, null, undefined, { ...STEPS, a: () => Promise.reject(new Error('not the records it knows')) });
    await upgradeImport(db, meta, PATH, null, undefined, STEPS);
    expect(await filesOf(db, meta.key)).toEqual(after);
    db.close();
  });

  it('of an import that is removed meanwhile puts nothing back', async () => {
    const db = await openDb();
    const meta = await imported(db, old, ASSETS);
    const { deleteImport } = await import('./store.ts');
    await upgradeImport(db, meta, PATH, null, undefined, { ...STEPS, b: () => deleteImport(db, meta.key) });
    expect(await row(db, meta.key)).toBeUndefined();
    expect(await filesOf(db, meta.key)).toEqual({});
    db.close();
  });
});
