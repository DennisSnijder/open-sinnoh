/** The kept ROM: what is stored, what is read back, and what happens when the browser or the disk says no. One test needs the ROM. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findKeptRom, findKeptRoms, freeHeartGold, keepRom, KeptRomError, openKeptRom, removeKeptRom, type KeptGame, type KeptRom } from './kept-rom.ts';
import { MIN_FREE_BYTES } from './platform.ts';
import { bytesInUse } from './rom-check.ts';

const error = (name: string, message = name) => Object.assign(new Error(message), { name });
const sha1 = (b: Uint8Array) => createHash('sha1').update(b).digest('hex');

/** The browser's private file storage: each folder's files. */
let folders: Map<string, Map<string, Uint8Array>>;
const PLATINUM = 'kept-rom';
const HEARTGOLD = 'kept-rom-heartgold';
/** A write that brings all files together past this many bytes fails, as a full disk does. */
let disk: number;
const stored = () => [...folders.values()].flatMap((files) => [...files.values()]).reduce((sum, f) => sum + f.length, 0);

const folderOf = (files: Map<string, Uint8Array>) => ({
  entries: async function* () {
    for (const name of [...files.keys()]) yield [name, { getFile: async () => ({ size: files.get(name)!.length }) }];
  },
  removeEntry: async (name: string) => void files.delete(name),
  getFileHandle: async (name: string, { create = false } = {}) => {
    if (locked) throw error('NoModificationAllowedError', 'in use');
    if (!files.has(name)) {
      if (!create) throw error('NotFoundError');
      files.set(name, new Uint8Array(0));
    }
    return {
      createSyncAccessHandle: async () => ({
        read(into: Uint8Array, { at }: { at: number }) {
          const part = files.get(name)!.subarray(at, at + into.length);
          into.set(part);
          return part.length;
        },
        write(from: Uint8Array, { at }: { at: number }) {
          const old = files.get(name)!;
          const grown = new Uint8Array(Math.max(old.length, at + from.length));
          if (stored() - old.length + grown.length > disk) throw error('QuotaExceededError', 'full');
          grown.set(old);
          grown.set(from, at);
          files.set(name, grown);
          return from.length;
        },
        flush() {},
        close() {},
      }),
    };
  },
});
/** Another tab has the files open. */
let locked: boolean;
const root = {
  getDirectoryHandle: async (name: string, { create = false } = {}) => {
    if (!folders.has(name) && !create) throw error('NotFoundError');
    if (!folders.has(name)) folders.set(name, new Map());
    return folderOf(folders.get(name)!);
  },
  removeEntry: async (name: string) => {
    if (!folders.delete(name)) throw error('NotFoundError');
  },
};
const browser = (storage: object) => vi.stubGlobal('navigator', { storage });

/** A picked file. */
const picked = (bytes: Uint8Array) => new Blob([bytes as Uint8Array<ArrayBuffer>]);

/** A 128 KB cartridge (its header says so), `used` bytes of it in use. */
function cartridge(fill = 0x11, used = 90_000): Uint8Array {
  const image = new Uint8Array(0x20000).fill(0xff).fill(fill, 0, used);
  image[0x14] = 0;
  return image;
}
const named = (image: Uint8Array, game: KeptGame = 'platinum'): KeptRom => ({ game, sha1: sha1(image), bytes: bytesInUse(image) });

beforeEach(() => {
  folders = new Map();
  locked = false;
  disk = Infinity;
  browser({ getDirectory: async () => root, estimate: async () => ({ usage: 0, quota: 1e10 }) });
});
/** The browser has `quota` bytes, and says what the kept ROMs take of them. */
const quota = (quota: number) => browser({ getDirectory: async () => root, estimate: async () => ({ usage: stored(), quota }) });
afterEach(() => vi.unstubAllGlobals());

describe('the kept ROM', () => {
  it('is stored without the empty end, and read back as the whole cartridge, in any range', async () => {
    const image = cartridge();
    const rom = named(image);
    expect(rom.bytes).toBe(90_000);
    expect(await findKeptRom('platinum')).toBeNull();
    // A file cut to the bytes in use (a trimmed ROM) is the same cartridge.
    expect(await keepRom(picked(image.subarray(0, 100_000)), rom)).toBeNull();
    expect([...folders.get(PLATINUM)!.values()].map((f) => f.length)).toEqual([90_000]);
    expect(await findKeptRom('platinum')).toEqual(rom);
    const opened = await openKeptRom(rom);
    expect(opened.size).toBe(image.length);
    for (const [a, b] of [[0, 0x200], [0, image.length], [89_990, 90_010], [100_000, 100_100], [5000, 5000]] as const) expect(Buffer.compare(new Uint8Array(opened.read(a, b)), image.subarray(a, b)), `${a} to ${b}`).toBe(0);
  });

  it('with one changed byte is refused, and deleted', async () => {
    const rom = named(cartridge());
    await keepRom(picked(cartridge()), rom);
    [...folders.get(PLATINUM)!.values()][0]![50_000]! ^= 1;
    const refused = await openKeptRom(rom).catch((e: Error) => e);
    expect(refused).toBeInstanceOf(KeptRomError);
    expect((refused as Error).message).toMatch(/damaged/);
    expect(await findKeptRom('platinum')).toBeNull();
  });

  it('that the browser does not open stays, for another try', async () => {
    const rom = named(cartridge());
    await keepRom(picked(cartridge()), rom);
    locked = true;
    await expect(openKeptRom(rom)).rejects.toMatchObject({ message: expect.stringMatching(/did not open it/) as string, details: 'in use' });
    locked = false;
    expect(await findKeptRom('platinum')).toEqual(rom);
  });

  it('is one: a new import takes the place of the ROM kept before', async () => {
    await keepRom(picked(cartridge(1)), named(cartridge(1)));
    await keepRom(picked(cartridge(2)), named(cartridge(2)));
    expect(folders.get(PLATINUM)!.size).toBe(1);
    expect(await findKeptRom('platinum')).toEqual(named(cartridge(2)));
  });

  it('is kept only when the next conversion still fits after it', async () => {
    const image = cartridge();
    const rom = named(image);
    const free = (bytes: number) => browser({ getDirectory: async () => root, estimate: async () => ({ usage: 1000, quota: 1000 + bytes }) });
    const least = MIN_FREE_BYTES + rom.bytes;
    free(least - 1);
    expect(await keepRom(picked(image), rom)).toBe('no room');
    expect(await findKeptRom('platinum')).toBeNull();
    free(least);
    expect(await keepRom(picked(image), rom)).toBeNull();
  });

  it('leaves nothing behind when the disk fills up on the way', async () => {
    const image = new Uint8Array(20 * 1024 * 1024).fill(7);
    disk = 10 * 1024 * 1024;
    expect(await keepRom(picked(image), { game: 'platinum', sha1: 'a'.repeat(40), bytes: image.length })).toBe('QuotaExceededError: full');
    expect(folders.size).toBe(0);
  });

  it('that was cut off counts as none, and its room is given back', async () => {
    const { sha1, bytes } = named(cartridge());
    const files = new Map([[`${sha1}-${bytes}.nds`, new Uint8Array(bytes - 1)]]);
    folders.set(PLATINUM, files);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await findKeptRom('platinum')).toBeNull();
    expect(files.size).toBe(0);
  });

  it('in a browser without this storage: none is found, none is kept, and deleting it is no error', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const refusing = { getDirectory: () => Promise.reject(error('SecurityError', 'refused')) };
    for (const storage of [refusing, {}]) {
      browser(storage);
      expect(await findKeptRom('platinum')).toBeNull();
      await expect(removeKeptRom('platinum')).resolves.toBeUndefined();
      expect(await keepRom(picked(cartridge()), named(cartridge()))).toMatch(/Error/);
    }
  });

  it('of Platinum stays where every version has looked for it, and one of HeartGold is not taken for it', async () => {
    const [platinum, heartgold] = [cartridge(1), cartridge(2)];
    await keepRom(picked(heartgold), named(heartgold, 'heartgold'));
    expect(await findKeptRom('platinum')).toBeNull();
    await keepRom(picked(platinum), named(platinum));
    expect([...folders.get(PLATINUM)!.keys()]).toEqual([`${sha1(platinum)}-90000.nds`]);
    expect([...folders.get(HEARTGOLD)!.keys()]).toEqual([`${sha1(heartgold)}-90000.nds`]);
    expect(await findKeptRoms()).toEqual([named(platinum), named(heartgold, 'heartgold')]);
    expect((await openKeptRom(named(heartgold, 'heartgold'))).read(0, 1)).toEqual(new Uint8Array([2]).buffer);
    // Each is deleted by itself.
    expect(await freeHeartGold()).toBe(true);
    expect(await findKeptRoms()).toEqual([named(platinum)]);
    expect(await freeHeartGold()).toBe(false);
  });

  it("of HeartGold gives its room to Platinum's, and only when that helps", async () => {
    const [platinum, heartgold] = [cartridge(1), cartridge(2, 100_000)];
    const both = () => findKeptRoms().then((roms) => roms.map((r) => r.game));
    await keepRom(picked(heartgold), named(heartgold, 'heartgold'));
    // By what the browser says is free.
    quota(MIN_FREE_BYTES + 90_000 - 1);
    expect(await keepRom(picked(platinum), named(platinum))).toBe('no room');
    expect(await both()).toEqual(['heartgold']);
    quota(MIN_FREE_BYTES + 90_000);
    expect(await keepRom(picked(platinum), named(platinum))).toBeNull();
    expect(await both()).toEqual(['platinum']);
    // Platinum's never does for HeartGold's.
    expect(await keepRom(picked(heartgold), named(heartgold, 'heartgold'))).toBe('no room');
    expect(await both()).toEqual(['platinum']);

    // By a disk that is full although the browser said there is room.
    quota(1e10);
    folders.clear();
    await keepRom(picked(heartgold), named(heartgold, 'heartgold'));
    disk = 150_000;
    expect(await keepRom(picked(platinum), named(platinum))).toBeNull();
    expect(await both()).toEqual(['platinum']);
    expect(await keepRom(picked(heartgold), named(heartgold, 'heartgold'))).toMatch(/full/);
    expect(await both()).toEqual(['platinum']);
  });

  it('of HeartGold that is damaged is deleted alone, in words of its own', async () => {
    const [platinum, heartgold] = [cartridge(1), cartridge(2)];
    await keepRom(picked(platinum), named(platinum));
    await keepRom(picked(heartgold), named(heartgold, 'heartgold'));
    [...folders.get(HEARTGOLD)!.values()][0]![50_000]! ^= 1;
    await expect(openKeptRom(named(heartgold, 'heartgold'))).rejects.toThrow(/damaged.*Add your HeartGold ROM file again/);
    expect(await findKeptRoms()).toEqual([named(platinum)]);
  });

  it.skipIf(!process.env.OPENSINNOH_NDS_ROM)('of the player reads back as the file, byte for byte', async () => {
    const image = new Uint8Array(readFileSync(process.env.OPENSINNOH_NDS_ROM!));
    const rom = named(image);
    expect(await keepRom(picked(image), rom)).toBeNull();
    const opened = await openKeptRom(rom);
    console.log(`kept ROM: ${rom.bytes} of ${image.length} bytes`);
    expect(opened.size).toBe(image.length);
    // The importer reads ranges: as it does, over the whole cartridge.
    for (let at = 0; at < image.length; at += 5_000_000) expect(Buffer.compare(new Uint8Array(opened.read(at, Math.min(at + 5_000_000, image.length))), image.subarray(at, at + 5_000_000)), `at ${at}`).toBe(0);
  });
});
