/**
 * Import worker: receives the picked ROM file, verifies it, runs the importer (packages/importer importPlatinum)
 * and writes the base pack (PackData JSON + assets) straight into IndexedDB, so the pack never crosses back to the page.
 *
 * Memory (the import's peak is budgeted, tools/perf-budgets.json; iOS kills tabs over it): the file is read in pieces for its
 * SHA-1, and the importer then reads it a range at a time, each range once while it is around. Platinum's
 * finished assets are stored between its stages (`Saved`) and are gone once they are. Before the rest is stored the ROM's
 * ranges go, and the pack's 28 MB of JSON is made last. The garbage collector runs a few times in an import, so `release`
 * gives the bytes back itself.
 *
 * The ROM, Platinum's or HeartGold's for Johto, is then kept for the next importer (kept-rom.ts), which this worker reads in
 * the file's place.
 *
 * It also upgrades the imports of older versions (upgrade-import.ts), which needs no ROM or the kept one.
 */
import { release, SUPPORTED_ROMS, type HashedRom } from '@opensinnoh/nds';
import { ADDON_VERSION, HEARTGOLD_VERSION, IMPORTER_VERSION, runAddonImporter, runHeartGoldImporter, runImporter } from './importer.ts';
import { upgradable } from './convert-again.ts';
import { importProgress, type ImportStep } from './import-progress.ts';
import { jsonBytes } from './json-bytes.ts';
import { freeHeartGold, keepRom, KeptRomError, openKeptRom, type KeptRom } from './kept-rom.ts';
import { verifyRom, wholeImage, type RomImage } from './rom-check.ts';
import { loadLanguage, S, type Language } from './strings/index.ts';
import type { FailureReason } from './telemetry/analytics.ts';
import { checkImport, deleteImport, importKey, listImports, openDb, PACK_DATA_PATH, putFiles, putMeta, StorageAbortedError, storageRefused, storageUnavailable, storageWriteFailed, type ImportMeta } from './store.ts';
import { upgradeImport } from './upgrade-import.ts';

/**
 * `rom`: the player's file, or the kept Platinum ROM (kept-rom.ts); `addon`: the file was given as the HeartGold ROM for
 * Johto (anything else is refused then); `language`: the page's, for the messages; `heartgold`: the HeartGold game is on (heartgold-preview.ts; the worker has no storage).
 */
export type ImportRequest = { rom: File | KeptRom; addon?: boolean; language: Language; heartgold: boolean };
/** Upgrade the stored imports that this version has steps for; `kept`: the kept ROMs. */
export type UpgradeRequest = { upgrade: true; kept: KeptRom[]; language: Language };
export type UpgradeMessage =
  | { type: 'progress'; value: number }
  | { type: 'upgraded' }
  /** `stopped`: the browser's storage said no, and another try can work. Else a step failed, or what it reads is damaged. The import is as it was. `report`: it may be a bug. */
  | { type: 'failed'; stopped: boolean; message: string; stack: string; report: boolean };
export type ImportMessage =
  /** The first one says that the worker runs. `value`: how far the whole import is, 0 to 1. */
  | { type: 'progress'; step: ImportStep; value: number }
  /** `heading`: what failed when it is not the file. `thrown`: the stack of an error the importer threw (a bug, reported), whose `details` are its message. `reason`: for the counts. */
  | { type: 'error'; reason: FailureReason; message: string; heading?: string; details?: string; sha1?: string; thrown?: string }
  /** `notKept`: why the ROM is not kept for the next update, when it should have been. */
  | { type: 'done'; meta: ImportMeta; ms: number; notKept?: string };

const post = (m: ImportMessage | UpgradeMessage) => (self as unknown as Worker).postMessage(m);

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

/** What is in the place of an asset's bytes once they are stored. */
const STORED = new Uint8Array(0);

/** The import's files as they are stored: `files` and `bytes` so far. */
class Saved {
  files = 0;
  bytes = 0;
  /** An import of the same ROM stays until the first file of this one. */
  private begun = false;
  constructor(
    private readonly db: IDBDatabase,
    private readonly key: string,
  ) {}

  /** Stores the assets that are not yet, and gives each one's memory back once its batch is written. */
  async add(assets: Map<string, Uint8Array>, onWritten: (files: number) => void = () => {}): Promise<void> {
    // Never leave a half-overwritten pack marked complete.
    if (!this.begun) {
      this.begun = true;
      await deleteImport(this.db, this.key);
    }
    let batch: [string, Uint8Array][] = [];
    function* files(): Generator<[string, Uint8Array]> {
      for (const entry of assets) {
        if (entry[1] === STORED) continue;
        // Its buffer was another asset's too, and went with it.
        if (!entry[1].length) throw new Error(`asset ${entry[0]} is empty`);
        batch.push(entry);
        yield entry;
      }
    }
    const { files: count, bytes } = await putFiles(this.db, this.key, files(), undefined, (done) => {
      for (const [path] of batch) assets.set(path, STORED);
      release(batch.map(([, b]) => b.buffer));
      batch = [];
      onWritten(done);
    });
    this.files += count;
    this.bytes += bytes;
  }

  /** After a failure. A half-written pack has no meta row, so it is never offered, but it still takes room. */
  async remove(): Promise<void> {
    if (this.begun) await deleteImport(this.db, this.key).catch((e: Error) => console.error(`could not remove the partial import: ${e.message}`));
  }
}

/** The quota is used up, or the disk under it (store.ts `storageWriteFailed`). */
const fullDevice = (e: unknown): boolean => (e instanceof Error && e.name === 'QuotaExceededError') || storageWriteFailed(e);

/** One import that cannot be upgraded does not hold up the others; the first failure is told. */
async function upgradeAll(kept: readonly KeptRom[], language: Language): Promise<void> {
  let db: IDBDatabase | undefined;
  let failure: unknown;
  try {
    await loadLanguage(language);
    db = await openDb();
    const due = upgradable(await listImports(db), kept);
    for (const [i, { meta, path }] of due.entries()) {
      let image: RomImage | undefined;
      try {
        if (path.some((s) => s.rom)) image = await openKeptRom(kept.find((k) => k.sha1 === meta.romSha1)!);
        await upgradeImport(db, meta, path, image ? romFile(image, meta.romSha1, new Map()) : null, (share) => post({ type: 'progress', value: (i + share) / due.length }));
      } catch (e) {
        failure ??= e;
      } finally {
        image?.close();
      }
    }
  } catch (e) {
    failure = e;
  }
  db?.close();
  // What is upgraded already is not due any more.
  if (fullDevice(failure) && (await freeHeartGold())) return upgradeAll(kept.filter((k) => k.game !== 'heartgold'), language);
  if (failure === undefined) return post({ type: 'upgraded' });
  const { message, stack } = failure as Error;
  // The steps throw plain errors: a DOMException is the browser's, whatever its name.
  const stopped = failure instanceof DOMException || storageRefused(failure) || !!storageUnavailable(failure);
  // A damaged copy of the ROM and a full device are no bugs.
  post({ type: 'failed', stopped, message, stack: stack ?? '', report: !storageRefused(failure) && !(failure instanceof KeptRomError) });
}

self.onmessage = async (e: MessageEvent<ImportRequest | UpgradeRequest>) => {
  if ('upgrade' in e.data) {
    return upgradeAll(e.data.kept, e.data.language);
  }
  const started = performance.now();
  let sha1: string | undefined;
  let db: IDBDatabase | undefined;
  let saved: Saved | undefined;
  let image: RomImage | null = null;
  try {
    await loadLanguage(e.data.language);
    post({ type: 'progress', step: 'check', value: 0 });
    // For Johto: a HeartGold ROM as the add-on. As the game: a base game (Platinum; with the HeartGold game on, HeartGold
    // too). The page sends each ROM to its place by the game it says it is (main.ts `takeFiles`).
    const addon = e.data.addon === true;
    const given = e.data.rom;
    let used = 0;
    if (given instanceof File) {
      const file = await wholeImage(given);
      const check = await verifyRom(file, given, { addon, heartgold: e.data.heartgold });
      sha1 = check.sha1;
      if (!check.ok) return post({ type: 'error', reason: check.reason, message: check.message, sha1, ...(check.details ? { details: check.details } : {}) });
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
    const version = addon ? ADDON_VERSION : heartgold ? HEARTGOLD_VERSION : IMPORTER_VERSION;
    db = await openDb();
    // In the place of the same import when there is one: an upgraded one has the key it was first stored with.
    const imports = await listImports(db);
    const key = imports.find((m) => m.romSha1 === sha1 && m.importerVersion === version)?.key ?? importKey(sha1, version);
    const store = (saved = new Saved(db, key));
    // Platinum's finished files are stored as they come. Not over the same import: a new one that is killed must not cost a
    // game that is whole, so it is held until it is, as before.
    const again = imports.some((m) => m.key === key);
    const { pack, assets, romName } = addon ? await runAddonImporter(rom, progress) : { ...(await (heartgold ? runHeartGoldImporter(rom, progress) : runImporter(rom, progress, again ? undefined : (done) => store.add(done)))), romName: SUPPORTED_ROMS[sha1]!.name };
    // The ROM's bytes go first, then the assets left, and the pack's JSON is made last, in the room they leave.
    release([...reads.values()].flatMap((r) => r.deref() ?? []));
    image.close();
    const total = assets.size + 1 - store.files;
    const saving = (done: number) => progress({ stage: 'save', done, total });
    saving(0);
    await store.add(assets, saving);
    await store.add(new Map([[PACK_DATA_PATH, jsonBytes(pack)]]), () => saving(total));
    const stored = { files: store.files, bytes: store.bytes };
    const meta: ImportMeta = { key, romSha1: sha1, romName, importerVersion: version, ...stored, importedAt: new Date().toISOString(), ...(addon ? { addon: 'hgss-followers' as const } : {}), ...(heartgold ? { base: 'heartgold' as const } : {}) };
    await putMeta(db, meta);
    // The check every start makes. A failure here is a bug, reported as one.
    await checkImport(db, meta);
    db.close();
    const notKept = given instanceof File && !heartgold ? await keepRom(given, { game: addon ? 'heartgold' : 'platinum', sha1, bytes: used }) : null;
    post({ type: 'done', meta, ms: Math.round(performance.now() - started), ...(notKept ? { notKept } : {}) });
  } catch (err) {
    await saved?.remove();
    db?.close();
    image?.close();
    // The game comes before the kept HeartGold ROM: once more, in its room.
    if (fullDevice(err) && !e.data.addon && (await freeHeartGold())) return (self.onmessage as (e: MessageEvent) => Promise<void>)(e);
    const { name, message, stack } = err as Error;
    if (err instanceof KeptRomError) return post({ type: 'error', reason: 'kept_rom', heading: e.data.addon ? S.heartGoldCopy.unusable : S.rom.keptUnusable, message, ...(err.details ? { details: err.details } : {}) });
    if (name === 'QuotaExceededError') return post({ type: 'error', reason: 'no_space', heading: S.rom.notEnoughStorage, message: S.rom.quota });
    // The file was picked but is not there to read any more (moved, or its drive went away).
    if (name === 'NotReadableError' || name === 'NotFoundError') return post({ type: 'error', reason: 'unreadable', message: S.rom.unreadable, details: message });
    const reported = { type: 'error', heading: S.rom.importStopped, details: message, thrown: stack ?? '', ...(sha1 ? { sha1 } : {}) } as const;
    if (storageUnavailable(err)) return post({ ...reported, reason: 'storage', heading: S.storage.unavailable, message: `${S.storage.unavailableText} ${S.storage.unavailableTry}` });
    // Still reported: the cause (the page suspended, or a full device) is not known for sure.
    if (err instanceof StorageAbortedError) return post({ ...reported, reason: 'storage', message: S.rom.storageAborted });
    if (storageWriteFailed(err)) return post({ ...reported, reason: 'storage', message: S.rom.storageWriteFailed });
    post({ ...reported, reason: 'other', message: S.rom.importFailed });
  }
};
