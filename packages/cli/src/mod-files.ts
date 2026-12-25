/**
 * The installer's limits and file checks (packages/game mod-files.ts) on a mod's folder, for `check` and `pack`. Its
 * pictures are decoded here with zlib, as far as the browser's decoder would get: a damaged PNG is found, a JPEG is
 * checked by its header only.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, inflateSync } from 'node:zlib';
import type { PackData } from '@opensinnoh/core';
import { brokenPicture, inspectModFiles, MOD_LIMITS, type GamePacks, type ModProblem } from '@opensinnoh/game';

/** A path a record names in the mod (`<id>:<path>`): one file inside it, never `.`, `..` or a folder. */
function recordFile(dir: string, ref: string, path: string): Uint8Array | undefined {
  if (path.split('/').some((part) => part === '' || part === '.' || part === '..')) throw new Error(`${ref} is not a path of a file in the mod (no ".", ".." or empty parts)`);
  const file = join(dir, path);
  if (!existsSync(file)) return undefined;
  if (!statSync(file).isFile()) throw new Error(`${ref} names a folder: a record names one file`);
  return readFileSync(file);
}

/** The files the game reads of the mod in `dir` (what `pack` zips beside the pack's own), and what is wrong with them. */
export function modFolder(dir: string, mod: PackData, game: GamePacks): { files: string[]; problems: ModProblem[] } {
  const { id } = mod.manifest;
  const { files, pictures, problems } = inspectModFiles(id, game.registries, (path) => recordFile(dir, `${id}:${path}`, path));
  const broken = pictures.filter((p) => p.type === 'image/png' && !pngDecodes(p.bytes)).map(brokenPicture);
  return { files, problems: [...problems, ...broken] };
}

/** What is wrong with a mod's size: `files` are all it ships, with their sizes. */
export function sizeProblem(id: string, sizes: readonly number[]): string | null {
  const { files, megabytes } = MOD_LIMITS;
  const bytes = sizes.reduce((n, s) => n + s, 0);
  if (bytes > megabytes * 1024 * 1024) return `${id} is ${(bytes / 1024 / 1024).toFixed(0)} MB: a mod can be at most ${megabytes} MB`;
  return sizes.length > files ? `${id} has ${sizes.length} files: a mod can have at most ${files}` : null;
}

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** Whether a PNG (its header checked by `pictureHead`) is whole: its image chunks match their checksums and inflate to all of its pixels. */
export function pngDecodes(png: Uint8Array): boolean {
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const data: Uint8Array[] = [];
  let ended = false;
  for (let at = 8; !ended && at + 12 <= v.byteLength; ) {
    const length = v.getUint32(at);
    if (at + 12 + length > v.byteLength) return false;
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    // An upper-case first letter: a chunk the picture needs.
    if (/^[A-Z]/.test(type) && crc32(png.subarray(at + 4, at + 8 + length)) !== v.getUint32(at + 8 + length)) return false;
    if (type === 'IDAT') data.push(png.subarray(at + 8, at + 8 + length));
    ended = type === 'IEND';
    at += 12 + length;
  }
  const [width, height, depth, channels, interlaced] = [v.getUint32(16), v.getUint32(20), v.getUint8(24), CHANNELS[v.getUint8(25)], v.getUint8(28) === 1];
  if (!ended || !channels) return false;
  const row = (w: number) => (w ? 1 + Math.ceil((w * depth * channels) / 8) : 0);
  // Interlaced (Adam7): seven smaller pictures, each its own rows.
  const passes = interlaced ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] : [[0, 0, 1, 1]];
  const size = passes.reduce((n, [x, y, dx, dy]) => n + row(Math.max(0, Math.ceil((width - x!) / dx!))) * Math.max(0, Math.ceil((height - y!) / dy!)), 0);
  try {
    return inflateSync(Buffer.concat(data), { maxOutputLength: size + 64 * 1024 }).byteLength >= size;
  } catch {
    return false;
  }
}
