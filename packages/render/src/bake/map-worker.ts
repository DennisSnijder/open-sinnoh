/**
 * The map's worker: builds chunks (bake.ts) and decodes textures off the page's thread, for the client (client.ts). It reads
 * the files that lie in the browser's storage itself and asks the page for the others.
 */
import type { AssetRef, StoredFiles } from '@opensinnoh/contracts';
import { Baker, type BakeJob, type Baked, type Piece } from './bake.ts';
import { setList } from './set-files.ts';

/** From the page. `field`: whose files, chunks and textures it is about: one asset source's. */
export type Ask =
  | { field: number; open: Readonly<Record<string, StoredFiles>> }
  | { field: number; bake: BakeJob; id: number }
  | { field: number; texture: AssetRef }
  | { field: number; set: AssetRef }
  | { field: number; rig: AssetRef }
  /** A file the page read for the worker, or could not. */
  | { field: number; file: AssetRef; blob: Blob | null }
  /** Evicted from the page's caches so future bakes re-send them. */
  | { field: number; forget: { textures?: readonly AssetRef[]; rigs?: readonly AssetRef[] } }
  | { field: number; close: true };
/** A failure; `file`: the one the page could not read, whose error it still has. */
export interface Failure {
  message: string;
  stack?: string;
  file?: AssetRef;
}
export type Answer = { field: number } & ({ baked: Baked; id: number } | { failed: Failure; id: number } | { ref: AssetRef; piece: Piece } | { ref: AssetRef; failed: Failure } | { read: AssetRef });

class FileError extends Error {
  constructor(readonly file: AssetRef) {
    super(`no file ${file}`);
  }
}
const failure = (e: unknown): Failure => ({ message: (e as Error).message, stack: (e as Error).stack, ...(e instanceof FileError ? { file: e.file } : {}) });

const post = (answer: Answer, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(answer, transfer);

interface Field {
  baker: Baker;
  arrived(ref: AssetRef, blob: Blob | null): void;
}
const fields = new Map<number, Field>();

function open(field: number, stored: Readonly<Record<string, StoredFiles>>): Field {
  const waiting = new Map<AssetRef, ((blob: Blob | null) => void)[]>();
  const fromPage = (ref: AssetRef) =>
    new Promise<Blob>((resolve, reject) => {
      const done = (blob: Blob | null) => (blob ? resolve(blob) : reject(new FileError(ref)));
      const others = waiting.get(ref);
      if (others) return void others.push(done);
      waiting.set(ref, [done]);
      post({ field, read: ref });
    });
  return {
    baker: new Baker(
      async (ref) => {
        const at = stored[ref.slice(0, ref.indexOf(':'))];
        // What storage does not give, the page asks for again: it can open a lost connection, and knows what to tell the player.
        return (at && (await fromStorage(at, ref.slice(ref.indexOf(':') + 1)).catch(() => null))) ?? fromPage(ref);
      },
      (ref, piece) => post({ field, ref, piece }, 'image' in piece ? [piece.image] : []),
    ),
    arrived(ref, blob) {
      for (const done of waiting.get(ref) ?? []) done(blob);
      waiting.delete(ref);
    },
  };
}

const databases = new Map<string, Promise<IDBDatabase>>();
function database(name: string): Promise<IDBDatabase> {
  let db = databases.get(name);
  if (!db) {
    db = new Promise((resolve, reject) => {
      const lost = () => void databases.delete(name);
      const request = indexedDB.open(name);
      // It is the page's to make.
      request.onupgradeneeded = () => request.transaction!.abort();
      request.onerror = () => (lost(), reject(request.error!));
      request.onsuccess = () => {
        request.result.onclose = lost;
        request.result.onversionchange = () => (lost(), request.result.close());
        resolve(request.result);
      };
    });
    databases.set(name, db);
  }
  return db;
}

type Read = { key: [string, string]; resolve: (blob: Blob | null) => void; reject: (e: unknown) => void };
const reads = new Map<string, Read[]>();
/** The files asked for in one go share a transaction: one for each queued in the browser (app store.ts `batchedReader`). */
async function fromStorage({ database: name, store, key }: StoredFiles, path: string): Promise<Blob | null> {
  const db = await database(name);
  return new Promise((resolve, reject) => {
    const read: Read = { key: [key, path], resolve, reject };
    const batch = reads.get(name + store);
    if (batch) return void batch.push(read);
    const all = [read];
    reads.set(name + store, all);
    setTimeout(() => {
      reads.delete(name + store);
      try {
        const files = db.transaction(store).objectStore(store);
        for (const r of all) {
          const request = files.get(r.key) as IDBRequest<Uint8Array<ArrayBuffer> | undefined>;
          request.onsuccess = () => r.resolve(request.result ? new Blob([request.result]) : null);
          request.onerror = () => r.reject(request.error);
        }
      } catch (e) {
        databases.delete(name);
        for (const r of all) r.reject(e);
      }
    });
  });
}

/** All of a chunk's attributes are in one buffer; the overhead index has its own. */
const buffersOf = ({ buffers, overhead }: Baked): Transferable[] => [...new Set([buffers[0]?.attributes.position, ...Object.values(overhead)].flatMap((a) => (ArrayBuffer.isView(a) ? [a.buffer as ArrayBuffer] : a && typeof a === 'object' && 'array' in a ? [a.array.buffer as ArrayBuffer] : [])))];

self.onmessage = ({ data }: MessageEvent<Ask>) => {
  const { field } = data;
  if ('open' in data) return void fields.set(field, open(field, data.open));
  if ('close' in data) return void fields.delete(field);
  const { baker, arrived } = fields.get(field)!;
  if ('file' in data) arrived(data.file, data.blob);
  else if ('forget' in data) baker.forget(data.forget);
  else if ('bake' in data)
    baker.bake(data.bake).then(
      (baked) => post({ field, id: data.id, baked }, buffersOf(baked)),
      (e: unknown) => post({ field, id: data.id, failed: failure(e) }),
    );
  else {
    const [ref, asked] = 'set' in data ? [setList(data.set), baker.set(data.set)] : 'rig' in data ? [data.rig, baker.sendRig(data.rig)] : [data.texture, baker.sendTexture(data.texture)];
    asked.catch((e: unknown) => post({ field, ref, failed: failure(e) }));
  }
};
