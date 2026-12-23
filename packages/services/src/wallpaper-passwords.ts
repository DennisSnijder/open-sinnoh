/**
 * The PC wallpapers' passwords (decomp overlay006/wallpaper_passwords.c, behaviour only): four Easy Chat words, each a
 * place in the ROM's password word bank, carry the wallpaper and the trainer id they were made for.
 */
import { EXTRA_WALLPAPERS } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';

/** The four words. */
export type Password = readonly [Id, Id, Id, Id];
/** The wallpaper byte's high half in a real password. */
const MARK = 6;

/** Turns a whole big-endian number of `bits` bits right by `by`. */
const rotateRight = (value: bigint, bits: number, by: number) => ((value >> BigInt(by)) | (value << BigInt(bits - by))) & ((1n << BigInt(bits)) - 1n);
const toNumber = (bytes: readonly number[]) => bytes.reduce((n, b) => (n << 8n) | BigInt(b), 0n);
const toBytes = (n: bigint, count: number) => Array.from({ length: count }, (_, i) => Number((n >> BigInt((count - 1 - i) * 8)) & 0xffn));

/** The unlockable wallpaper (0–7) `password` gives the trainer (its id's low half), or null when it is not a password of theirs. */
export function passwordWallpaper(bank: readonly Id[], trainerId: number, password: Password): number | null {
  const places = password.map((w) => bank.indexOf(w));
  if (places.includes(-1)) return null;
  // The first word's place, then how far each next word is past the one before it, round the bank.
  const code = places.map((p, i) => (i === 0 ? p : (p - places[i - 1]! + bank.length) % bank.length));
  if (code.some((c) => c > 0xff)) return null;
  const [a, b, c, check] = toBytes(rotateRight(toNumber(code), 32, 5), 4) as [number, number, number, number];
  const mask = (check >> 4) | (check & 0xf0);
  const [head, high, low] = toBytes(rotateRight(toNumber([a ^ mask, b ^ mask, c ^ mask]), 24, check & 0xf), 3) as [number, number, number];
  const wallpaper = head & 0xf;
  const [idHigh, idLow] = [high ^ head, low ^ head];
  if (wallpaper >= EXTRA_WALLPAPERS || head >> 4 !== MARK) return null;
  if (((idHigh << 8) | idLow) !== (trainerId & 0xffff)) return null;
  return check === (((head + idHigh) * idLow) & 0xff) ? wallpaper : null;
}
