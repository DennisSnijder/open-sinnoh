/**
 * The player's ROMs, kept on this device beside their imports, so an update with a new importer converts them again by
 * itself (convert-again.ts): Platinum's, and HeartGold's for those who added it. Each is one file in the browser's private
 * file storage (OPFS), apart from the imports' database: `<folder>/<SHA-1>-<bytes>.nds`, only the bytes in use (the
 * cartridge's end is all 0xff, a fifth of Platinum's). A file that is not as long as its name says was cut off, and counts
 * as none. The import worker writes and reads it, the page looks for it and deletes it. It goes nowhere else: no report, no
 * cache, no save file, no download.
 *
 * HeartGold's is the first to go when room is short: for the Platinum ROM and its import, and for a save (save-room.ts).
 *
 * It is read through a sync access handle: in Safari, reading it as a File cost 250 MB more at the peak.
 */
import { MIN_FREE_BYTES } from './platform.ts';
import { cartridgeSize, hashImage, HEADER_BYTES, piecesOf, type RomImage } from './rom-check.ts';
import { S } from './strings/index.ts';

export type KeptGame = 'platinum' | 'heartgold';

export interface KeptRom {
  game: KeptGame;
  /** Of the whole cartridge image, as SUPPORTED_ROMS has it. */
  sha1: string;
  bytes: number;
}

/** Workers only (not in the DOM lib). */
interface SyncHandle {
  read(into: Uint8Array, options: { at: number }): number;
  write(from: Uint8Array, options: { at: number }): number;
  flush(): void;
  close(): void;
}
const syncHandle = (file: FileSystemFileHandle): Promise<SyncHandle> => (file as unknown as { createSyncAccessHandle(): Promise<SyncHandle> }).createSyncAccessHandle();

/** A folder for each: OpenSinnoh up to v0.36 takes any ROM in `kept-rom/` for Platinum's. */
const FOLDERS: Readonly<Record<KeptGame, string>> = { platinum: 'kept-rom', heartgold: 'kept-rom-heartgold' };
const PIECE = 8 * 1024 * 1024;
const nameOf = (rom: KeptRom): string => `${rom.sha1}-${rom.bytes}.nds`;
const folder = async (game: KeptGame, create = false): Promise<FileSystemDirectoryHandle> => (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDERS[game], { create });

/** The game's ROM kept here, or null: none was kept, or this browser has no such storage (a private window). */
export async function findKeptRom(game: KeptGame): Promise<KeptRom | null> {
  try {
    for await (const [name, file] of (await folder(game)).entries()) {
      const [, sha1, bytes] = /^([0-9a-f]{40})-(\d+)\.nds$/.exec(name) ?? [];
      if (sha1 && (await (file as FileSystemFileHandle).getFile()).size === Number(bytes)) return { game, sha1, bytes: Number(bytes) };
      // Cut off: its room back. A file that another tab writes now is locked, and stays.
      await (await folder(game)).removeEntry(name).catch((e: Error) => console.warn(`a part of a ROM is left: ${e.message}`));
    }
  } catch (e) {
    if ((e as Error).name !== 'NotFoundError') console.warn(`no kept ROM: ${(e as Error).message}`);
  }
  return null;
}

/** Every ROM kept here. */
export const findKeptRoms = async (): Promise<KeptRom[]> => (await Promise.all([findKeptRom('platinum'), findKeptRom('heartgold')])).filter((rom) => rom !== null);

/** Deletes the game's kept ROM; nothing to do when there is none. */
export async function removeKeptRom(game: KeptGame): Promise<void> {
  let root: FileSystemDirectoryHandle;
  try {
    root = await navigator.storage.getDirectory();
  } catch {
    // A browser without this storage holds no ROM.
    return;
  }
  await root.removeEntry(FOLDERS[game], { recursive: true }).catch((e: Error) => {
    if (e.name !== 'NotFoundError') throw e;
  });
}

/** Gives back the room of the kept HeartGold ROM, for what comes before it. False when none is kept. */
export async function freeHeartGold(): Promise<boolean> {
  if (!(await findKeptRom('heartgold'))) return false;
  await removeKeptRom('heartgold');
  return true;
}

/**
 * Whether the browser has room for the ROM and leaves `MIN_FREE_BYTES` after it: for saves, and for the next conversion.
 * What the import will give back then is not counted: a browser may store it in less than half its bytes (Chromium does).
 * A browser that cannot tell gets a try, and so does Chromium, which answers 10 GB whatever there is: a full disk fails the write.
 */
async function hasRoom(romBytes: number): Promise<boolean> {
  if (!navigator.storage.estimate) return true;
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  return quota - usage - romBytes >= MIN_FREE_BYTES;
}

const NO_ROOM = 'no room';

/**
 * Keeps `file`'s first `rom.bytes` bytes, in place of any ROM of the game kept before (another language's must not be
 * converted later). In the worker, once the import is stored. Returns null, or why it is not kept: the import counts either
 * way. HeartGold's gives way when that makes the room for Platinum's.
 */
export async function keepRom(file: Blob, rom: KeptRom): Promise<string | null> {
  const why = await write(file, rom);
  const other = why !== null && rom.game === 'platinum' ? await findKeptRom('heartgold') : null;
  if (!other || (why === NO_ROOM && !(await hasRoom(rom.bytes - other.bytes)))) return why;
  await removeKeptRom('heartgold');
  return write(file, rom);
}

async function write(file: Blob, rom: KeptRom): Promise<string | null> {
  try {
    await removeKeptRom(rom.game);
    if (!(await hasRoom(rom.bytes))) return NO_ROOM;
    const handle = await syncHandle(await (await folder(rom.game, true)).getFileHandle(nameOf(rom), { create: true }));
    try {
      let at = 0;
      for await (const piece of piecesOf(file.slice(0, rom.bytes))) {
        if (handle.write(piece, { at }) !== piece.length) throw new Error('the browser wrote only a part of it');
        at += piece.length;
      }
      handle.flush();
    } finally {
      handle.close();
    }
    return null;
  } catch (e) {
    // A part of it is no use and takes room.
    await removeKeptRom(rom.game).catch((left: Error) => console.warn(`a part of the ROM is left: ${left.message}`));
    return `${(e as Error).name}: ${(e as Error).message}`;
  }
}

/** The kept ROM cannot be used: the player's words, for the ROM page. */
export class KeptRomError extends Error {
  constructor(message: string, readonly details?: string) {
    super(message);
  }
}

/**
 * Opens the kept ROM as the whole cartridge, its end put back (worker only), and checks its SHA-1 as any file's, so a
 * damaged copy is never converted: it is deleted. The caller closes what it gets. Throws a KeptRomError.
 */
export async function openKeptRom(rom: KeptRom): Promise<RomImage> {
  let handle: SyncHandle;
  try {
    handle = await syncHandle(await (await folder(rom.game)).getFileHandle(nameOf(rom)));
  } catch (e) {
    throw new KeptRomError(rom.game === 'heartgold' ? S.heartGoldCopy.unreadable : S.rom.keptUnreadable, (e as Error).message);
  }
  const fill = (out: Uint8Array, start: number): void => {
    const end = start + out.length;
    const stored = Math.max(0, Math.min(end, rom.bytes) - start);
    if (stored && handle.read(out.subarray(0, stored), { at: start }) !== stored) throw new Error(`the kept ROM could not be read at ${start}`);
    out.fill(0xff, stored);
  };
  const read = (start: number, end: number): ArrayBuffer => {
    const out = new Uint8Array(end - start);
    fill(out, start);
    return out.buffer;
  };
  const size = cartridgeSize(new Uint8Array(read(0, HEADER_BYTES)));
  /** The cartridge in pieces, each in the place of the one before. */
  function* pieces(): Generator<Uint8Array> {
    const room = new Uint8Array(Math.min(PIECE, size));
    for (let at = 0; at < size; at += room.length) {
      const piece = room.subarray(0, Math.min(room.length, size - at));
      fill(piece, at);
      yield piece;
    }
  }
  const { sha1 } = await hashImage(pieces());
  if (sha1 === rom.sha1) return { size, read, close: () => handle.close() };
  handle.close();
  await removeKeptRom(rom.game);
  throw new KeptRomError(rom.game === 'heartgold' ? S.heartGoldCopy.damaged : S.rom.keptDamaged, S.rom.sha1(sha1));
}
