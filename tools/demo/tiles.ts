/**
 * A tiny tile helper for the demo's maps: a 32×32 grid of characters painted with rectangles, turned into the
 * chunk's collision and behaviour bytes and its model (the land, trees, tall grass, water, fences, houses …),
 * built from the same characters so what you see is what you walk on.
 *
 * Legend:
 *   .  ground (grass outdoors, moss in the grove, planks indoors)   ,  flowers   =  dirt path   +  cobbles
 *   "  tall grass (wild encounters)   m  mushrooms (walkable)   r  a rug (indoors)   M  the exit mat (indoors)
 *   T  a round tree   P  a pine   k  a bush   o  a rock   #  a fence   ~  water   s  a signboard   b  a bench
 *   v  a ledge, jumped down southward   H  a building's footprint   D  its door (pushed into)   L  the old lantern
 *   W  a warp pushed into (a gap in the trees)   x  blocked, nothing drawn   E  an interior's exit (blocked)
 *   B  a bed   t  a table   S  a bookshelf   C  a counter   c  a computer   p  a potted plant   (space)  the void
 */
import { box, floor, gableRoof, join, mesh, prism, quad, tri, type Mesh } from './geometry.ts';
import { noise } from './textures.ts';

export const SIZE = 32;
export const T = 16;
const HALF = 256;
/** A tile's west/north edge in chunk-local units. */
export const edge = (t: number) => t * T - HALF;
export const centre = (t: number) => edge(t) + T / 2;

/** Behaviour bytes (decomp TileBehavior values), named in the pack's tileBehaviors. */
export const BEHAVIOUR = {
  NONE: 0x00,
  TALL_GRASS: 0x02,
  JUMP_SOUTH: 0x3b,
  DOOR: 0x69,
  PC: 0x83,
  BOOKSHELF_1: 0xe1,
} as const;
const BLOCKED = 0x8000;

export class Canvas {
  readonly cells: string[][];
  constructor(fill: string) {
    this.cells = Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => fill));
  }
  /** Paints x0..x1 × z0..z1 (inclusive). */
  rect(x0: number, z0: number, x1: number, z1: number, ch: string): this {
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.put(x, z, ch);
    return this;
  }
  put(x: number, z: number, ch: string): this {
    if (x < 0 || z < 0 || x >= SIZE || z >= SIZE) throw new Error(`tiles: ${x},${z} is off the chunk`);
    this.cells[z]![x] = ch;
    return this;
  }
  at(x: number, z: number): string {
    return x < 0 || z < 0 || x >= SIZE || z >= SIZE ? '' : this.cells[z]![x]!;
  }
  /** Each listed tile. */
  points(ch: string, ...xz: [number, number][]): this {
    for (const [x, z] of xz) this.put(x, z, ch);
    return this;
  }
  toString(): string {
    return this.cells.map((r) => r.join('')).join('\n');
  }
}

/** A building on the canvas: footprint x..x+w-1, z..z+d-1, the door in the row below (pushed into from the south). */
export interface Building {
  x: number;
  z: number;
  w: number;
  d: number;
  door: number;
  roof: 'roof_red' | 'roof_blue' | 'roof_green';
  chimney?: boolean;
}

export function placeBuilding(c: Canvas, b: Building): void {
  c.rect(b.x, b.z, b.x + b.w - 1, b.z + b.d - 1, 'H');
  c.put(b.door, b.z + b.d, 'D');
}

const BEHAVIOUR_OF: Record<string, number> = {
  '"': BEHAVIOUR.TALL_GRASS,
  v: BLOCKED | BEHAVIOUR.JUMP_SOUTH,
  D: BLOCKED | BEHAVIOUR.DOOR,
  M: BEHAVIOUR.DOOR,
  S: BLOCKED | BEHAVIOUR.BOOKSHELF_1,
  c: BLOCKED | BEHAVIOUR.PC,
};
const WALKABLE = new Set(['.', ',', '=', '+', 'm', 'r', '"']);

/** The chunk's tile words: collision bit and behaviour byte. */
export function tileWords(c: Canvas): number[] {
  const out: number[] = [];
  for (let z = 0; z < SIZE; z++)
    for (let x = 0; x < SIZE; x++) {
      const ch = c.at(x, z);
      out.push(BEHAVIOUR_OF[ch] ?? (WALKABLE.has(ch) ? 0 : BLOCKED));
    }
  return out;
}

/** Meshes by material name. */
export type Parts = Record<string, Mesh>;
const part = (p: Parts, name: string) => (p[name] ??= mesh());

const GROUND: Record<string, string> = { ',': 'flowers', '=': 'path', '+': 'cobble', r: 'rug', M: 'mat' };

/** Horizontal runs of one ground material per row, as few quads as possible. */
function ground(c: Canvas, p: Parts, base: string, skip: (ch: string) => boolean, material: (ch: string) => string): void {
  for (let z = 0; z < SIZE; z++) {
    let x = 0;
    while (x < SIZE) {
      const ch = c.at(x, z);
      if (skip(ch)) {
        x++;
        continue;
      }
      const m = material(ch) || base;
      let x1 = x + 1;
      while (x1 < SIZE && !skip(c.at(x1, z)) && (material(c.at(x1, z)) || base) === m) x1++;
      floor(part(p, m), edge(x), edge(z), edge(x1), edge(z + 1), 0);
      x = x1;
    }
  }
}

function tree(p: Parts, x: number, z: number, seed: number): void {
  const cx = centre(x) + (noise(x, z, seed) - 0.5) * 4;
  const cz = centre(z) + (noise(z, x, seed) - 0.5) * 4;
  const h = 4 + noise(x, z, seed + 1) * 8;
  const turn = noise(x, z, seed + 2) * Math.PI;
  prism(part(p, 'bark'), cx, cz, 0, 12, 3, 2.5, 6, turn, false);
  prism(part(p, 'leaves'), cx, cz, 9, 20 + h * 0.4, 8, 12.5, 8, turn, false);
  prism(part(p, 'leaves'), cx, cz, 20 + h * 0.4, 30 + h, 12.5, 6, 8, turn);
}

function pine(p: Parts, x: number, z: number, seed: number): void {
  const cx = centre(x) + (noise(x, z, seed) - 0.5) * 3;
  const cz = centre(z) + (noise(z, x, seed) - 0.5) * 3;
  const h = noise(x, z, seed + 1) * 10;
  const turn = noise(x, z, seed + 2) * Math.PI;
  prism(part(p, 'bark'), cx, cz, 0, 8, 2.5, 2, 5, turn, false);
  prism(part(p, 'pine'), cx, cz, 6, 26 + h * 0.5, 12, 0, 7, turn);
  prism(part(p, 'pine'), cx, cz, 18 + h * 0.5, 38 + h * 0.8, 9.5, 0, 7, turn + 0.4);
  prism(part(p, 'pine'), cx, cz, 30 + h * 0.8, 50 + h, 6.5, 0, 7, turn + 0.8);
}

function tuft(p: Parts, x: number, z: number): void {
  for (let i = 0; i < 4; i++) {
    const cx = edge(x) + 4 + (i % 2) * 8 + (noise(x * 4 + i, z, 40) - 0.5) * 3;
    const cz = edge(z) + 4 + (i >> 1) * 8 + (noise(z * 4 + i, x, 41) - 0.5) * 3;
    prism(part(p, 'tallgrass'), cx, cz, 0, 9 + noise(x, z * 4 + i, 42) * 3, 4.5, 0, 5, i);
  }
}

/** Fence posts with rails toward fenced neighbours. */
function fence(c: Canvas, p: Parts, x: number, z: number): void {
  const w = part(p, 'wood');
  const [cx, cz] = [centre(x), centre(z)];
  box(w, [cx - 1.5, 0, cz - 1.5], [cx + 1.5, 13, cz + 1.5]);
  if (c.at(x + 1, z) === '#') for (const y of [4, 9]) box(w, [cx, y, cz - 0.8], [cx + T, y + 2.5, cz + 0.8], ['py', 'pz', 'nz']);
  if (c.at(x, z + 1) === '#') for (const y of [4, 9]) box(w, [cx - 0.8, y, cz], [cx + 0.8, y + 2.5, cz + T], ['py', 'px', 'nx']);
}

/** The water's surface a little below the land, and earth banks where it meets land. */
function water(c: Canvas, p: Parts, x: number, z: number): void {
  const y = -3;
  floor(part(p, 'water'), edge(x), edge(z), edge(x + 1), edge(z + 1), y, 1 / 32);
  const b = part(p, 'bank');
  const [x0, x1, z0, z1] = [edge(x), edge(x + 1), edge(z), edge(z + 1)];
  if (c.at(x, z - 1) !== '~') quad(b, [x0, y, z0], [x1, y, z0], [x1, 0, z0], [x0, 0, z0]);
  if (c.at(x, z + 1) !== '~') quad(b, [x1, y, z1], [x0, y, z1], [x0, 0, z1], [x1, 0, z1]);
  if (c.at(x - 1, z) !== '~') quad(b, [x0, y, z1], [x0, y, z0], [x0, 0, z0], [x0, 0, z1]);
  if (c.at(x + 1, z) !== '~') quad(b, [x1, y, z0], [x1, y, z1], [x1, 0, z1], [x1, 0, z0]);
}

const FOREST = new Set(['T', 'P', '']);
/** A tree deep in the woods (trees all round it): the forest roof stands in for it. */
function deepWoods(c: Canvas, x: number, z: number): boolean {
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (!FOREST.has(c.at(x + dx, z + dz))) return false;
  return true;
}

function decorate(c: Canvas, p: Parts, x: number, z: number, seed: number, roof: string): void {
  const ch = c.at(x, z);
  if ((ch === 'T' || ch === 'P') && deepWoods(c, x, z)) return floor(part(p, roof), edge(x), edge(z), edge(x + 1), edge(z + 1), 30, 1 / 32);
  const [x0, z0, x1, z1, cx, cz] = [edge(x), edge(z), edge(x + 1), edge(z + 1), centre(x), centre(z)];
  switch (ch) {
    case 'T':
      return tree(p, x, z, seed);
    case 'P':
      return pine(p, x, z, seed);
    case '"':
      return tuft(p, x, z);
    case '#':
      return fence(c, p, x, z);
    case '~':
      return water(c, p, x, z);
    case 'k':
      prism(part(p, 'leaves'), cx, cz, 0, 8, 7, 8, 7, x + z, false);
      prism(part(p, 'leaves'), cx, cz, 8, 14, 8, 3, 7, x + z);
      return;
    case 'o':
      prism(part(p, 'stone'), cx, cz, 0, 6, 7, 5.5, 6, x * 3 + z);
      prism(part(p, 'stone'), cx, cz, 6, 10, 5.5, 2, 6, x * 3 + z);
      return;
    case 's': {
      const w = part(p, 'wood');
      box(w, [cx - 1, 0, cz - 1], [cx + 1, 10, cz + 1]);
      box(w, [cx - 7, 8, cz - 1], [cx + 7, 17, cz + 1.5]);
      return;
    }
    case 'b': {
      const w = part(p, 'wood');
      box(w, [x0 + 1, 4, cz - 3], [x1 - 1, 6, cz + 3]);
      box(w, [x0 + 1, 6, cz - 4], [x1 - 1, 12, cz - 3]);
      for (const lx of [x0 + 2, x1 - 4]) box(w, [lx, 0, cz - 2], [lx + 2, 4, cz + 2]);
      return;
    }
    case 'm':
      for (let i = 0; i < 3; i++) {
        const mx = x0 + 3 + noise(x * 3 + i, z, 50) * 10;
        const mz = z0 + 3 + noise(z * 3 + i, x, 51) * 10;
        const s = 0.7 + noise(i, x + z, 52) * 0.6;
        prism(part(p, 'stem'), mx, mz, 0, 4 * s, 1.2 * s, 1.1 * s, 5, i, false);
        prism(part(p, 'cap'), mx, mz, 3.5 * s, 7 * s, 3.5 * s, 0, 6, i);
      }
      return;
    case 'v':
      box(part(p, 'grass'), [x0, 0, z0], [x1, 4, z0 + 9], ['py']);
      box(part(p, 'bank'), [x0, 0, z0], [x1, 4, z0 + 9], ['pz']);
      return;
    case 'W':
      // a dark way into the trees
      quad(part(p, 'black'), [x0 - 4, 0, z1 - 6], [x1 + 4, 0, z1 - 6], [x1 + 4, 28, z1 - 6], [x0 - 4, 28, z1 - 6]);
      return;
    case 'B':
      box(part(p, 'wood'), [x0 + 1, 0, z0 + 1], [x1 - 1, 8, z1 + T - 1]);
      box(part(p, 'quilt'), [x0 + 1.5, 8, z0 + 6], [x1 - 1.5, 10, z1 + T - 2]);
      box(part(p, 'stem'), [x0 + 2, 8, z0 + 1.5], [x1 - 2, 11, z0 + 6]);
      return;
    case 't':
      box(part(p, 'wood'), [x0 + 1, 10, z0 + 1], [x1 - 1, 13, z1 - 1]);
      for (const [lx, lz] of [[x0 + 2, z0 + 2], [x1 - 4, z0 + 2], [x0 + 2, z1 - 4], [x1 - 4, z1 - 4]]) box(part(p, 'wood'), [lx!, 0, lz!], [lx! + 2, 10, lz! + 2]);
      return;
    case 'S':
      box(part(p, 'books'), [x0, 0, z0 + 4], [x1, 30, z1], ['pz']);
      box(part(p, 'wood'), [x0, 0, z0 + 4], [x1, 30, z1], ['py', 'px', 'nx']);
      return;
    case 'C':
      box(part(p, 'counter'), [x0, 0, z0 + 2], [x1, 14, z1 - 2]);
      return;
    case 'c':
      box(part(p, 'iron'), [x0 + 2, 0, z0 + 6], [x1 - 2, 12, z1]);
      box(part(p, 'iron'), [x0 + 3, 12, z0 + 8], [x1 - 3, 22, z0 + 12]);
      box(part(p, 'water'), [x0 + 4, 13, z0 + 12], [x1 - 4, 21, z0 + 12.4], ['pz']);
      return;
    case 'p':
      prism(part(p, 'leafpot'), cx, cz, 0, 8, 4, 5, 6, 0, false);
      prism(part(p, 'leaves'), cx, cz, 8, 22, 7, 0, 7, 0.3);
      return;
  }
}

/** A house: plastered walls, a timber band, a stone base, windows, a doorway and a tiled gable roof. */
function house(p: Parts, b: Building): void {
  const [x0, z0, x1, z1] = [edge(b.x), edge(b.z), edge(b.x + b.w), edge(b.z + b.d)];
  const H = 34;
  box(part(p, 'plaster'), [x0, 0, z0], [x1, H, z1], ['px', 'nx', 'pz', 'nz']);
  box(part(p, 'timber'), [x0 - 0.4, H - 4, z0 - 0.4], [x1 + 0.4, H, z1 + 0.4], ['px', 'nx', 'pz', 'nz']);
  box(part(p, 'stone'), [x0 - 0.4, 0, z0 - 0.4], [x1 + 0.4, 4, z1 + 0.4], ['px', 'nx', 'pz', 'nz']);
  const dx0 = edge(b.door);
  // the doorway behind the door leaf, and a little porch roof over it
  quad(part(p, 'black'), [dx0, 0, z1 + 0.6], [dx0 + T, 0, z1 + 0.6], [dx0 + T, 28, z1 + 0.6], [dx0, 28, z1 + 0.6]);
  box(part(p, 'timber'), [dx0 - 2, 28, z1], [dx0 + T + 2, 30, z1 + 6]);
  // windows on the front and the sides
  for (let t = b.x; t < b.x + b.w; t++) {
    if (Math.abs(t - b.door) < 1 || (t - b.x) % 2 === (b.door - b.x) % 2) continue;
    quad(part(p, 'window'), [edge(t) + 3, 12, z1 + 0.5], [edge(t + 1) - 3, 12, z1 + 0.5], [edge(t + 1) - 3, 24, z1 + 0.5], [edge(t) + 3, 24, z1 + 0.5]);
  }
  const zm = (z0 + z1) / 2;
  quad(part(p, 'window'), [x1 + 0.5, 12, zm + 5], [x1 + 0.5, 12, zm - 5], [x1 + 0.5, 24, zm - 5], [x1 + 0.5, 24, zm + 5]);
  quad(part(p, 'window'), [x0 - 0.5, 12, zm - 5], [x0 - 0.5, 12, zm + 5], [x0 - 0.5, 24, zm + 5], [x0 - 0.5, 24, zm - 5]);
  const rise = Math.min(30, ((z1 - z0) / 2) * 0.8);
  gableRoof(part(p, b.roof), part(p, 'plaster'), x0, z0, x1, z1, H, H + rise, 5);
  if (b.chimney) box(part(p, 'brick'), [x0 + 10, H + rise * 0.4, z0 + 8], [x0 + 18, H + rise + 10, z0 + 16]);
}

/** The forest roof beyond the map's edges (`sides`: n, s, e, w), so the camera never sees the void. */
function skirt(p: Parts, sides: string, material: string): void {
  const far = 18 * T;
  const y = 30;
  const m = part(p, material);
  const wall = part(p, material);
  if (sides.includes('n')) floor(m, -HALF - far, -HALF - far, HALF + far, -HALF, y, 1 / 32);
  if (sides.includes('s')) floor(m, -HALF - far, HALF, HALF + far, HALF + far, y, 1 / 32);
  if (sides.includes('w')) floor(m, -HALF - far, -HALF, -HALF, HALF, y, 1 / 32);
  if (sides.includes('e')) floor(m, HALF, -HALF, HALF + far, HALF, y, 1 / 32);
  // a curtain under the roof's inner edge
  if (sides.includes('n')) quad(wall, [-HALF - far, 0, -HALF], [HALF + far, 0, -HALF], [HALF + far, y, -HALF], [-HALF - far, y, -HALF]);
  if (sides.includes('w')) quad(wall, [-HALF, 0, -HALF], [-HALF, 0, HALF], [-HALF, y, HALF], [-HALF, y, -HALF]);
  if (sides.includes('e')) quad(wall, [HALF, 0, HALF], [HALF, 0, -HALF], [HALF, y, -HALF], [HALF, y, HALF]);
}

export interface ChunkSpec {
  canvas: Canvas;
  /** The ground under walkable tiles that draw no ground of their own. */
  base: 'grass' | 'moss' | 'planks';
  buildings?: Building[];
  /** Forest roof sides beyond the chunk (outdoors). */
  skirt?: string;
  skirtMaterial?: string;
  seed: number;
  /** Interiors: walls around the open floor. */
  interior?: boolean;
  /** Extra shapes (the lantern, the shrine). */
  extra?: (p: Parts) => void;
}

export function chunkParts(s: ChunkSpec): Parts {
  const p: Parts = {};
  const c = s.canvas;
  if (s.interior) {
    ground(c, p, 'planks', (ch) => ch === ' ' || ch === 'E', (ch) => GROUND[ch] ?? '');
    interiorWalls(c, p);
  } else {
    // Ground everywhere but water, tinted by the path, cobble and flower tiles.
    ground(c, p, s.base, (ch) => ch === '~', (ch) => (s.base === 'moss' && ch === '=' ? 'path' : GROUND[ch] ?? ''));
  }
  for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) decorate(c, p, x, z, s.seed, s.skirtMaterial ?? 'canopy');
  for (const b of s.buildings ?? []) house(p, b);
  if (s.skirt) skirt(p, s.skirt, s.skirtMaterial ?? 'canopy');
  s.extra?.(p);
  return p;
}

/** Interior walls: the back wall over the top open row and the side walls, the height of the room. */
function interiorWalls(c: Canvas, p: Parts): void {
  const H = 44;
  const w = part(p, 'wallpaper');
  for (let z = 0; z < SIZE; z++)
    for (let x = 0; x < SIZE; x++) {
      if (c.at(x, z) === ' ' || c.at(x, z) === 'E') continue;
      const [x0, z0, x1, z1] = [edge(x), edge(z), edge(x + 1), edge(z + 1)];
      if (c.at(x, z - 1) === ' ' || c.at(x, z - 1) === '') quad(w, [x0, 0, z0], [x1, 0, z0], [x1, H, z0], [x0, H, z0], [[x0 / 16, H / 16], [x1 / 16, H / 16], [x1 / 16, 0], [x0 / 16, 0]]);
      if (c.at(x - 1, z) === ' ' || c.at(x - 1, z) === '') quad(w, [x0, 0, z1], [x0, 0, z0], [x0, H, z0], [x0, H, z1], [[z1 / 16, H / 16], [z0 / 16, H / 16], [z0 / 16, 0], [z1 / 16, 0]]);
      if (c.at(x + 1, z) === ' ' || c.at(x + 1, z) === '') quad(w, [x1, 0, z0], [x1, 0, z1], [x1, H, z1], [x1, H, z0], [[z0 / 16, H / 16], [z1 / 16, H / 16], [z1 / 16, 0], [z0 / 16, 0]]);
    }
}

export { join, tri };
