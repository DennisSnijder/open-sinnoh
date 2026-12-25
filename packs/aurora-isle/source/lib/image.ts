// Pictures drawn by code: a small RGBA canvas, noise that repeats at its edges, and an atlas that packs many small
// pictures into one texture (so all the island's buildings and things draw with one material).

export type Rgb = readonly [number, number, number];
export type Rgba = readonly [number, number, number, number];

/** The same "random" number every time for a place and a seed. */
export function hash(x: number, y: number, seed = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

/** Smooth noise (0..1) with `cells` bumps over a `size` px square, repeating at its edges. */
export function noise(x: number, y: number, size: number, cells: number, seed = 0): number {
  const u = (x / size) * cells;
  const v = (y / size) * cells;
  const iu = Math.floor(u);
  const iv = Math.floor(v);
  const s = (t: number) => t * t * (3 - 2 * t);
  const fu = s(u - iu);
  const fv = s(v - iv);
  const at = (a: number, b: number) => hash((((iu + a) % cells) + cells) % cells, (((iv + b) % cells) + cells) % cells, seed + cells * 101);
  return (at(0, 0) * (1 - fu) + at(1, 0) * fu) * (1 - fv) + (at(0, 1) * (1 - fu) + at(1, 1) * fu) * fv;
}

export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
/** 0 below `a`, 1 above `b`, smooth between. */
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export class Image {
  readonly data: Uint8Array;
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.data = new Uint8Array(width * height * 4);
  }

  static draw(width: number, height: number, pixel: (x: number, y: number) => Rgb | Rgba | null): Image {
    const image = new Image(width, height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const c = pixel(x, y);
        if (c) image.set(x, y, c);
      }
    }
    return image;
  }

  set(x: number, y: number, c: Rgb | Rgba): void {
    const alpha = c.length === 4 ? c[3] : 255;
    this.data.set([Math.round(clamp(c[0], 0, 255)), Math.round(clamp(c[1], 0, 255)), Math.round(clamp(c[2], 0, 255)), Math.round(clamp(alpha, 0, 255))], (y * this.width + x) * 4);
  }

  get(x: number, y: number): Rgba {
    const i = (y * this.width + x) * 4;
    return [this.data[i]!, this.data[i + 1]!, this.data[i + 2]!, this.data[i + 3]!];
  }
}

/** Where a picture of the atlas lies, in texture coordinates. */
export interface Region {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  width: number;
  height: number;
}

/** Packs pictures on shelves, tallest first, each with its edge repeated once around it. */
export function packAtlas<K extends string>(pictures: Record<K, Image>, width: number, height: number): { image: Image; regions: Record<K, Region> } {
  const atlas = new Image(width, height);
  const regions = {} as Record<K, Region>;
  let x = 0;
  let y = 0;
  let shelf = 0;
  const names = (Object.keys(pictures) as K[]).sort((a, b) => pictures[b].height - pictures[a].height || (a < b ? -1 : 1));
  for (const name of names) {
    const p = pictures[name];
    if (x + p.width + 2 > width) {
      x = 0;
      y += shelf;
      shelf = 0;
    }
    if (y + p.height + 2 > height) throw new Error(`atlas: ${name} does not fit in ${width}x${height}`);
    for (let j = -1; j <= p.height; j++) for (let i = -1; i <= p.width; i++) atlas.set(x + 1 + i, y + 1 + j, p.get(clamp(i, 0, p.width - 1), clamp(j, 0, p.height - 1)));
    regions[name] = { u0: (x + 1) / width, v0: (y + 1) / height, u1: (x + 1 + p.width) / width, v1: (y + 1 + p.height) / height, width: p.width, height: p.height };
    x += p.width + 2;
    shelf = Math.max(shelf, p.height + 2);
  }
  return { image: atlas, regions };
}
