/**
 * An import the page reads from the browser tests' server (tools/test-imports.ts) instead of from IndexedDB. Writing its
 * 16,000 files took 2.7 s a spec on an idle machine, 8 s in a full run, most of it for files the spec never reads.
 *
 * Only the reads of the `files` store change (packages/app/src/store.ts: `readFile`, `batchedReader`, `checkImport`): what
 * IndexedDB does not hold for a served import comes from the server. The import's row is a real one, so the app finds,
 * replaces and removes it as any other; an import it writes itself is read from IndexedDB.
 */
import type { BrowserContext } from '@playwright/test';

interface ServedImport {
  key: string;
  /** The import on the server, without a file. */
  url: string;
  files: number;
}

/** Serves an import to the pages the context opens from now on. */
export async function serveImport(context: BrowserContext, served: ServedImport): Promise<void> {
  await context.addInitScript((add) => {
    const w = window as unknown as { __servedImports?: Map<string, typeof add> };
    if (w.__servedImports) return void w.__servedImports.set(add.key, add);
    const imports = (w.__servedImports = new Map([[add.key, add]]));

    const servedBy = (store: IDBObjectStore, key: unknown) =>
      store.name === 'files' && store.transaction.db.name === 'lantern-nds' && Array.isArray(key) ? imports.get(key[0] as string) : undefined;
    /** `real`, unless it found nothing: then `other`'s value. As much of a request as store.ts `done` uses. */
    const orElse = <T>(real: IDBRequest<T>, other: () => Promise<T>): IDBRequest<T> => {
      const req = { result: undefined, error: null, onsuccess: null, onerror: null } as { result: unknown; error: unknown; onsuccess: (() => void) | null; onerror: (() => void) | null };
      const succeed = (value: unknown) => {
        req.result = value;
        req.onsuccess?.();
      };
      const fail = (error: unknown) => {
        req.error = error;
        req.onerror?.();
      };
      real.onsuccess = () => (real.result ? succeed(real.result) : void other().then(succeed, fail));
      real.onerror = () => fail(real.error);
      return req as unknown as IDBRequest<T>;
    };

    const { get, count } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.get = function (key) {
      const from = servedBy(this, key);
      if (!from) return get.call(this, key);
      return orElse(get.call(this, key), async () => {
        const res = await fetch(`${from.url}/${encodeURIComponent((key as string[])[1]!)}`);
        if (!res.ok) throw new Error(`${res.url}: ${res.status} ${await res.text()}`);
        if (res.status === 204) return undefined;
        const bytes = new Uint8Array(await res.arrayBuffer());
        const length = res.headers.get('content-length');
        if (bytes.length !== Number(length)) throw new Error(`${res.url}: ${bytes.length} bytes of ${length} arrived`);
        return bytes;
      });
    };
    IDBObjectStore.prototype.count = function (key) {
      const range = key instanceof IDBKeyRange;
      const from = servedBy(this, range ? key.lower : key);
      if (!from) return count.call(this, key);
      return orElse(count.call(this, key), async () => (range ? from.files : 1));
    };
  }, served);
}
