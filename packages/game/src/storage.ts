/**
 * Save storage: IndexedDB slots (browser) and JSON file export/import. Stored saves are validated by
 * `game.load` like any other untrusted input.
 */
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { NotASaveError } from './save-errors.ts';

const STORE = 'saves';

export interface SaveSlot {
  slot: string;
  savedAt: string;
  player: string;
}

/** The browser has no room for the save. The slot still holds the previous save. */
export class SaveStorageFullError extends Error {
  constructor(cause: unknown) {
    super('Your browser is out of storage space, so this save was not written. Your previous save is kept. Free some space on your device, then save again.', { cause });
  }
}

/**
 * The browser gives no access to the save database (blocked site data, a broken profile, `blocked`: another tab is in the
 * way). `name` is the app's (its store.ts), which looks for it in whatever stopped a start.
 */
export class SaveStorageUnavailableError extends Error {
  override readonly name = 'StorageUnavailableError';
  constructor(
    cause: unknown,
    readonly blocked = false,
  ) {
    super((cause as Error).message, { cause });
  }
}

/** A transaction the browser aborted with no failed request to blame (Safari does this on a full device). */
class TransactionAbortedError extends Error {
  constructor() {
    super('IndexedDB transaction aborted');
  }
}

/** The device has no room: a QuotaExceededError, or Safari's abort without one (a bare abort, or an AbortError). */
function deviceRefused(e: unknown): boolean {
  if (e instanceof SaveStorageUnavailableError) return deviceRefused(e.cause);
  return e instanceof TransactionAbortedError || (e instanceof DOMException && (e.name === 'QuotaExceededError' || e.name === 'AbortError'));
}

export class IndexedDbSaveStore {
  private db: Promise<IDBDatabase> | undefined;
  /** The open connection, once the open has resolved. */
  private handle: IDBDatabase | undefined;

  constructor(
    private readonly name = 'lantern-nds', // legacy name (the app passes `lantern-nds-saves`)
    private readonly factory: IDBFactory = globalThis.indexedDB,
  ) {}

  private open(): Promise<IDBDatabase> {
    return (this.db ??= new Promise((resolve, reject) => {
      let gaveUp = false;
      const unavailable = (cause: unknown, blocked = false) => {
        gaveUp = true;
        reject(new SaveStorageUnavailableError(cause, blocked));
      };
      let req: IDBOpenDBRequest;
      try {
        req = this.factory.open(this.name, 1);
      } catch (e) {
        // Blocked site data: some browsers throw at once.
        return unavailable(e);
      }
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => {
        // The other tab let go after all: nobody waits for this one any more.
        if (gaveUp) return req.result.close();
        this.handle = req.result;
        // The browser ended the connection (its database process died, the site's data was cleared): the next call opens a new one.
        this.handle.onclose = () => this.close();
        // A newer version of the app, or a removal of the database, asks this connection to step aside.
        this.handle.onversionchange = () => this.close();
        resolve(this.handle);
      };
      req.onerror = () => unavailable(req.error ?? new Error('IndexedDB open failed'));
      req.onblocked = () => unavailable(new Error('another tab holds the save database'), true);
    }));
  }

  /** Closes the connection (the page is going away); a later call opens it again. */
  close(): void {
    this.handle?.close();
    this.handle = undefined;
    this.db = undefined;
  }

  /**
   * Runs `op`'s requests in one transaction and answers with the one it returns. A connection the browser lost (iOS after a long time in the background, with no
   * `close` event) fails every call until a new one is opened: a failure that is not the device's refusal gets one, once.
   */
  private async run<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const opened = this.open();
    try {
      return await this.request(await opened, mode, op);
    } catch (e) {
      if (deviceRefused(e)) throw e;
      console.warn(`the save database failed, opening it again: ${(e as Error).message}`);
      // Another call may have opened a new one meanwhile.
      if (this.db === opened) this.close();
      return this.request(await this.open(), mode, op);
    }
  }

  /** Resolves after the transaction commits. */
  private request<T>(db: IDBDatabase, mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      // Strict: a save that says it is written is on the disk, not in a cache that a power cut empties.
      const tx = db.transaction(STORE, mode, { durability: 'strict' });
      const req = op(tx.objectStore(STORE));
      // At once, not when the request's event has been handled: a page that is going away handles no more events.
      if (mode === 'readwrite') tx.commit();
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error ?? req.error ?? new Error('IndexedDB transaction failed'));
      tx.onabort = () => reject(tx.error ?? new TransactionAbortedError());
    });
  }

  /** Writes the slot in one transaction: a failure (a full disk included) leaves the old save as it was. */
  async put(slot: string, save: SaveEnvelope): Promise<void> {
    await this.change({ [slot]: saveToJson(save) });
  }

  /** Writes several slots' JSON (null: empties the slot) in one transaction: all of them or, on a failure, none. */
  async change(slots: Readonly<Record<string, string | null>>): Promise<void> {
    // A transaction without a request has nothing to answer with.
    if (!Object.keys(slots).length) return;
    try {
      await this.run('readwrite', (s) => Object.entries(slots).map(([slot, json]): IDBRequest => (json === null ? s.delete(slot) : s.put(json, slot))).at(-1)!);
    } catch (e) {
      if (deviceRefused(e)) throw new SaveStorageFullError(e);
      throw e;
    }
  }

  /** The stored JSON text (pass it to `saveFromJson` and `game.load`), or undefined. */
  async get(slot: string): Promise<string | undefined> {
    return (await this.run('readonly', (s) => s.get(slot))) as string | undefined;
  }

  async list(): Promise<SaveSlot[]> {
    const keys = (await this.run('readonly', (s) => s.getAllKeys())) as string[];
    const out: SaveSlot[] = [];
    for (const slot of keys.sort()) {
      const text = await this.get(slot);
      if (text === undefined) continue; // removed since getAllKeys
      const env = saveFromJson(text) as { savedAt?: unknown; state?: { names?: { player?: unknown } } } | null;
      const savedAt = env?.savedAt;
      const player = env?.state?.names?.player;
      if (typeof savedAt !== 'string' || typeof player !== 'string') throw new Error(`save slot "${slot}" is malformed (no savedAt or player name)`);
      out.push({ slot, savedAt, player });
    }
    return out;
  }

  async remove(slot: string): Promise<void> {
    await this.run('readwrite', (s) => s.delete(slot));
  }
}

export function saveToJson(save: SaveEnvelope): string {
  return JSON.stringify(save, null, 1) + '\n';
}

/** Parses an imported save file; shape and ids are checked by `game.load`. */
export function saveFromJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (e) {
    throw new NotASaveError(`This file is not an OpenSinnoh save (it is not JSON: ${(e as Error).message}).`, { cause: e });
  }
}

export function saveFileName(save: SaveEnvelope): string {
  const stamp = save.savedAt.replace(/[^0-9T]/g, '').slice(0, 15);
  return `opensinnoh-${save.state.names.player.replace(/[^\p{L}\p{N}_-]/gu, '') || 'save'}-${stamp}.json`;
}
