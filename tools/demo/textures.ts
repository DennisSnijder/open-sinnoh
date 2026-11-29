/**
 * The demo pack's textures, drawn here from code (original): one texel per world unit, like the sprites, so the
 * land and the people share a pixel size. Each texture tiles seamlessly.
 */
import { encodePng } from '../fixtures/png.ts';

export type Rgb = [number, number, number];

/** A small deterministic noise in 0..1 by integer coordinates and a seed. */
export function noise(x: number, y: number, seed = 0): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export class Tex {
  readonly rgba: Uint8Array;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.rgba = new Uint8Array(w * h * 4);
  }
  set(x: number, y: number, c: Rgb, a = 255): void {
    x = ((Math.round(x) % this.w) + this.w) % this.w;
    y = ((Math.round(y) % this.h) + this.h) % this.h;
    this.rgba.set([...c, a], (y * this.w + x) * 4);
  }
  fill(f: (x: number, y: number) => Rgb): this {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) this.set(x, y, f(x, y));
    return this;
  }
  rect(x0: number, y0: number, w: number, h: number, c: Rgb): this {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) this.set(x, y, c);
    return this;
  }
  png(): Buffer {
    return encodePng(this.w, this.h, this.rgba);
  }
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * t)) as Rgb;
const pick = (n: number, ...cs: Rgb[]): Rgb => cs[Math.min(cs.length - 1, Math.floor(n * cs.length))]!;

/** Short meadow grass: soft greens with darker blades. */
function grass(seed: number, base: Rgb, dark: Rgb, light: Rgb): Tex {
  const t = new Tex(32, 32).fill((x, y) => mix(base, light, noise(x >> 1, y >> 1, seed) * 0.35));
  for (let i = 0; i < 46; i++) {
    const x = Math.floor(noise(i, 1, seed) * 32);
    const y = Math.floor(noise(i, 2, seed) * 32);
    t.set(x, y, dark);
    t.set(x, y - 1, dark);
    if (noise(i, 3, seed) < 0.5) t.set(x + 1, y - 2, light);
  }
  return t;
}

export function textures(): Record<string, Tex> {
  const G: Rgb = [112, 184, 88];
  const GD: Rgb = [80, 150, 72];
  const GL: Rgb = [146, 206, 104];
  const out: Record<string, Tex> = {};
  out.grass = grass(1, G, GD, GL);
  // flowers on the grass: small white, yellow and pink blooms with a dark eye
  out.flowers = grass(2, G, GD, GL);
  for (let i = 0; i < 9; i++) {
    const x = 2 + Math.floor(noise(i, 4, 2) * 28);
    const y = 2 + Math.floor(noise(i, 5, 2) * 28);
    const c = pick(noise(i, 6, 2), [250, 250, 240], [252, 220, 80], [244, 150, 180]);
    for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) out.flowers.set(x + dx!, y + dy!, c);
    out.flowers.set(x, y, [200, 120, 40]);
  }
  // tall grass tufts: deep green with light tips
  out.tallgrass = new Tex(16, 16).fill((x, y) => (y < 3 ? mix([150, 214, 96], [120, 196, 80], noise(x, y, 7)) : mix([56, 138, 64], [72, 160, 72], noise(x >> 1, y, 8))));
  for (let x = 0; x < 16; x += 3) for (let y = 4; y < 16; y += 5) out.tallgrass.set(x + (y % 2), y, [40, 110, 56]);
  // the dirt path: warm earth, pebbles
  out.path = new Tex(32, 32).fill((x, y) => mix([206, 174, 118], [222, 194, 140], noise(x >> 1, y >> 1, 9) * 0.6));
  for (let i = 0; i < 18; i++) {
    const x = Math.floor(noise(i, 1, 10) * 32);
    const y = Math.floor(noise(i, 2, 10) * 32);
    out.path.set(x, y, [176, 146, 98]);
    out.path.set(x + 1, y, [236, 216, 170]);
  }
  // cobbles for the square
  out.cobble = new Tex(16, 16).fill((x, y) => {
    const row = y >> 2;
    const off = row % 2 ? 2 : 0;
    const edge = y % 4 === 3 || (x + off) % 5 === 4;
    return edge ? [150, 140, 130] : mix([200, 192, 178], [214, 206, 192], noise((x + off) / 5, row, 11));
  });
  // still water with light glints (scrolled by a texture animation)
  out.water = new Tex(32, 32).fill((x, y) => mix([72, 140, 210], [92, 164, 228], (Math.sin((x + y * 0.5) * 0.4) + 1) * 0.25 + noise(x >> 2, y >> 2, 12) * 0.2));
  for (let i = 0; i < 10; i++) {
    const x = Math.floor(noise(i, 1, 13) * 32);
    const y = Math.floor(noise(i, 2, 13) * 32);
    for (let k = 0; k < 3; k++) out.water.set(x + k, y, [196, 228, 250]);
  }
  // the bank under a pond's edge
  out.bank = new Tex(16, 16).fill((x, y) => (y < 2 ? [92, 160, 80] : mix([150, 118, 80], [128, 98, 66], noise(x, y >> 1, 14))));
  // tree bark and leaves
  out.bark = new Tex(16, 16).fill((x, y) => (x % 4 === 0 ? [92, 62, 40] : mix([128, 88, 56], [112, 76, 48], noise(x, y >> 2, 15))));
  out.leaves = new Tex(16, 16).fill((x, y) => {
    const n = noise(x >> 1, y >> 1, 16);
    return n < 0.25 ? [46, 112, 64] : n < 0.8 ? [62, 140, 72] : [98, 172, 88];
  });
  out.pine = new Tex(16, 16).fill((x, y) => {
    const n = noise(x >> 1, y, 17);
    return (y + (x >> 2)) % 4 === 0 ? [30, 84, 62] : n < 0.7 ? [44, 110, 76] : [66, 138, 92];
  });
  // the forest roof seen beyond the map's edge
  out.canopy = new Tex(32, 32).fill((x, y) => {
    const n = noise(x >> 2, y >> 2, 18) * 0.7 + noise(x, y, 19) * 0.3;
    return n < 0.35 ? [30, 78, 52] : n < 0.75 ? [42, 100, 62] : [64, 128, 76];
  });
  // houses: plaster with a timber band, roof tiles in three colours, a door, a window, a chimney's bricks
  out.plaster = new Tex(16, 16).fill((x, y) => mix([244, 234, 210], [232, 220, 194], noise(x >> 1, y >> 1, 20) * 0.7));
  out.timber = new Tex(16, 16).fill((x, y) => (y % 8 === 0 ? [86, 58, 40] : mix([132, 92, 60], [116, 80, 52], noise(x >> 2, y, 21))));
  for (const [name, a, b] of [
    ['roof_red', [196, 82, 70], [164, 60, 54]],
    ['roof_blue', [84, 120, 192], [64, 96, 164]],
    ['roof_green', [92, 150, 96], [70, 122, 76]],
  ] as [string, Rgb, Rgb][]) {
    out[name] = new Tex(16, 16).fill((x, y) => (y % 4 === 3 ? b : (x + (y >> 2) * 4) % 8 === 0 ? b : mix(a, b, noise(x, y >> 2, 22) * 0.4)));
  }
  out.door = new Tex(16, 16).fill((x, y) => (x === 0 || x === 15 || y === 0 ? [70, 46, 30] : x % 5 === 0 ? [110, 72, 44] : [146, 98, 60]));
  out.door.set(12, 9, [240, 200, 90]);
  out.window = new Tex(16, 16).fill((x, y) => (x < 1 || x > 14 || y < 1 || y > 14 || x === 7 || x === 8 || y === 7 ? [96, 66, 44] : mix([255, 232, 160], [250, 214, 130], y / 16)));
  out.brick = new Tex(16, 16).fill((x, y) => (y % 4 === 0 || (x + ((y >> 2) % 2) * 4) % 8 === 0 ? [176, 160, 150] : [170, 92, 72]));
  // fence and signboard wood
  out.wood = new Tex(16, 16).fill((x, y) => (y % 6 === 0 ? [150, 104, 64] : mix([196, 150, 98], [182, 136, 86], noise(x >> 2, y, 23))));
  // stone: the lantern's plinth, rocks, the shrine stone
  out.stone = new Tex(16, 16).fill((x, y) => mix([156, 160, 168], [124, 128, 140], noise(x >> 1, y >> 1, 24)));
  out.shrine = new Tex(16, 16).fill((x, y) => ((x === 7 || x === 8) && y > 3 && y < 13 && y % 3 !== 0 ? [150, 220, 240] : mix([104, 116, 140], [84, 94, 120], noise(x >> 1, y >> 1, 25))));
  // the old lantern: dark iron, cold glass
  out.iron = new Tex(16, 16).fill((x, y) => mix([58, 60, 72], [44, 46, 56], noise(x, y, 26)));
  out.glass_dark = new Tex(16, 16).fill((x, y) => (x === 0 || y === 0 ? [44, 46, 56] : mix([96, 104, 120], [78, 86, 104], y / 16)));
  // the grove: moss floor, mushrooms, glowing lilies
  out.moss = new Tex(32, 32).fill((x, y) => {
    const n = noise(x >> 1, y >> 1, 27);
    return n < 0.2 ? [40, 92, 72] : n < 0.85 ? mix([56, 116, 84], [64, 128, 88], noise(x, y, 28)) : [96, 156, 100];
  });
  for (let i = 0; i < 14; i++) out.moss.set(Math.floor(noise(i, 1, 29) * 32), Math.floor(noise(i, 2, 29) * 32), [140, 196, 150]);
  out.cap = new Tex(16, 16).fill((x, y) => ((x * 7 + y * 5) % 9 === 0 ? [250, 244, 230] : [214, 84, 74]));
  out.stem = new Tex(16, 16).fill(() => [236, 226, 200]);
  out.glow = new Tex(16, 16).fill((x, y) => mix([255, 246, 196], [255, 214, 120], Math.hypot(x - 7.5, y - 7.5) / 11));
  // interiors: planks, wallpaper, a rug, quilt, books, counter
  out.planks = new Tex(16, 16).fill((x, y) => (y % 4 === 0 ? [140, 96, 60] : mix([196, 148, 98], [182, 134, 86], noise(x >> 2, y >> 2, 29))));
  out.wallpaper = new Tex(16, 16).fill((x, y) => (y > 12 ? [168, 122, 84] : (x + y) % 8 === 0 || (x - y + 16) % 8 === 0 ? [222, 206, 172] : [240, 228, 200]));
  out.rug = new Tex(16, 16).fill((x, y) => (Math.abs(((x + 8) % 16) - 8) + Math.abs(((y + 8) % 16) - 8) === 6 ? [236, 200, 110] : (x + y) % 4 < 2 ? [176, 70, 64] : [188, 82, 70]));
  out.mat = new Tex(16, 16).fill((x, y) => (x < 1 || x > 14 || y < 2 || y > 13 ? [70, 110, 70] : y % 3 === 0 ? [96, 140, 90] : [120, 164, 104]));
  out.quilt = new Tex(16, 16).fill((x, y) => (y % 6 < 2 ? [150, 186, 230] : [236, 240, 246]));
  out.books = new Tex(16, 16).fill((x, y) => (y % 8 === 7 ? [120, 82, 52] : pick(noise(x >> 1, y >> 3, 30), [190, 70, 60], [70, 110, 180], [220, 190, 90], [80, 150, 90])));
  out.counter = new Tex(16, 16).fill((x, y) => (y < 3 ? [230, 214, 180] : mix([150, 104, 66], [136, 92, 58], noise(x >> 2, y, 31))));
  out.leafpot = new Tex(16, 16).fill((x, y) => (y > 10 ? [190, 110, 76] : noise(x >> 1, y >> 1, 32) < 0.6 ? [70, 150, 80] : [100, 180, 96]));
  out.black = new Tex(4, 4).fill(() => [16, 14, 20]);
  return out;
}
