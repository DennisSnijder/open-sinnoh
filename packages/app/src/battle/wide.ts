/**
 * What a view wider or taller than the DS's screen shows beyond it. The art of a battle's backgrounds ends where the DS's
 * screen (or its textbox) does. `WideArt` is a background made to go on: sideways it repeats, or was widened once;
 * up and down its rows go on the other way up (`carry`), so it meets itself without an edge. What the DS shows is never
 * touched: the art's own pixels stay where they are.
 */
import type { AnimParticle } from '@opensinnoh/contracts';
import { capFlash } from '@opensinnoh/render/flash';

/**
 * The rows a background has, `top` to `bottom` (of its layer; it may reach a little above 0), and how many of its first
 * and last ones go on above and below it, to and fro (0: nothing is there).
 */
export interface ArtRows {
  top: number;
  bottom: number;
  up: number;
  down: number;
}

/** `h` rows of a layer from its row `y`: the art's from row `from`, or those the other way up. */
export interface RowRun {
  y: number;
  h: number;
  from: number;
  flip: boolean;
}

/** The layer's rows `from` to `to`, by the art's rows. */
export function carry(from: number, to: number, r: ArtRows): RowRun[] {
  const runs: RowRun[] = [];
  let y = from;
  while (y < to) {
    if (y >= r.top && y < r.bottom) {
      const end = Math.min(to, r.bottom);
      runs.push({ y, h: end - y, from: y, flip: false });
      y = end;
      continue;
    }
    const above = y < r.top;
    const size = above ? r.up : r.down;
    if (!size) {
      if (!above) break;
      y = r.top;
      continue;
    }
    // The stretch of `size` rows it is in, and which of the art's they are.
    const n = above ? -Math.floor((y - r.top) / size) - 1 : Math.floor((y - r.bottom) / size);
    const start = above ? r.top - (n + 1) * size : r.bottom + n * size;
    const art = above ? r.top : r.bottom - size;
    const flip = n % 2 === 0;
    const end = Math.min(to, start + size);
    runs.push({ y, h: end - y, from: flip ? art + start + size - end : art + y - start, flip });
    y = end;
  }
  return runs;
}

/** The layer's rows `from` to `to` of art that wraps at `height`. */
export function wrap(from: number, to: number, height: number): RowRun[] {
  const runs: RowRun[] = [];
  for (let y = from; y < to; ) {
    const at = ((y % height) + height) % height;
    const h = Math.min(to - y, height - at);
    runs.push({ y, h, from: at, flip: false });
    y += h;
  }
  return runs;
}

/** A background ready for any view: its picture, whose left column and first row are the layer's `x` and `y`. */
export interface WideArt {
  img: CanvasImageSource;
  x: number;
  y: number;
  width: number;
  /** It repeats sideways (else it is as wide as the view). */
  repeats: boolean;
  /** Its rows; a number: they wrap at that height. */
  rows: ArtRows | number;
}

/** The DS px of a view: how far it reaches left, right, up and down of the DS's screen, from its top-left corner. */
export interface Reach {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The places the moves' rays come from: the foe, the player's Pokémon, the middle of what is over the textbox. */
const FOE = [192, 64] as const;
const OWN = [64, 136] as const;
const MIDDLE = [128, 76] as const;
/**
 * The moves' backgrounds by number (importer: batt_bg's NCGRs), where they are not strips 512 px wide of 152 rows (and 8
 * more above): `rows` painted; `rays`, one picture as wide as the DS's screen (and a margin), whose rays leave from there
 * as the player's side and as the foe's side attacks (`left`: its first column, -8 if not given); `span`, a pattern of
 * those columns; `sides`, the colours of its outer columns go on beside it.
 */
const BACKGROUNDS: Record<number, { rows?: number; rays?: readonly [readonly [number, number], readonly [number, number]]; left?: number; span?: readonly [number, number]; sides?: true }> = {
  0: { rows: 200, rays: [FOE, OWN] },
  1: { rows: 200, rays: [FOE, OWN] },
  2: { rays: [FOE, OWN] },
  3: { rays: [FOE, OWN] },
  4: { rays: [FOE, OWN] },
  9: { rows: 144 },
  10: { rows: 144 },
  11: { rows: 144 },
  12: { rows: 144 },
  13: { rows: 200 },
  14: { rows: 200, rays: [MIDDLE, MIDDLE] },
  15: { rows: 208, rays: [OWN, FOE] },
  16: { rays: [FOE, OWN] },
  18: { rows: 144, span: [-32, 288] },
  19: { rows: 160, rays: [FOE, FOE], left: 0 },
  20: { rays: [MIDDLE, MIDDLE] },
  21: { rays: [MIDDLE, MIDDLE] },
  22: { rows: 200 },
  23: { rows: 200 },
  24: { rows: 200, rays: [FOE, OWN] },
  26: { rows: 200 },
  27: { rows: 144 },
  30: { rows: 144 },
  31: { rows: 160, rays: [FOE, OWN] },
  32: { rays: [FOE, OWN] },
  33: { sides: true },
  36: { rays: [OWN, FOE] },
  37: { rows: 144 },
  38: { rows: 144 },
  41: { rows: 144 },
  44: { sides: true },
  45: { sides: true },
  48: { rows: 144 },
};
/** The backgrounds whose 256 rows are all painted: they wrap, as on the DS. */
const FULL = new Set([17, 25, 28, 33, 34, 35, 42, 43, 45, 46, 47]);
/** A shaken background shows this much past its edge. */
const SHAKE = 16;

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingEnabled = false;
  return [c, g];
}

/** The part of a map (which wraps both ways) from its column `x0` to `x1` and its row `y0` to `y1`, at most the map's size, on a canvas `width` wide. */
function part(map: HTMLCanvasElement, x0: number, x1: number, y0: number, y1: number, width = x1 - x0): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const [c, g] = canvas(width, y1 - y0);
  for (const r of wrap(y0, y1, map.height)) for (const q of wrap(x0, x1, map.width)) g.drawImage(map, q.from, r.from, q.h, r.h, q.y - x0, r.y - y0, q.h, r.h);
  return [c, g];
}

/** The moves' background `n`, its cell (0: the player's side attacks, 1: the foe's) cut out as `map`, for a view that reaches `reach`. */
export function wideArt(n: number, cell: number, map: HTMLCanvasElement, reach: Reach): WideArt {
  const b = BACKGROUNDS[n] ?? {};
  const y = FULL.has(n) || b.rows === 144 ? 0 : -8;
  const h = FULL.has(n) ? map.height : (b.rows ?? 152) - y;
  if (b.rays) return rays(map, b.rays[cell === 1 ? 1 : 0], [b.left ?? -8, 264], [y, y + h], reach);
  const rows = FULL.has(n) ? h : { top: y, bottom: y + h, up: 64, down: 64 };
  if (b.sides) {
    const left = Math.max(0, reach.left) + SHAKE;
    const width = Math.max(256, reach.right) + SHAKE + left;
    const [img, g] = canvas(width, h);
    const art = part(map, 0, 256, y, y + h)[0];
    g.drawImage(art, 0, 0, 1, h, 0, 0, left, h);
    g.drawImage(art, 255, 0, 1, h, left + 256, 0, width - left - 256, h);
    g.drawImage(art, left, 0);
    return { img, x: -left, y, width, repeats: false, rows };
  }
  if (map.width > 256 && !b.span) return { img: part(map, 0, map.width, y, y + h)[0], x: 0, y, width: map.width, repeats: true, rows };
  // A picture that does not scroll sideways: beside it the same mirrored.
  const [from, to] = b.span ?? [0, map.width];
  const width = 2 * (to - from);
  const [img, g] = part(map, from, to, y, y + h, width);
  g.translate(width, 0);
  g.scale(-1, 1);
  g.drawImage(part(map, from, to, y, y + h)[0], 0, 0);
  return { img, x: from, y, width, repeats: true, rows };
}

/** One picture whose rays leave from (cx, cy): past its edges every ray goes on in the colour it has there. */
function rays(map: HTMLCanvasElement, [cx, cy]: readonly [number, number], [x0, x1]: [number, number], [y0, y1]: [number, number], reach: Reach): WideArt {
  const [art, g] = part(map, x0, x1, y0, y1);
  const from = new Uint32Array(g.getImageData(0, 0, art.width, art.height).data.buffer);
  const left = Math.min(x0, -reach.left - SHAKE);
  const top = Math.min(y0, -reach.top - SHAKE);
  const w = Math.max(x1, reach.right + SHAKE) - left;
  const h = Math.max(y1, reach.bottom + SHAKE) - top;
  const [c, out] = canvas(w, h);
  const image = out.createImageData(w, h);
  const to = new Uint32Array(image.data.buffer);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = x + left - cx;
      const dy = y + top - cy;
      const t = Math.min(1, dx > 0 ? (x1 - 1 - cx) / dx : dx < 0 ? (x0 - cx) / dx : 1, dy > 0 ? (y1 - 1 - cy) / dy : dy < 0 ? (y0 - cy) / dy : 1);
      to[y * w + x] = from[(Math.round(cy + dy * t) - y0) * art.width + Math.round(cx + dx * t) - x0]!;
    }
  out.putImageData(image, 0, 0);
  return { img: c, x: left, y: top, width: w, repeats: false, rows: { top, bottom: top + h, up: 0, down: 0 } };
}

/** The waves loaded into BG2 (Surf, Muddy Water): the crest of the player's is at the picture's top, the foe's at its bottom; the water goes on from the other end. */
export const waveRows = (cell: number): ArtRows => (cell === 1 ? { top: 0, bottom: 256, up: 128, down: 0 } : { top: 0, bottom: 256, up: 0, down: 128 });

/**
 * Defog's flash and its streaks of wind (particle textures 449): plain white, larger than the DS's screen but with clear
 * margins in the picture, so a wider view sees where they end. `flash`: not a streak.
 */
const isWhite = (p: AnimParticle) => p.textures.endsWith('/particles/449');
const isFlash = (p: AnimParticle) => isWhite(p) && Math.hypot(p.m[2], p.m[3]) >= 192;

/** The particle made `x` and `y` times as large about its own middle (by which an upright view places it: `Scene.shift`). */
function stretched(p: AnimParticle, x: number, y: number): AnimParticle {
  const [a, b, c, d, e, f] = p.m;
  return { ...p, m: [a * x, b * y, c * x, d * y, e + ((1 - x) * (a + c)) / 2, f + ((1 - y) * (b + d)) / 2] };
}

/** Defog's flash as white as the reduced-flashing setting lets a flash be: its layers over each other show no more than the cap. */
export function limitFlash(particles: AnimParticle[]): AnimParticle[] {
  const clear = particles.filter(isFlash).reduce((n, p) => n * (1 - p.alpha / 31), 1);
  const cap = capFlash(1 - clear);
  if (cap === 1 - clear) return particles;
  const less = Math.log(1 - cap) / Math.log(clear);
  return particles.map((p) => (isFlash(p) ? { ...p, alpha: 31 * (1 - (1 - p.alpha / 31) ** less) } : p));
}

/**
 * A veil over the whole DS screen (sand, haze, fog, a strong wind: one picture of clouds stretched over it) goes on past
 * its edges: the same quad with its picture repeated above and below, and mirrored beside it (Mist Ball's one side does
 * not meet the other). Defog's plain white is stretched instead: sideways, and its one square (cell 0) up and down too; the
 * rest opens like a curtain there.
 */
export function veil(p: AnimParticle): AnimParticle {
  if (isWhite(p)) return stretched(p, 4, p.cell === 0 ? 4 : 1);
  const [a, b, c, d, e, f] = p.m;
  const u = Math.hypot(a, b);
  const v = Math.hypot(c, d);
  if (p.tile[0] !== 1 || p.tile[1] !== 1 || Math.max(u, v) < 512 || Math.min(u, v) < 192) return p;
  return { ...p, tile: [-3, 3], mirror: [true, false], m: [3 * a, 3 * b, 3 * c, 3 * d, e - a - c, f - b - d] };
}
