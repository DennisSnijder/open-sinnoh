/**
 * A Pokémon Platinum cartridge save (docs/research/cartridge-save.md): 512 KiB of flash holding two copies, each with a
 * general and a storage block. A block ends in a footer (counters, size, signature, id, CRC-16); the game loads the
 * newest pair that is whole, and so does `openCartSave`.
 */
import { KOREAN } from '@opensinnoh/core';

export const SAVE_SIZE = 0x80000;
/** The second copy starts halfway. */
export const COPY = 0x40000;
export const GENERAL = { id: 0, at: 0, size: 0xcf2c } as const;
export const STORAGE = { id: 1, at: 0xcf2c, size: 0x121e4 } as const;
export const FOOTER_SIZE = 0x14;
/** The footers' signature: a date, one of every game but the Korean ones, which have their own and load no other. */
const SIGNATURE = 0x20060623;
const KOREAN_SIGNATURE = 0x20070903;
export const signatureOf = (language: number): number => (language === KOREAN ? KOREAN_SIGNATURE : SIGNATURE);
/** The Hall of Fame's own block, in each copy's half: its footer is 16 bytes with the counter second. */
export const HALL_OF_FAME = { id: 0, at: 0x20000, size: 0x2ab0 } as const;
/** The blocks after it, with the same footer: the Battle Hall's list and the four battles recorded. `size` without the footer. */
export const BATTLE_HALL = { id: 1, at: 0x23000, size: 0xba0, species: 495 } as const;
const RECORDINGS = [2, 3, 4, 5].map((id) => ({ id, at: 0x20000 + id * 0x2000, size: 0x1d50 }));
/** The general block's size in the other games of the generation. */
const DIAMOND_PEARL_GENERAL = 0xc100;
const HEARTGOLD_GENERAL = 0xf628;
/**
 * Why a file cannot be brought over: `size` less than half the cartridge's memory, `diamond-pearl` / `heartgold` another game's save, `not-platinum`
 * no save of these games, `unused` a cartridge never saved on, `damaged` neither copy whole, `language` a Korean
 * game's, whose letters no other game's font has, `challenge` saved inside a Battle Frontier challenge, `game` the loaded game is not Platinum.
 */
export type CartSaveErrorCode = 'size' | 'diamond-pearl' | 'heartgold' | 'not-platinum' | 'unused' | 'damaged' | 'language' | 'challenge' | 'game';

export class CartSaveError extends Error {
  constructor(
    readonly code: CartSaveErrorCode,
    detail: string,
  ) {
    super(`cartridge save: ${detail}`);
    this.name = 'CartSaveError';
  }
}

/** CRC-16-CCITT, starting at 0xffff (the DS SDK's MATH_CalcCRC16CCITT). */
export function crc16(bytes: Uint8Array): number {
  let crc = 0xffff;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

/** Little-endian reads. */
export class Bytes {
  private readonly view: DataView;

  constructor(readonly data: Uint8Array) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  u8 = (at: number): number => this.view.getUint8(at);
  u16 = (at: number): number => this.view.getUint16(at, true);
  s16 = (at: number): number => this.view.getInt16(at, true);
  u32 = (at: number): number => this.view.getUint32(at, true);
  s32 = (at: number): number => this.view.getInt32(at, true);
  /** An s64 of seconds (the DS's clock counts from 2000: exact in a double). */
  s64 = (at: number): number => Number(this.view.getBigInt64(at, true));
  slice = (at: number, size: number): Uint8Array => this.data.subarray(at, at + size);
  at = (at: number, size: number): Bytes => new Bytes(this.slice(at, size));
}

/** The same with little-endian writes, each cut to its size as the game's stores are. */
export class Writer extends Bytes {
  private readonly out: DataView;

  constructor(data: Uint8Array) {
    super(data);
    this.out = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  w8 = (at: number, v: number): void => this.out.setUint8(at, v);
  w16 = (at: number, v: number): void => this.out.setUint16(at, v, true);
  w32 = (at: number, v: number): void => this.out.setUint32(at, v, true);
  w64 = (at: number, v: number): void => this.out.setBigInt64(at, BigInt(v), true);
  put = (at: number, bytes: Uint8Array): void => this.data.set(bytes, at);
  part = (at: number, size: number): Writer => new Writer(this.slice(at, size));
}

interface Block {
  bytes: Bytes;
  /** Counts whole saves (both blocks); a quick save writes the general block alone and leaves it. */
  saves: number;
  /** Counts the writes of this block. */
  writes: number;
}

export interface CartSave {
  general: Bytes;
  storage: Bytes;
  /** The Hall of Fame's block, null when neither copy is whole (none written yet). */
  hallOfFame: Bytes | null;
  /** The Battle Hall's list of streaks, by the key the general block has for it. */
  battleHall: (key: number) => Bytes | null;
  /** A Korean game's (its signature). */
  korean: boolean;
  /**
   * `newest`; `older`: a part of the file is damaged, so this may be the save before the last one; `mixed`: and the two
   * blocks are of different saves, so the PC boxes may be older or newer than all the rest.
   */
  copy: 'newest' | 'older' | 'mixed';
}

function readBlock(file: Uint8Array, copy: number, kind: { id: number; at: number; size: number }, signature: number): Block | null {
  const bytes = new Bytes(file.subarray(copy + kind.at, copy + kind.at + kind.size));
  const foot = kind.size - FOOTER_SIZE;
  if (bytes.u32(foot + 8) !== kind.size || bytes.u32(foot + 12) !== signature || bytes.u8(foot + 16) !== kind.id) return null;
  if (bytes.u16(foot + 18) !== crc16(bytes.slice(0, foot))) return null;
  return { bytes, saves: bytes.u32(foot), writes: bytes.u32(foot + 4) };
}

/** Which of two counters is newer (> 0: `a`), wrapping past 0xffffffff. */
function newer(a: number, b: number): number {
  if (a === 0xffffffff && b === 0) return -1;
  if (a === 0 && b === 0xffffffff) return 1;
  return a - b;
}

/** The copies that are whole, the newest first (the first copy on a tie). */
function byAge(blocks: readonly (Block | null)[]): Block[] {
  return blocks.filter((b) => b !== null).sort((a, b) => newer(b.saves, a.saves) || newer(b.writes, a.writes));
}

/** The copies of an extra block that are whole, the newest first. */
const extraBlocks = (file: Uint8Array, { id, at, size }: { id: number; at: number; size: number }, signature: number): Bytes[] =>
  [0, COPY]
    .flatMap((copy) => {
      const b = new Bytes(file.subarray(copy + at, copy + at + size + 16));
      const whole = b.u32(size) === signature && b.u32(size + 8) === size && b.u16(size + 12) === id && b.u16(size + 14) === crc16(b.slice(0, size + 14));
      return whole ? [{ bytes: b.at(0, size), saves: b.u32(size + 4) }] : [];
    })
    .sort((a, b) => newer(b.saves, a.saves))
    .map((b) => b.bytes);

/** Writes an extra block into both copies. */
function putExtra(file: Uint8Array, { id, at, size }: { id: number; at: number; size: number }, data: Uint8Array, signature: number): void {
  const block = new Writer(new Uint8Array(size + 16));
  block.put(0, data);
  [signature, 1, size, id].forEach((v, i) => block.w32(size + i * 4, v));
  block.w16(size + 14, crc16(block.slice(0, size + 14)));
  for (const copy of [0, COPY]) file.set(block.data, copy + at);
}

/**
 * The cartridge's memory out of the file. Emulators and tools put something of their own after it (DeSmuME's .dsv, a
 * dump padded to a larger size) or before it (Action Replay's .duc). A dump of half the size holds the first copy alone:
 * the other is blank here.
 */
function flash(file: Uint8Array): Uint8Array {
  if (file.length < COPY) throw new CartSaveError('size', `${file.length} bytes`);
  if (file.length < SAVE_SIZE) {
    const whole = new Uint8Array(SAVE_SIZE).fill(0xff);
    whole.set(file.subarray(0, COPY));
    return whole;
  }
  const [first, last] = [file.subarray(0, SAVE_SIZE), file.subarray(-SAVE_SIZE)];
  const holds = (part: Uint8Array) => [SIGNATURE, KOREAN_SIGNATURE].some((s) => holdsSave(part, s));
  return !holds(first) && holds(last) ? last : first;
}

const holdsSave = (flash: Uint8Array, signature: number): boolean => [0, COPY].some((copy) => readBlock(flash, copy, GENERAL, signature));

/** Flash never written: one byte throughout (0xff, or the 0 some emulators fill with). */
const blank = (bytes: Uint8Array): boolean => bytes.every((b) => b === bytes[0]);

/** A block no save was written to: blank, or with the footer of 0xff that the first save puts in all four (decomp SaveBlockFooter_Erase). */
const unwritten = (block: Uint8Array): boolean => blank(block) || block.subarray(-FOOTER_SIZE).every((b) => b === 0xff);

/** Names the game or state of a file with no whole Platinum save in it. */
function refuse(file: Uint8Array): never {
  const all = new Bytes(file);
  // A block's footer: its size 12 bytes before its end, the signature 8 before.
  const ends = (size: number, signature: number) => [0, COPY].some((copy) => all.u32(copy + size - 12) === size && all.u32(copy + size - 8) === signature);
  for (const signature of [SIGNATURE, KOREAN_SIGNATURE]) {
    if (ends(DIAMOND_PEARL_GENERAL, signature)) throw new CartSaveError('diamond-pearl', 'a Diamond or Pearl save');
    if (ends(HEARTGOLD_GENERAL, signature)) throw new CartSaveError('heartgold', 'a HeartGold or SoulSilver save');
    if (ends(GENERAL.size, signature)) throw new CartSaveError('damaged', 'no copy is whole');
  }
  if ([0, COPY].every((copy) => blank(file.subarray(copy, copy + GENERAL.size + STORAGE.size)))) throw new CartSaveError('unused', 'never saved on');
  throw new CartSaveError('not-platinum', 'no save of this game');
}

/** The pair of blocks the game loads (decomp SaveData_LoadCheck): of one save, or else the pair it makes do with; null when it gives up. */
function pair([general, oldGeneral]: Block[], [storage, oldStorage]: Block[]): [Block, Block] | null {
  if (!general || !storage) return null;
  if (general.saves === storage.saves) return [general, storage];
  if (oldGeneral) return [oldGeneral, storage];
  if (!oldStorage) return [general, storage];
  return general.saves === oldStorage.saves ? [general, oldStorage] : null;
}

/** Finds the save the game would load. */
export function openCartSave(input: Uint8Array): CartSave {
  const file = flash(input);
  const korean = holdsSave(file, KOREAN_SIGNATURE);
  const signature = korean ? KOREAN_SIGNATURE : SIGNATURE;
  // Half a dump: the newest save may have been in the other half.
  let damaged = input.length < SAVE_SIZE;
  const read = (kind: typeof GENERAL | typeof STORAGE) =>
    byAge(
      [0, COPY].map((copy) => {
        const block = readBlock(file, copy, kind, signature);
        if (!block && !unwritten(file.subarray(copy + kind.at, copy + kind.at + kind.size))) damaged = true;
        return block;
      }),
    );
  const generals = read(GENERAL);
  const storages = read(STORAGE);
  if (!generals.length && !storages.length) refuse(file);
  const found = pair(generals, storages);
  if (!found) throw new CartSaveError('damaged', 'no pair of blocks the game would load');
  const [general, storage] = found;
  const newest = !damaged && general === generals[0] && storage === storages[0];
  return { general: general.bytes, storage: storage.bytes, hallOfFame: extraBlocks(file, HALL_OF_FAME, signature)[0] ?? null, battleHall: (key) => extraBlocks(file, BATTLE_HALL, signature).find((b) => b.u32(0) === key) ?? null, korean, copy: general.saves !== storage.saves ? 'mixed' : newest ? 'newest' : 'older' };
}

/** Ends a block: its counters, size, signature, id and CRC. */
function closeBlock(block: Writer, id: number, count: number, signature: number): void {
  const foot = block.data.length - FOOTER_SIZE;
  [count, count, block.data.length, signature, id].forEach((v, i) => block.w32(foot + i * 4, v));
  block.w16(foot + 18, crc16(block.slice(0, foot)));
}

/**
 * The cartridge's memory with this save in both copies, the first the newer, as after two saves in a row. Everything else
 * is as an unused cartridge has it. With a Battle Hall list come the four empty battle recordings: the game makes these blocks together. `language`: the game that is to load it.
 */
export function writeCartSave(general: Writer, storage: Writer, fame: Uint8Array | null, battleHall: Uint8Array | null, language: number): Uint8Array {
  const signature = signatureOf(language);
  const file = new Uint8Array(SAVE_SIZE).fill(0xff);
  for (const [copy, count] of [[0, 2], [COPY, 1]] as const) {
    closeBlock(general, GENERAL.id, count, signature);
    closeBlock(storage, STORAGE.id, count, signature);
    file.set(general.data, copy + GENERAL.at);
    file.set(storage.data, copy + STORAGE.at);
  }
  if (fame) putExtra(file, HALL_OF_FAME, fame, signature);
  if (battleHall) {
    putExtra(file, BATTLE_HALL, battleHall, signature);
    for (const r of RECORDINGS) putExtra(file, r, new Uint8Array([0xff, 0xff, 0xff, 0xff]), signature);
  }
  return file;
}
