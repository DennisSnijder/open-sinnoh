/**
 * The player's Platinum ROM, kept on this device beside its import, so an update with a new importer converts it again
 * by itself (convert-again.ts). It is one file in the browser's private file storage (OPFS), apart from the import's
 * database: `kept-rom/<SHA-1>-<bytes>.nds`, only the bytes in use (the cartridge's end is all 0xff, a fifth of it). A file
 * that is not as long as its name says was cut off, and counts as none. The import worker writes and reads it, the page
 * looks for it and deletes it. It goes nowhere else: no report, no cache, no save file, no download.
 *
 * It is read through a sync access handle: in Safari, reading it as a File cost 250 MB more at the peak.
 */
import { sha1Hex } from '@opensinnoh/nds';
import { release } from './buffers.ts';
import { MIN_FREE_BYTES } from './platform.ts';
import { cartridgeSize, HEADER_BYTES } from './rom-check.ts';
import { S } from './strings/index.ts';

export interface KeptRom {
  /** Of the whole cartridge image, as SUPPORTED_ROMS has it. */
  sha1: string;
  bytes: number;
}

/** A cartridge's whole image, read a range at a time (synchronously: the importers are). */
export interface RomImage {
  size: number;
  read(start: number, end: number): ArrayBuffer;
  close(): void;
}

/** Workers only (not in the DOM lib). */
interface SyncHandle {
  read(into: Uint8Array, options: { at: number }): number;
  write(from: Uint8Array, options: { at: number }): number;
  flush(): void;
  close(): void;
}
const syncHandle = (file: FileSystemFileHandle): Promise<SyncHandle> => (file as unknown as { createSyncAccessHandle(): Promise<SyncHandle> }).createSyncAccessHandle();
declare const FileReaderSync: new () => { readAsArrayBuffer(blob: Blob): ArrayBuffer };

const FOLDER = 'kept-rom';
const CHUNK = 8 * 1024 * 1024;
const nameOf = (rom: KeptRom): string => `${rom.sha1}-${rom.bytes}.nds`;
const folder = async (create = false): Promise<FileSystemDirectoryHandle> => (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDER, { create });

/** The ROM kept here, or null: none was kept, or this browser has no such storage (a private window). */
export async function findKeptRom(): Promise<KeptRom | null> {
  try {
    for await (const [name, file] of (await folder()).entries()) {
      const [, sha1, bytes] = /^([0-9a-f]{40})-(\d+)\.nds$/.exec(name) ?? [];
      if (sha1 && (await (file as FileSystemFileHandle).getFile()).size === Number(bytes)) return { sha1, bytes: Number(bytes) };
      // Cut off: its room back. A file that another tab writes now is locked, and stays.
      await (await folder()).removeEntry(name).catch((e: Error) => console.warn(`a part of a ROM is left: ${e.message}`));
    }
  } catch (e) {
    if ((e as Error).name !== 'NotFoundError') console.warn(`no kept ROM: ${(e as Error).message}`);
  }
  return null;
}

/** Deletes the kept ROM; nothing to do when there is none. */
export async function removeKeptRom(): Promise<void> {
  let root: FileSystemDirectoryHandle;
  try {
    root = await navigator.storage.getDirectory();
  } catch {
    // A browser without this storage holds no ROM.
    return;
  }
  await root.removeEntry(FOLDER, { recursive: true }).catch((e: Error) => {
    if (e.name !== 'NotFoundError') throw e;
  });
}

/** How much of an image is in use: all but the 0xff at its end. */
export function bytesInUse(image: Uint8Array): number {
  let end = image.length;
  while (end > 0 && image[end - 1] === 0xff) end--;
  return end;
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

/**
 * Keeps `file`'s first `rom.bytes` bytes, in place of any ROM kept before (another language's must not be converted
 * later). In the worker, once the import is stored. Returns null, or why it is not kept: the import counts either way.
 */
export async function keepRom(file: Blob, rom: KeptRom): Promise<string | null> {
  try {
    await removeKeptRom();
    if (!(await hasRoom(rom.bytes))) return 'no room';
    const handle = await syncHandle(await (await folder(true)).getFileHandle(nameOf(rom), { create: true }));
    try {
      const reader = new FileReaderSync();
      for (let at = 0; at < rom.bytes; at += CHUNK) {
        const bytes = reader.readAsArrayBuffer(file.slice(at, Math.min(at + CHUNK, rom.bytes)));
        if (handle.write(new Uint8Array(bytes), { at }) !== bytes.byteLength) throw new Error('the browser wrote only a part of it');
        release([bytes]);
      }
      handle.flush();
    } finally {
      handle.close();
    }
    return null;
  } catch (e) {
    // A part of it is no use and takes room.
    await removeKeptRom().catch((left: Error) => console.warn(`a part of the ROM is left: ${left.message}`));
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
    handle = await syncHandle(await (await folder()).getFileHandle(nameOf(rom)));
  } catch (e) {
    throw new KeptRomError(S.rom.keptUnreadable, (e as Error).message);
  }
  const read = (start: number, end: number): ArrayBuffer => {
    const out = new Uint8Array(end - start);
    const stored = Math.max(0, Math.min(end, rom.bytes) - start);
    if (stored && handle.read(out.subarray(0, stored), { at: start }) !== stored) throw new Error(`the kept ROM could not be read at ${start}`);
    out.fill(0xff, stored);
    return out.buffer;
  };
  const size = cartridgeSize(new Uint8Array(read(0, HEADER_BYTES)));
  const image = read(0, size);
  const sha1 = await sha1Hex(new Uint8Array(image));
  release([image]);
  if (sha1 === rom.sha1) return { size, read, close: () => handle.close() };
  handle.close();
  await removeKeptRom();
  throw new KeptRomError(S.rom.keptDamaged, S.rom.sha1(sha1));
}
