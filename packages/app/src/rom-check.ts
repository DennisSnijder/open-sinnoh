/**
 * The ROM file's boundary. The page looks at a picked file's first bytes (`identify`): which game it is, or why it is none
 * of ours, told by content and never by its name. The worker then checks the whole file's SHA-1 against the supported list
 * (`verifyRom`), which alone decides what is imported. A refusal says what to do next; what only a bug report needs (the
 * code in the header, the SHA-1) goes in its details.
 */
import { HGSS_ROMS, release, romsOfBase, sha1OfPieces, SUPPORTED_ROMS, type SupportedRom } from '@opensinnoh/nds';
import { S } from './strings/index.ts';
import type { FailureReason, RefusalReason } from './telemetry/analytics.ts';

export const HEADER_BYTES = 0x200;
const MAX_ROM_BYTES = 512 * 1024 * 1024;

/** `reason`: the same for the counts, which never have the words or the file. */
export interface Refusal<Reason extends string = RefusalReason> {
  message: string;
  details?: string;
  reason: Reason;
}

/** Cheap check before reading the file into memory. Returns an error message or null. */
export function checkRomSize(size: number): string | null {
  if (size < HEADER_BYTES) return S.rom.tooSmall(size);
  if (size > MAX_ROM_BYTES) return S.rom.tooLarge(Math.round(size / 1048576));
  return null;
}

export type RomGame = 'platinum' | 'heartgold' | 'soulsilver';
/** The games by their code's first three letters (the fourth is the region). */
const GAMES: Readonly<Record<string, RomGame>> = { CPU: 'platinum', IPK: 'heartgold', IPG: 'soulsilver' };
/** The other Pokémon games of the DS, by name. */
const OTHERS: Readonly<Record<string, string>> = { ADA: 'Diamond', APA: 'Pearl', IRB: 'Black', IRA: 'White', IRE: 'Black 2', IRD: 'White 2' };
/** The code's last letter in the languages Platinum came out in and OpenSinnoh does not offer: Japanese, Korean. */
const OTHER_LANGUAGES = 'JK';

const ARCHIVES = [
  [0x50, 0x4b, 0x03, 0x04], // zip
  [0x37, 0x7a, 0xbc, 0xaf], // 7z
  [0x52, 0x61, 0x72, 0x21], // rar
  [0x1f, 0x8b], // gzip
];
/** A DS cartridge's save memory (256 or 512 KB), alone or with what DeSmuME (.dsv) and Action Replay (.duc) put around it. */
const SAVE_SIZES = [0x40000, 0x80000, 0x80000 + 122, 0x80000 + 500];
/** The checksum of the Nintendo logo in every DS ROM's header (0x15c). */
const LOGO_CHECKSUM = 0xcf56;

interface Header {
  /** The game code, and the ROM's revision. */
  code: string;
  revision: number;
  /** The bytes in use, and the cartridge's size: what is between them is 0xff. */
  used: number;
  full: number;
}

function readHeader(head: Uint8Array): Header {
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  return { code: String.fromCharCode(...head.subarray(0x0c, 0x10)), revision: view.getUint8(0x1e), used: view.getUint32(0x80, true), full: 0x20000 * 2 ** view.getUint8(0x14) };
}

/** The size of the cartridge a ROM's first bytes tell of (a damaged header's too: never more than a ROM can be). */
export const cartridgeSize = (head: Uint8Array): number => Math.min(readHeader(head).full, MAX_ROM_BYTES);

const isBuild = (h: Header) => (r: { gameCode: string; revision: number }): boolean => r.gameCode === h.code && r.revision === h.revision;
const buildsOf = (h: Header): SupportedRom[] => Object.values(SUPPORTED_ROMS).filter(isBuild(h));
/** Whether a release of ours has this header: one of the games (in preview too), or HeartGold's and SoulSilver's for Johto. */
const supported = (h: Header): boolean => buildsOf(h).length > 0 || Object.values(HGSS_ROMS).some(isBuild(h));
const platinumNames = (): string => [...new Set(romsOfBase('platinum').map(([, r]) => S.rom.release(r.title, r.region, r.revision)))].join(', ');

/**
 * Which game a file says it is, and why it cannot be used when that is plain from its first bytes. `preview`: the page was
 * opened with `?preview`, for work on a build that players cannot use yet (`SupportedRom.preview`).
 */
export async function identify(file: Blob, preview = false): Promise<{ game: RomGame | null; refusal: Refusal | null }> {
  let head: Uint8Array;
  try {
    head = new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer());
  } catch (e) {
    return { game: null, refusal: { reason: 'unreadable', message: S.rom.unreadable, details: (e as Error).message } };
  }
  const refuse = (reason: RefusalReason, message: string, details?: string) => ({ game: null, refusal: { reason, message, ...(details ? { details } : {}) } });
  if (ARCHIVES.some((magic) => magic.every((b, i) => head[i] === b))) return refuse('archive', S.rom.isArchive);
  if (new TextDecoder().decode(head).includes('"lantern-nds-save"')) return refuse('save_file', S.rom.isSave);
  const size = checkRomSize(file.size);
  if (size) return refuse(file.size < HEADER_BYTES ? 'too_small' : 'too_large', size);
  const h = readHeader(head);
  const game = GAMES[h.code.slice(0, 3)];
  const details = S.rom.gameCode(h.code, h.revision);
  if (game) {
    if (game !== 'platinum') return supported(h) ? { game, refusal: null } : refuse(Object.values(HGSS_ROMS).some((r) => r.gameCode === h.code) ? 'other_release' : 'other_language', S.rom.otherJohto, details);
    if (buildsOf(h).some((r) => preview || !r.preview)) return { game, refusal: null };
    return OTHER_LANGUAGES.includes(h.code[3]!) ? refuse('other_language', S.rom.otherLanguage, details) : refuse('other_release', S.rom.otherRelease(platinumNames()), details);
  }
  const other = OTHERS[h.code.slice(0, 3)];
  if (other) return refuse('other_game', S.rom.otherPokemon(other), details);
  if (new DataView(head.buffer).getUint16(0x15c, true) === LOGO_CHECKSUM) return refuse('other_game', S.rom.otherGame, details);
  return SAVE_SIZES.includes(file.size) ? refuse('save_file', S.rom.isSave) : refuse('not_a_rom', S.rom.notARom);
}

/**
 * The cartridge's whole image. Many tools cut off its unused end, which is all 0xff: that is put back, beside the file and
 * not in a second copy of it, so a trimmed ROM has the SHA-1 of the whole one.
 */
export async function wholeImage(file: Blob): Promise<Blob> {
  const h = readHeader(new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer()));
  if (!supported(h) || file.size >= h.full) return file;
  return new Blob([file, new Uint8Array(h.full - file.size).fill(0xff)]);
}

/** A cartridge's whole image, read a range at a time (synchronously: the importers are). */
export interface RomImage {
  size: number;
  read(start: number, end: number): ArrayBuffer;
  close(): void;
}

/** How much of an image is in use: all but the 0xff at its end. */
export function bytesInUse(image: Uint8Array): number {
  let end = image.length;
  while (end > 0 && image[end - 1] === 0xff) end--;
  return end;
}

type Pieces = Iterable<Uint8Array> | AsyncIterable<Uint8Array>;

/**
 * A file from its start to its end; each piece is gone once the next is asked for. As a stream: Safari keeps what every
 * other way of reading a file read.
 */
export async function* piecesOf(file: Blob): AsyncGenerator<Uint8Array> {
  const reader = file.stream().getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    yield next.value;
    // Not when a browser hands out parts of one buffer: the next piece would go with it.
    if (next.value.length === next.value.buffer.byteLength) release([next.value.buffer]);
  }
}

/** The SHA-1 of an image that comes in pieces, and how many of its bytes are in use. */
export async function hashImage(pieces: Pieces): Promise<{ sha1: string; used: number }> {
  let used = 0;
  async function* counted(): AsyncGenerator<Uint8Array> {
    let at = 0;
    for await (const piece of pieces) {
      const inPiece = bytesInUse(piece);
      if (inPiece) used = at + inPiece;
      at += piece.length;
      yield piece;
    }
  }
  const sha1 = await sha1OfPieces(counted());
  return { sha1, used };
}

/** `used`: the image's bytes in use (kept-rom.ts). */
export type RomCheck = { ok: true; sha1: string; name: string; used: number } | ({ ok: false; sha1: string } & Refusal<FailureReason>);

/**
 * Checks the whole image (`wholeImage`) of the player's file. `addon`: it must be a HeartGold or SoulSilver ROM, for
 * Johto; else a base game: Platinum, and HeartGold with its preview on (`heartgold`, heartgold-preview.ts).
 */
export async function verifyRom(image: Blob, file: Blob, { addon, heartgold }: { addon: boolean; heartgold: boolean }): Promise<RomCheck> {
  const { sha1, used } = await hashImage(piecesOf(image));
  const base = SUPPORTED_ROMS[sha1];
  const rom = addon ? HGSS_ROMS[sha1] : base?.base === 'heartgold' && !heartgold ? undefined : base;
  if (rom) return { ok: true, sha1, name: rom.name, used };
  // The hash to report is the file's own.
  const own = image === file ? sha1 : (await hashImage(piecesOf(file))).sha1;
  const h = readHeader(new Uint8Array(await image.slice(0, HEADER_BYTES).arrayBuffer()));
  const game = GAMES[h.code.slice(0, 3)];
  const known = supported(h) && game && addon === (game !== 'platinum');
  const message = known ? (file.size < h.used ? S.rom.cutOff : S.rom.changed)(S.rom[game]) : addon ? S.rom.otherJohto : S.rom.notARom;
  return { ok: false, sha1: own, reason: known ? 'damaged' : 'other', message, details: `${S.rom.gameCode(h.code, h.revision)} ${S.rom.sha1(own)}` };
}
