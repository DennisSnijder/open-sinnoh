/**
 * Import worker: receives the picked ROM file, verifies it, runs the importer (packages/importer importPlatinum)
 * and writes the base pack (PackData JSON + assets) straight into IndexedDB, so the pack never crosses back to the page.
 *
 * Memory (the import's peak is budgeted, tools/perf-budgets.json; iOS kills tabs over it): the whole file is read once for its
 * SHA-1 and let go, and the importer then reads the file a range at a time, each range once while it is around. Before
 * saving, those ranges go, then each asset as it is stored, and the pack's 28 MB of JSON is made last. The garbage
 * collector runs about once in an import, so `release` gives the bytes back itself: left to it, they set the old peak
 * (680 MB, against 570).
 *
 * The Platinum ROM is then kept for the next importer (kept-rom.ts), which this worker reads in the file's place.
 */
import { SUPPORTED_ROMS, type HashedRom } from '@opensinnoh/nds';
import { release } from './buffers.ts';
import { ADDON_VERSION, HEARTGOLD_VERSION, IMPORTER_VERSION, runAddonImporter, runHeartGoldImporter, runImporter } from './importer.ts';
import { importProgress, type ImportStep } from './import-progress.ts';
import { jsonBytes } from './json-bytes.ts';
import { bytesInUse, keepRom, KeptRomError, openKeptRom, type KeptRom, type RomImage } from './kept-rom.ts';
import { verifyRom, wholeImage, type RomCheck } from './rom-check.ts';
import { S, setLanguage, type Language } from './strings/index.ts';
import { checkImport, deleteImport, importKey, openDb, PACK_DATA_PATH, putFiles, putMeta, StorageAbortedError, storageUnavailable, storageWriteFailed, type ImportMeta } from './store.ts';

/**
 * `rom`: the player's file, or the kept Platinum ROM (kept-rom.ts); `addon`: the file was given as the HeartGold ROM for
 * Johto (anything else is refused then); `language`: the page's, for the messages; `heartgold`: the HeartGold game is on (heartgold-preview.ts; the worker has no storage).
 */
export type ImportRequest = { rom: File | KeptRom; addon?: boolean; language: Language; heartgold: boolean };
export type ImportMessage =
  /** The first one says that the worker runs. `value`: how far the whole import is, 0 to 1. */
  | { type: 'progress'; step: ImportStep; value: number }
  /** `heading`: what failed when it is not the file. `thrown`: the stack of an error the importer threw (a bug, reported), whose `details` are its message. */
  | { type: 'error'; message: string; heading?: string; details?: string; sha1?: string; thrown?: string }
  /** `notKept`: why the ROM is not kept for the next update, when it should have been. */
  | { type: 'done'; meta: ImportMeta; ms: number; notKept?: string };

const post = (m: ImportMessage) => (self as unknown as Worker).postMessage(m);

/** Workers only (not in the DOM lib). */
declare const FileReaderSync: new () => { readAsArrayBuffer(blob: Blob): ArrayBuffer };

/** The file's ranges read so far, by `start-end`: weakly, so one that is done with can go before the import ends. */
type Reads = Map<string, WeakRef<ArrayBuffer>>;

function fileImage(file: Blob): RomImage {
  const reader = new FileReaderSync();
  return { size: file.size, read: (start, end) => reader.readAsArrayBuffer(file.slice(start, end)), close: () => {} };
}

/**
 * The ROM, read a range at a time (synchronously: the importers are), with its SHA-1. A range asked for again
 * is not read again while it is still in memory: the importers ask for the ARM9 47 times, 50 MB in all.
 */
function romFile(image: RomImage, sha1: string, reads: Reads): HashedRom {
  return {
    size: image.size,
    sha1,
    read: (start, end) => {
      const key = `${start}-${end}`;
      let bytes = reads.get(key)?.deref();
      if (!bytes) {
        bytes = image.read(start, end);
        reads.set(key, new WeakRef(bytes));
      }
      return new Uint8Array(bytes);
    },
  };
}

/** Checks a whole image, of which `size` bytes are the player's file, and lets it go. `used`: the bytes in use (kept-rom.ts). */
async function checkImage(bytes: ArrayBuffer, size: number, want: { addon: boolean; heartgold: boolean }): Promise<RomCheck & { used: number }> {
  const image = new Uint8Array(bytes);
  const check = { ...(await verifyRom(image, size, want)), used: bytesInUse(image) };
  release([bytes]);
  return check;
}

self.onmessage = async (e: MessageEvent<ImportRequest>) => {
  const started = performance.now();
  let sha1: string | undefined;
  let db: IDBDatabase | undefined;
  let key: string | undefined;
  let image: RomImage | null = null;
  setLanguage(e.data.language);
  try {
    post({ type: 'progress', step: 'check', value: 0 });
    // For Johto: a HeartGold ROM as the add-on. As the game: a base game (Platinum; with the HeartGold game on, HeartGold
    // too). The page sends each ROM to its place by the game it says it is (main.ts `takeFiles`).
    const addon = e.data.addon === true;
    const given = e.data.rom;
    let used = 0;
    if (given instanceof File) {
      const file = await wholeImage(given);
      const check = await checkImage(await file.arrayBuffer(), given.size, { addon, heartgold: e.data.heartgold });
      sha1 = check.sha1;
      if (!check.ok) return post({ type: 'error', message: check.message, sha1, ...(check.details ? { details: check.details } : {}) });
      used = check.used;
      image = fileImage(file);
    } else {
      image = await openKeptRom(given);
      sha1 = given.sha1;
    }
    const heartgold = !addon && SUPPORTED_ROMS[sha1]?.base === 'heartgold';
    const at = importProgress(addon ? 'addon' : heartgold ? 'heartgold' : 'platinum');
    const progress = (p: { stage: string; done: number; total: number }) => post({ type: 'progress', ...at(p.stage, p.done / p.total) });
    const reads: Reads = new Map();
    const rom = romFile(image, sha1, reads);
    const { pack, assets, romName } = addon ? await runAddonImporter(rom, progress) : { ...(await (heartgold ? runHeartGoldImporter : runImporter)(rom, progress)), romName: SUPPORTED_ROMS[sha1]!.name };
    // The ROM's bytes go first, then each asset once its batch is written, and the pack's JSON is made last, in the room
    // they leave. A buffer that several assets share goes with the last of them.
    const lastOf = new Map([...assets].map(([path, bytes]) => [bytes.buffer, path]));
    release([...reads.values()].flatMap((r) => r.deref() ?? []).filter((b) => !lastOf.has(b)));
    image.close();
    let written: ArrayBufferLike[] = [];
    function* files(): Generator<[string, Uint8Array]> {
      for (const entry of assets) {
        const [path, { buffer }] = entry;
        assets.delete(path);
        if (lastOf.get(buffer) === path) {
          lastOf.delete(buffer);
          written.push(buffer);
        }
        yield entry;
      }
      yield [PACK_DATA_PATH, jsonBytes(pack)];
    }
    const total = assets.size + 1;
    const saving = (done: number) => {
      release(written);
      written = [];
      progress({ stage: 'save', done, total });
    };
    saving(0);
    db = await openDb();
    const version = addon ? ADDON_VERSION : heartgold ? HEARTGOLD_VERSION : IMPORTER_VERSION;
    key = importKey(sha1, version);
    await deleteImport(db, key); // re-import of the same ROM: never leave a half-overwritten pack marked complete
    const stored = await putFiles(db, key, files(), undefined, saving);
    const meta: ImportMeta = { key, romSha1: sha1, romName, importerVersion: version, ...stored, importedAt: new Date().toISOString(), ...(addon ? { addon: 'hgss-followers' as const } : {}), ...(heartgold ? { base: 'heartgold' as const } : {}) };
    await putMeta(db, meta);
    // The check every start makes. A failure here is a bug, reported as one.
    await checkImport(db, meta);
    db.close();
    const notKept = given instanceof File && !addon && !heartgold ? await keepRom(given, { sha1, bytes: used }, meta.bytes) : null;
    post({ type: 'done', meta, ms: Math.round(performance.now() - started), ...(notKept ? { notKept } : {}) });
  } catch (err) {
    // A half-written pack has no meta row, so it is never offered, but it still takes room: remove it.
    if (db && key) await deleteImport(db, key).catch((e: Error) => console.error(`could not remove the partial import: ${e.message}`));
    db?.close();
    image?.close();
    const { name, message, stack } = err as Error;
    if (err instanceof KeptRomError) return post({ type: 'error', heading: S.rom.keptUnusable, message, ...(err.details ? { details: err.details } : {}) });
    if (name === 'QuotaExceededError') return post({ type: 'error', heading: S.rom.notEnoughStorage, message: S.rom.quota });
    // The file was picked but is not there to read any more (moved, or its drive went away).
    if (name === 'NotReadableError' || name === 'NotFoundError') return post({ type: 'error', message: S.rom.unreadable, details: message });
    const reported = { type: 'error', heading: S.rom.importStopped, details: message, thrown: stack ?? '', ...(sha1 ? { sha1 } : {}) } as const;
    if (storageUnavailable(err)) return post({ ...reported, heading: S.storage.unavailable, message: `${S.storage.unavailableText} ${S.storage.unavailableTry}` });
    // Still reported: the cause (the page suspended, or a full device) is not known for sure.
    if (err instanceof StorageAbortedError) return post({ ...reported, message: S.rom.storageAborted });
    if (storageWriteFailed(err)) return post({ ...reported, message: S.rom.storageWriteFailed });
    post({ ...reported, message: S.rom.importFailed });
  }
};
