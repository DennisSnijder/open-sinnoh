/** ROM file boundary: size bounds and whole-file SHA1 against the supported list. */
import { readHeader, sha1Hex, SUPPORTED_ROMS, type SupportedRom } from '@opensinnoh/nds';
import { S } from './strings/index.ts';

const MIN_ROM_BYTES = 0x200;
const MAX_ROM_BYTES = 512 * 1024 * 1024;

/** Cheap check before reading the file into memory. Returns an error message or null. */
export function checkRomSize(size: number): string | null {
  if (size < MIN_ROM_BYTES) return S.rom.tooSmall(size);
  if (size > MAX_ROM_BYTES) return S.rom.tooLarge(Math.round(size / 1048576));
  return null;
}

/** The games by their code's first three letters (the fourth is the region). */
const GAMES: Readonly<Record<string, 'platinum' | 'heartgold' | 'soulsilver'>> = { CPU: 'platinum', IPK: 'heartgold', IPG: 'soulsilver' };

/**
 * Which game a file says it is (its header's game code), or null: only to send it to its place on the ROM page at once.
 * What is imported is still decided by the whole file's SHA-1, in the worker.
 */
export async function romGame(file: Blob): Promise<'platinum' | 'heartgold' | 'soulsilver' | null> {
  try {
    return GAMES[String.fromCharCode(...new Uint8Array(await file.slice(0x0c, 0x0f).arrayBuffer()))] ?? null;
  } catch {
    return null; // The file cannot be read (moved, or not permitted): the import reads it too, and says so.
  }
}

export type RomCheck = { ok: true; sha1: string; rom: SupportedRom } | { ok: false; sha1: string; message: string };

/** `heartgold`: the HeartGold game is on (heartgold-preview.ts); off, it is no supported game. */
export async function verifyRom(bytes: Uint8Array, heartgold: boolean): Promise<RomCheck> {
  const sizeError = checkRomSize(bytes.byteLength);
  const sha1 = await sha1Hex(bytes);
  if (sizeError) return { ok: false, sha1, message: sizeError };
  const rom = SUPPORTED_ROMS[sha1];
  if (rom && (heartgold || rom.base !== 'heartgold')) return { ok: true, sha1, rom };
  const header = readHeader(bytes);
  const code = /^[A-Z0-9]{4}$/.test(header.gameCode) ? S.rom.gameCode(header.gameCode, header.version) : '';
  const names = Object.values(SUPPORTED_ROMS)
    .filter((r) => heartgold || r.base !== 'heartgold')
    .map((r) => r.name)
    .join(', ');
  return { ok: false, sha1, message: S.rom.notSupported(code, names) };
}
