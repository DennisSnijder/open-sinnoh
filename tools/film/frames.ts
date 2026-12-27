/** What a film's frames say, without a browser: which are the same, which stand out, and where they go on a sheet. */

export interface Frame {
  /** The game's tick, counted from the replay's start. */
  tick: number;
  /** Hash of the picture: equal for identical pictures. */
  hash: string;
  /** The PNG's name in the film's `frames` folder. */
  file: string;
}

/** A part of the screen, in CSS pixels. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A picture's pixels, RGBA; see-through where the on-screen controls are. */
export interface Picture {
  width: number;
  height: number;
  pixels: ArrayLike<number>;
}

/** Identical frames in a row, as their first one. */
export interface Run<T = Frame> {
  frame: T;
  count: number;
}

/** Folds what is the same in a row (by `key`) into one with a count. */
export function fold<T>(frames: readonly T[], key: (frame: T) => string): Run<T>[] {
  const runs: Run<T>[] = [];
  for (const frame of frames) {
    const last = runs.at(-1);
    if (last && key(last.frame) === key(frame)) last.count++;
    else runs.push({ frame, count: 1 });
  }
  return runs;
}

/** The mean difference of two pictures of one size, per colour channel (0 the same, 255 black against white). */
export function difference(a: Picture, b: Picture): number {
  if (a.width !== b.width || a.height !== b.height) throw new Error(`pictures of ${a.width}x${a.height} and ${b.width}x${b.height}`);
  let sum = 0;
  for (let i = 0; i < a.pixels.length; i += 4) for (let c = 0; c < 3; c++) sum += Math.abs(a.pixels[i + c]! - b.pixels[i + c]!);
  return sum / ((a.pixels.length / 4) * 3);
}

/** How far from pure black or white still counts as it. */
const BLANK_TOLERANCE = 4;

/** Fully black or white, the on-screen controls aside. */
export function blank(p: Picture): 'black' | 'white' | null {
  let min = 255;
  let max = 0;
  for (let i = 0; i < p.pixels.length; i += 4) {
    if (p.pixels[i + 3] === 0) continue;
    for (let c = 0; c < 3; c++) {
      min = Math.min(min, p.pixels[i + c]!);
      max = Math.max(max, p.pixels[i + c]!);
    }
  }
  return max <= BLANK_TOLERANCE ? 'black' : min >= 255 - BLANK_TOLERANCE ? 'white' : null;
}

/** A single frame stands out when it is at least this far from both neighbours … */
const STRONG = 16;
/** … and those are at most this share of that apart. */
const ALIKE = 0.25;

/**
 * The runs of one frame that look like a flash: far from both neighbours while those resemble each other, or fully
 * black or white between frames that are not. The film's first and last frame have one neighbour and are never named.
 */
export function oddFrames(runs: readonly Run[], pictures: readonly Picture[]): { tick: number; why: string }[] {
  const out: { tick: number; why: string }[] = [];
  for (let i = 1; i < runs.length - 1; i++) {
    if (runs[i]!.count !== 1) continue;
    const [before, here, after] = [pictures[i - 1]!, pictures[i]!, pictures[i + 1]!];
    const colour = blank(here);
    const far = Math.min(difference(before, here), difference(here, after));
    if (colour && blank(before) !== colour && blank(after) !== colour) out.push({ tick: runs[i]!.frame.tick, why: `fully ${colour}` });
    else if (far >= STRONG && difference(before, after) <= far * ALIKE) out.push({ tick: runs[i]!.frame.tick, why: `unlike both neighbours (${far.toFixed(0)} of 255)` });
  }
  return out;
}

/** The nth frame of each of two films, from their first marks; null past a film's end. */
export type Pair = [Frame | null, Frame | null];

export const pairs = (a: readonly Frame[], b: readonly Frame[]): Pair[] => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i] ?? null, b[i] ?? null]);
export const pairKey = ([a, b]: Pair): string => `${a?.hash} ${b?.hash}`;
export const differs = ([a, b]: Pair): boolean => a?.hash !== b?.hash;

/** Chromium draws no canvas longer than this. */
const MAX_SIDE = 16_000;
export const LABEL = 22;
export const GAP = 8;

export interface SheetLayout {
  columns: number;
  /** One picture's size. */
  width: number;
  height: number;
  cell: { width: number; height: number };
  sheet: { width: number; height: number };
}

/** A sheet of `cells` cells with `across` pictures of `size` each: about 3:2, its pictures as large as a canvas can hold (at most 320 px). */
export function sheetLayout(cells: number, across: number, size: { width: number; height: number }): SheetLayout {
  for (let long = 320; ; long *= 0.8) {
    const scale = Math.min(1, long / Math.max(size.width, size.height));
    const width = Math.round(size.width * scale);
    const height = Math.round(size.height * scale);
    const cell = { width: across * width + (across - 1) * 2 + GAP, height: height + LABEL + GAP };
    const columns = Math.min(cells, Math.max(1, Math.round(Math.sqrt((cells * cell.height * 1.5) / cell.width))));
    const sheet = { width: columns * cell.width + GAP, height: Math.ceil(cells / columns) * cell.height + GAP };
    if (Math.max(sheet.width, sheet.height) <= MAX_SIDE) return { columns, width, height, cell, sheet };
  }
}

export interface FilmReport {
  title: string;
  frames: Frame[];
  /** A still at each mark (their names), instead of a film. */
  shots?: string[];
  pageErrors: string[];
  consoleErrors: string[];
  odd: { tick: number; why: string }[];
}

export function summary(r: FilmReport): string {
  const list = (what: string, lines: readonly string[]) => (lines.length ? [`  ${what}: ${lines.length}`, ...fold(lines, (l) => l).map((l) => `    ${l.frame}${l.count > 1 ? ` (${l.count} times)` : ''}`)] : [`  ${what}: none`]);
  return [
    r.title,
    r.shots
      ? `  stills: ${r.frames.map((f, i) => `${r.shots![i]} (tick ${f.tick})`).join(', ')}`
      : `  ticks filmed: ${r.frames.length} (${r.frames[0]!.tick} to ${r.frames.at(-1)!.tick}), ${fold(r.frames, (f) => f.hash).length} after folding identical ones`,
    ...list('page errors', r.pageErrors),
    ...list('console errors', r.consoleErrors),
    ...(r.shots ? [] : list('suspicious single frames', r.odd.map((o) => `tick ${o.tick}: ${o.why}`))),
  ].join('\n');
}
