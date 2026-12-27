/** The kept ROM: what is stored, what is read back, and what happens when the browser or the disk says no. One test needs the ROM. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bytesInUse, findKeptRom, keepRom, KeptRomError, openKeptRom, removeKeptRom, type KeptRom } from './kept-rom.ts';
import { MIN_FREE_BYTES } from './platform.ts';

const error = (name: string, message = name) => Object.assign(new Error(message), { name });
const sha1 = (b: Uint8Array) => createHash('sha1').update(b).digest('hex');

/** The browser's private file storage: `kept-rom/`'s files (null: no such folder). */
let files: Map<string, Uint8Array> | null;
/** A write past this many bytes fails, as a full disk does. */
let disk: number;
/** The longest range read from the picked file at once. */
let longest: number;

const folder = {
  entries: async function* () {
    for (const name of [...files!.keys()]) yield [name, { getFile: async () => ({ size: files!.get(name)!.length }) }];
  },
  removeEntry: async (name: string) => void files!.delete(name),
  getFileHandle: async (name: string, { create = false } = {}) => {
    if (!files!.has(name)) {
      if (!create) throw error('NotFoundError');
      files!.set(name, new Uint8Array(0));
    }
    return {
      createSyncAccessHandle: async () => ({
        read(into: Uint8Array, { at }: { at: number }) {
          const part = files!.get(name)!.subarray(at, at + into.length);
          into.set(part);
          return part.length;
        },
        write(from: Uint8Array, { at }: { at: number }) {
          if (at + from.length > disk) throw error('QuotaExceededError', 'full');
          const grown = new Uint8Array(Math.max(files!.get(name)!.length, at + from.length));
          grown.set(files!.get(name)!);
          grown.set(from, at);
          files!.set(name, grown);
          return from.length;
        },
        flush() {},
        close() {},
      }),
    };
  },
};
const root = {
  getDirectoryHandle: async (_: string, { create = false } = {}) => {
    if (!files && !create) throw error('NotFoundError');
    files ??= new Map();
    return folder;
  },
  removeEntry: async () => {
    if (!files) throw error('NotFoundError');
    files = null;
  },
};
const browser = (storage: object) => vi.stubGlobal('navigator', { storage });

/** A picked file, as FileReaderSync reads it. */
const picked = (bytes: Uint8Array) => ({ slice: (a: number, b: number) => bytes.subarray(a, b) }) as unknown as Blob;

/** A 128 KB cartridge (its header says so), `used` bytes of it in use. */
function cartridge(fill = 0x11, used = 90_000): Uint8Array {
  const image = new Uint8Array(0x20000).fill(0xff).fill(fill, 0, used);
  image[0x14] = 0;
  return image;
}
const named = (image: Uint8Array): KeptRom => ({ sha1: sha1(image), bytes: bytesInUse(image) });

beforeEach(() => {
  files = null;
  disk = Infinity;
  longest = 0;
  browser({ getDirectory: async () => root, estimate: async () => ({ usage: 0, quota: 1e10 }) });
  vi.stubGlobal(
    'FileReaderSync',
    class {
      readAsArrayBuffer(part: Uint8Array) {
        longest = Math.max(longest, part.length);
        return part.slice().buffer;
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('the kept ROM', () => {
  it('is stored without the empty end, and read back as the whole cartridge, in any range', async () => {
    const image = cartridge();
    const rom = named(image);
    expect(rom.bytes).toBe(90_000);
    expect(await findKeptRom()).toBeNull();
    // A file cut to the bytes in use (a trimmed ROM) is the same cartridge.
    expect(await keepRom(picked(image.subarray(0, 100_000)), rom, 0)).toBeNull();
    expect([...files!.values()].map((f) => f.length)).toEqual([90_000]);
    expect(await findKeptRom()).toEqual(rom);
    const opened = await openKeptRom(rom);
    expect(opened.size).toBe(image.length);
    for (const [a, b] of [[0, 0x200], [0, image.length], [89_990, 90_010], [100_000, 100_100], [5000, 5000]] as const) expect(Buffer.compare(new Uint8Array(opened.read(a, b)), image.subarray(a, b)), `${a} to ${b}`).toBe(0);
  });

  it('with one changed byte is refused, and deleted', async () => {
    const rom = named(cartridge());
    await keepRom(picked(cartridge()), rom, 0);
    [...files!.values()][0]![50_000]! ^= 1;
    const refused = await openKeptRom(rom).catch((e: Error) => e);
    expect(refused).toBeInstanceOf(KeptRomError);
    expect((refused as Error).message).toMatch(/damaged/);
    expect(await findKeptRom()).toBeNull();
  });

  it('that the browser does not open stays, for another try', async () => {
    const rom = named(cartridge());
    await keepRom(picked(cartridge()), rom, 0);
    const open = folder.getFileHandle;
    folder.getFileHandle = async () => Promise.reject(error('NoModificationAllowedError', 'in use'));
    await expect(openKeptRom(rom)).rejects.toMatchObject({ message: expect.stringMatching(/did not open it/) as string, details: 'in use' });
    folder.getFileHandle = open;
    expect(await findKeptRom()).toEqual(rom);
  });

  it('is one: a new import takes the place of the ROM kept before', async () => {
    await keepRom(picked(cartridge(1)), named(cartridge(1)), 0);
    await keepRom(picked(cartridge(2)), named(cartridge(2)), 0);
    expect(files!.size).toBe(1);
    expect(await findKeptRom()).toEqual(named(cartridge(2)));
  });

  it('is kept only when the next conversion still fits after it', async () => {
    const image = cartridge();
    const rom = named(image);
    const free = (bytes: number) => browser({ getDirectory: async () => root, estimate: async () => ({ usage: 1000, quota: 1000 + bytes }) });
    // The import it is kept beside (50 MB here) gives its room to the next one.
    const least = MIN_FREE_BYTES + rom.bytes - 50e6;
    free(least - 1);
    expect(await keepRom(picked(image), rom, 50e6)).toBe('no room');
    expect(await findKeptRom()).toBeNull();
    free(least);
    expect(await keepRom(picked(image), rom, 50e6)).toBeNull();
  });

  it('leaves nothing behind when the disk fills up on the way, and is read a part at a time', async () => {
    const image = new Uint8Array(20 * 1024 * 1024).fill(7);
    disk = 10 * 1024 * 1024;
    expect(await keepRom(picked(image), { sha1: 'a'.repeat(40), bytes: image.length }, 0)).toBe('QuotaExceededError: full');
    expect(files).toBeNull();
    expect(longest).toBe(8 * 1024 * 1024);
  });

  it('that was cut off counts as none, and its room is given back', async () => {
    const { sha1, bytes } = named(cartridge());
    files = new Map([[`${sha1}-${bytes}.nds`, new Uint8Array(bytes - 1)]]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await findKeptRom()).toBeNull();
    expect(files.size).toBe(0);
  });

  it('in a browser without this storage: none is found, none is kept, and deleting it is no error', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const refusing = { getDirectory: () => Promise.reject(error('SecurityError', 'refused')) };
    for (const storage of [refusing, {}]) {
      browser(storage);
      expect(await findKeptRom()).toBeNull();
      await expect(removeKeptRom()).resolves.toBeUndefined();
      expect(await keepRom(picked(cartridge()), named(cartridge()), 0)).toMatch(/Error/);
    }
  });

  it.skipIf(!process.env.OPENSINNOH_NDS_ROM)('of the player reads back as the file, byte for byte', async () => {
    const image = new Uint8Array(readFileSync(process.env.OPENSINNOH_NDS_ROM!));
    const rom = named(image);
    expect(await keepRom(picked(image), rom, 0)).toBeNull();
    const opened = await openKeptRom(rom);
    console.log(`kept ROM: ${rom.bytes} of ${image.length} bytes`);
    expect(opened.size).toBe(image.length);
    // The importer reads ranges: as it does, over the whole cartridge.
    for (let at = 0; at < image.length; at += 5_000_000) expect(Buffer.compare(new Uint8Array(opened.read(at, Math.min(at + 5_000_000, image.length))), image.subarray(at, at + 5_000_000)), `at ${at}`).toBe(0);
  });
});
