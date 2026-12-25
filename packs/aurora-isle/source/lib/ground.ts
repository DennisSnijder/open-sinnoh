// Ground from two text maps, one letter per tile (isle.ground.txt and isle.cover.txt; the letters are listed below).
// The first gives each tile its height, the second what lies on it. From them come the engine's three pictures of a
// place: the tiles (may you walk here, and on what), the terrain (how high the ground is) and the model.
import { hash } from './image.ts';
import { cross, Mesh, sub, unit, type Vec2, type Vec3 } from './mesh.ts';

export const TILE = 16;
const CHUNK_TILES = 32;
const CHUNK = CHUNK_TILES * TILE;
/** One step of the height map in world units: a level is as high as a tile is wide. */
export const LEVEL = 16;
/** Where the ground goes under the sea (its surface is at 0). */
const SEA_BED = -10;

/**
 * The height map's letters: `~` the sea; `0`-`9` flat ground of that level; `#` a slope no one walks on, between the
 * heights around it (rock, or `_` the shore); `^` a ramp between the ground to its north and south, `>` one between
 * the ground to its west and east; `=` planks at level 1 over the sea.
 */
const FLAT = /[0-9=]/;

/** What a cover letter does to its tile: its behaviour (the game's own numbers) and whether it is in the way. */
export interface Cover {
  behaviour?: number;
  blocked?: boolean;
}

/** A layer painted over the flat ground where the cover has one of `letters`: its edges round off (see `overlay`). */
export interface Layer {
  material: string;
  letters: string;
  /** How far over the ground it lies; layers over each other need different heights. */
  lift: number;
}

export interface GroundStyle {
  flat: string;
  slope: string;
  shore?: string;
  /** Flat ground of this level or higher is out of reach: a cave's rock overhead, in its own picture. */
  roof?: { level: number; material: string };
  /** Steps on the ramps. */
  steps?: string;
  /** A strip of it hangs over each edge of a slope. */
  lip?: string;
  /** The line of surf where the ground meets the sea. */
  surf?: string;
  layers: Layer[];
  covers: Record<string, Cover>;
  /** The flat tiles' behaviour. */
  behaviour: number;
  /** How uneven slopes are (world units). */
  rough: number;
}

export class Ground {
  readonly width: number;
  readonly depth: number;
  private readonly heights: Float64Array;

  constructor(
    readonly ground: readonly string[],
    readonly cover: readonly string[],
    readonly style: GroundStyle,
  ) {
    this.width = ground[0]!.length;
    this.depth = ground.length;
    for (const [i, row] of [...ground, ...cover].entries()) if (row.length !== this.width) throw new Error(`ground: row ${i % this.depth} is ${row.length} letters, not ${this.width}`);
    if (cover.length !== this.depth) throw new Error('ground: the two maps differ in rows');
    this.heights = this.cornerHeights();
  }

  letter(x: number, z: number): string {
    return this.ground[z]?.[x] ?? '~';
  }

  coverAt(x: number, z: number): string {
    return this.cover[z]?.[x] ?? '.';
  }

  private level(x: number, z: number): number | null {
    const c = this.letter(x, z);
    return c === '=' ? LEVEL : FLAT.test(c) ? Number(c) * LEVEL : null;
  }

  corner(x: number, z: number): number {
    return x < 0 || z < 0 || x > this.width || z > this.depth ? SEA_BED : this.heights[z * (this.width + 1) + x]!;
  }

  /** Corners of flat ground, the sea and ramps are known; slopes spread evenly between them. */
  private cornerHeights(): Float64Array {
    const w = this.width + 1;
    const known: (number | null)[] = Array(w * (this.depth + 1)).fill(null);
    const fix = (x: number, z: number, y: number, what: string) => {
      const i = z * w + x;
      if (known[i] != null && Math.abs(known[i]! - y) > 0.01) throw new Error(`ground: ${what} at ${x},${z} meets ground of another height (${known[i]} and ${y}): put slope tiles between`);
      known[i] = y;
    };
    const square = (x: number, z: number, y: number, what: string) => {
      for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) fix(x + a, z + b, y, what);
    };
    for (let z = 0; z < this.depth; z++) for (let x = 0; x < this.width; x++) if (this.letter(x, z) !== '=' && this.level(x, z) !== null) square(x, z, this.level(x, z)!, 'flat ground');
    for (let z = 0; z < this.depth; z++) {
      for (let x = 0; x < this.width; x++) {
        const c = this.letter(x, z);
        if (c === '~') square(x, z, SEA_BED, 'the sea');
        if (c !== '^' && c !== '>') continue;
        const [dx, dz] = c === '^' ? [0, 1] : [1, 0];
        if (this.letter(x - dx, z - dz) === c) continue;
        let n = 1;
        while (this.letter(x + dx * n, z + dz * n) === c) n++;
        const from = this.level(x - dx, z - dz);
        const to = this.level(x + dx * n, z + dz * n);
        if (from === null || to === null) throw new Error(`ground: the ramp at ${x},${z} does not join two flat tiles`);
        for (let i = 0; i <= n; i++) {
          const y = from + ((to - from) * i) / n;
          fix(x + dx * i, z + dz * i, y, 'a ramp');
          fix(x + dx * i + dz, z + dz * i + dx, y, 'a ramp');
        }
      }
    }
    const y = Float64Array.from(known, (k) => k ?? 0);
    for (let round = 0; round < 300; round++) {
      for (let z = 0; z <= this.depth; z++) {
        for (let x = 0; x < w; x++) {
          const i = z * w + x;
          if (known[i] !== null) continue;
          y[i] = ((x > 0 ? y[i - 1]! : SEA_BED) + (x < w - 1 ? y[i + 1]! : SEA_BED) + (z > 0 ? y[i - w]! : SEA_BED) + (z < this.depth ? y[i + w]! : SEA_BED)) / 4;
        }
      }
    }
    return y.map((v, i) => (known[i] === null && v > 4 ? v + (hash(i % w, Math.floor(i / w), 7) - 0.4) * this.style.rough : v));
  }

  /** The ground's height at a tile position (fractions inside the tile). */
  heightAt(x: number, z: number): number {
    const [ix, iz] = [Math.min(this.width - 1, Math.floor(x)), Math.min(this.depth - 1, Math.floor(z))];
    const [fx, fz] = [x - ix, z - iz];
    return (this.corner(ix, iz) * (1 - fx) + this.corner(ix + 1, iz) * fx) * (1 - fz) + (this.corner(ix, iz + 1) * (1 - fx) + this.corner(ix + 1, iz + 1) * fx) * fz;
  }

  /** Whether the ground is walkable: flat or a ramp, and nothing in the way. */
  open(x: number, z: number): boolean {
    return (this.level(x, z) !== null || /[\^>]/.test(this.letter(x, z))) && !this.style.covers[this.coverAt(x, z)]?.blocked;
  }

  /** The engine's tiles for one chunk: bit 15 for "in the way", the behaviour below it. `extra`: tiles by "x,z". */
  tiles(cx: number, cz: number, extra: ReadonlyMap<string, number>): number[] {
    return Array.from({ length: CHUNK_TILES * CHUNK_TILES }, (_, i) => {
      const x = cx * CHUNK_TILES + (i % CHUNK_TILES);
      const z = cz * CHUNK_TILES + Math.floor(i / CHUNK_TILES);
      const own = extra.get(`${x},${z}`);
      if (own !== undefined) return own;
      if (!this.open(x, z)) return 0x8000;
      if (this.letter(x, z) === '=' || /[\^>]/.test(this.letter(x, z))) return 0;
      return this.style.covers[this.coverAt(x, z)]?.behaviour ?? this.style.behaviour;
    });
  }

  /** The engine's terrain for one chunk: rectangles of equal height (as large as they go) and one per ramp row. */
  terrain(cx: number, cz: number) {
    const x0 = cx * CHUNK_TILES;
    const z0 = cz * CHUNK_TILES;
    const local = (x: number, z: number): [number, number] => [(x - x0) * TILE - CHUNK / 2, (z - z0) * TILE - CHUNK / 2];
    const points: [number, number][] = [];
    const normals: [number, number, number][] = [[0, 1, 0]];
    const constants: number[] = [];
    const plates: { p1: number; p2: number; normal: number; constant: number }[] = [];
    const spans: [number, number][] = [];
    const constant = (c: number) => {
      const i = constants.indexOf(c);
      return i >= 0 ? i : constants.push(c) - 1;
    };
    const plate = (x: number, z: number, w: number, d: number, normal: number, c: number) => {
      const a = local(x, z);
      const b = local(x + w, z + d);
      plates.push({ p1: points.push(a) - 1, p2: points.push(b) - 1, normal, constant: constant(c) });
      spans.push([a[1], b[1]]);
    };
    const done = new Set<string>();
    const flat = (x: number, z: number, y: number) => x < x0 + CHUNK_TILES && z < z0 + CHUNK_TILES && !done.has(`${x},${z}`) && this.level(x, z) === y;
    for (let z = z0; z < z0 + CHUNK_TILES; z++) {
      for (let x = x0; x < x0 + CHUNK_TILES; x++) {
        const c = this.letter(x, z);
        if (c === '^' || c === '>') {
          const [y0, y1] = c === '^' ? [this.corner(x, z), this.corner(x, z + 1)] : [this.corner(x, z), this.corner(x + 1, z)];
          const slope = (y1 - y0) / TILE;
          const n = unit(c === '^' ? [0, 1, -slope] : [-slope, 1, 0]);
          const [lx, lz] = local(x, z);
          plate(x, z, 1, 1, normals.push([n[0], n[1], n[2]]) - 1, -(n[0] * lx + n[2] * lz + n[1] * y0));
          continue;
        }
        const y = this.level(x, z);
        if (y === null || !flat(x, z, y)) continue;
        let w = 1;
        while (flat(x + w, z, y)) w++;
        let d = 1;
        while (Array.from({ length: w }, (_, i) => flat(x + i, z + d, y)).every(Boolean)) d++;
        for (let a = 0; a < w; a++) for (let b = 0; b < d; b++) done.add(`${x + a},${z + b}`);
        plate(x, z, w, d, 0, -y);
      }
    }
    const lines = [...new Set(spans.flat())].sort((a, b) => a - b);
    const strips: { z: number; count: number; start: number }[] = [];
    const accessList: number[] = [];
    lines.forEach((z, i) => {
      const from = lines[i - 1] ?? -Infinity;
      const start = accessList.length;
      spans.forEach(([a, b], n) => {
        if (a <= z && b >= from && b > a) accessList.push(n);
      });
      strips.push({ z, count: accessList.length - start, start });
    });
    return { points, normals, constants, plates, strips, accessList };
  }

  /** One chunk's model, about its centre. */
  model(cx: number, cz: number): Mesh {
    const mesh = new Mesh('land');
    const { style } = this;
    const [ox, oz] = [cx * CHUNK_TILES + CHUNK_TILES / 2, cz * CHUNK_TILES + CHUNK_TILES / 2];
    const at = (x: number, z: number, lift = 0): Vec3 => [(x - ox) * TILE, this.heightAt(x, z) + lift, (z - oz) * TILE];
    const shared = new Map<string, number>();
    // Flat ground rolls a little: only its light does, so feet stay on it.
    const roll = (x: number, z: number): Vec3 => [Math.sin(x * 0.9 + z * 0.35) * 0.1 + (hash(x, z, 3) - 0.5) * 0.12, 1, Math.sin(z * 0.7 - x * 0.45) * 0.12 + (hash(x, z, 4) - 0.5) * 0.12];
    const flatCorner = (material: string, x: number, z: number, uv: Vec2, lift: number, normal: Vec3) => {
      const key = `${material} ${x} ${z} ${uv[0].toFixed(4)} ${uv[1].toFixed(4)}`;
      let i = shared.get(key);
      if (i === undefined) shared.set(key, (i = mesh.vertex(material, at(x, z, lift), uv, normal)));
      return i;
    };
    const quad = (material: string, x: number, z: number, w: number, d: number, uv: (x: number, z: number) => Vec2, lift: number, normal: (x: number, z: number) => Vec3) => {
      const [a, b, c, e] = ([[x, z], [x, z + d], [x + w, z + d], [x + w, z]] as const).map(([px, pz]) => flatCorner(material, px, pz, uv(px, pz), lift, normal(px, pz)));
      mesh.part(material).index.push(a!, b!, c!, a!, c!, e!);
    };
    for (let z = cz * CHUNK_TILES; z < (cz + 1) * CHUNK_TILES; z++) {
      for (let x = cx * CHUNK_TILES; x < (cx + 1) * CHUNK_TILES; x++) {
        const c = this.letter(x, z);
        if (c === '~' || c === '=') continue;
        if (c === '#' || c === '_') {
          this.slope(mesh, x, z, c === '_' && style.shore ? style.shore : style.slope, at);
          continue;
        }
        const ramp = c === '^' || c === '>';
        const slope = ramp ? unit(cross(sub(at(x, z + 1), at(x, z)), sub(at(x + 1, z), at(x, z)))) : null;
        if (ramp && style.steps) {
          const turn = (px: number, pz: number): Vec2 => (c === '^' ? [px - x, pz - z] : [pz - z, px - x]);
          quad(style.steps, x, z, 1, 1, turn, 0, () => slope!);
        } else quad(style.roof && Number(c) >= style.roof.level ? style.roof.material : style.flat, x, z, 1, 1, (px, pz) => [px / 4, pz / 4], 0, (px, pz) => slope ?? roll(px, pz));
      }
    }
    for (const layer of style.layers) this.overlay(mesh, layer, cx, cz, quad, roll);
    if (style.lip) this.lips(mesh, style.lip, cx, cz, at);
    if (style.surf) this.surf(mesh, style.surf, cx, cz, at);
    return mesh;
  }

  /** A slope tile: two triangles, folded along the diagonal that makes the smaller step. */
  private slope(mesh: Mesh, x: number, z: number, material: string, at: (x: number, z: number) => Vec3): void {
    const [a, b, c, d] = [at(x, z), at(x, z + 1), at(x + 1, z + 1), at(x + 1, z)];
    if (Math.max(a[1], b[1], c[1], d[1]) <= SEA_BED + 0.01) return;
    const normal = unit(cross(sub(b, d), sub(a, c)));
    const up = unit([-normal[0], -normal[1], -normal[2]]);
    const n: Vec3 = normal[1] > 0 ? normal : up;
    // The picture runs along the slope and down it.
    const flat = Math.hypot(n[0], n[2]);
    const uv = (p: Vec3): Vec2 => (flat < 0.35 ? [p[0] / 64, p[2] / 64] : Math.abs(n[2]) >= Math.abs(n[0]) ? [p[0] / 64, -p[1] / 64 + (p[2] / 64) * 0.4] : [p[2] / 64, -p[1] / 64 + (p[0] / 64) * 0.4]);
    const tri = (p: Vec3, q: Vec3, r: Vec3) => {
      const own = unit(cross(sub(q, p), sub(r, p)));
      const soft = unit([own[0] + n[0], own[1] + n[1], own[2] + n[2]]);
      mesh.face(material, [p, q, r], [uv(p), uv(q), uv(r)], soft);
    };
    if (Math.abs(a[1] - c[1]) <= Math.abs(b[1] - d[1])) {
      tri(a, b, c);
      tri(a, c, d);
    } else {
      tri(a, b, d);
      tri(b, c, d);
    }
  }

  /**
   * A layer over the ground. Its picture is 4 tiles wide and 8 high: the upper half holds the 16 ways its four
   * corners can be in or out of it (1 northwest, 2 northeast, 4 southwest, 8 southeast), the lower half the inside, repeating
   * every 4 tiles. A cell lies between four tiles' middles, so the edges run round.
   */
  private overlay(mesh: Mesh, layer: Layer, cx: number, cz: number, quad: (material: string, x: number, z: number, w: number, d: number, uv: (x: number, z: number) => Vec2, lift: number, normal: (x: number, z: number) => Vec3) => void, roll: (x: number, z: number) => Vec3): void {
    const has = (x: number, z: number) => layer.letters.includes(this.coverAt(x, z)) && /[0-9^>]/.test(this.letter(x, z));
    const walk = (x: number, z: number) => /[0-9]/.test(this.letter(x, z));
    for (let z = cz * CHUNK_TILES; z < (cz + 1) * CHUNK_TILES; z++) {
      for (let x = cx * CHUNK_TILES; x < (cx + 1) * CHUNK_TILES; x++) {
        if (!walk(x, z)) continue;
        for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
          // The cell between the middles of the tiles (i, j) and (i + 1, j + 1); this tile holds a quarter of it.
          const [i, j] = [x - 1 + a, z - 1 + b];
          const mask = (has(i, j) ? 1 : 0) | (has(i + 1, j) ? 2 : 0) | (has(i, j + 1) ? 4 : 0) | (has(i + 1, j + 1) ? 8 : 0);
          if (!mask) continue;
          const inside = mask === 15;
          const [col, row] = inside ? [((i % 4) + 4) % 4, 4 + (((j % 4) + 4) % 4)] : [mask % 4, Math.floor(mask / 4)];
          const uv = (px: number, pz: number): Vec2 => [(col + (px - i - 0.5)) / 4, (row + (pz - j - 0.5)) / 8];
          quad(layer.material, x + a / 2, z + b / 2, 0.5, 0.5, uv, layer.lift, (px, pz) => roll(px, pz));
        }
      }
    }
  }

  /** A strip hanging from each edge of flat ground over the slope below it, and a drift at the foot of each slope. */
  private lips(mesh: Mesh, material: string, cx: number, cz: number, at: (x: number, z: number, lift?: number) => Vec3): void {
    for (let z = cz * CHUNK_TILES; z < (cz + 1) * CHUNK_TILES; z++) {
      for (let x = cx * CHUNK_TILES; x < (cx + 1) * CHUNK_TILES; x++) {
        if (this.letter(x, z) !== '#') continue;
        for (const [dx, dz] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
          if (!/[0-9]/.test(this.letter(x + dx, z + dz))) continue;
          // The edge shared with the flat tile, its ends left to right seen from the slope.
          const [ax, az, bx, bz] = dx === 0 ? (dz < 0 ? [x, z, x + 1, z] : [x + 1, z + 1, x, z + 1]) : dx < 0 ? [x, z + 1, x, z] : [x + 1, z, x + 1, z + 1];
          const drop = this.heightAt(x + 0.5 - dx * 0.5, z + 0.5 - dz * 0.5) < this.heightAt(ax, az) - 2;
          // A drift at the foot of a slope shows only from the front.
          if (!drop && dx !== 0) continue;
          const reach = drop && dx === 0 ? 0.45 : 0.3;
          const out = (px: number, pz: number, k: number): Vec3 => at(Math.min(this.width - 0.001, px - dx * k), Math.min(this.depth - 0.001, pz - dz * k), 0.9);
          const u = (dx === 0 ? ax : az) / 4;
          const u1 = (dx === 0 ? bx : bz) / 4;
          const [v0, v1] = drop ? [0, 0.5] : [0.5, 1];
          const corners: [Vec3, Vec3, Vec3, Vec3] = [out(ax, az, 0), out(ax, az, reach), out(bx, bz, reach), out(bx, bz, 0)];
          mesh.face(material, corners, [[u, v0], [u, v1], [u1, v1], [u1, v0]], [-dx * 0.25, 1, -dz * 0.25]);
        }
      }
    }
  }

  /** Surf along the line where the ground dips under the sea. */
  private surf(mesh: Mesh, material: string, cx: number, cz: number, at: (x: number, z: number) => Vec3): void {
    for (let z = cz * CHUNK_TILES; z < (cz + 1) * CHUNK_TILES; z++) {
      for (let x = cx * CHUNK_TILES; x < (cx + 1) * CHUNK_TILES; x++) {
        if (!/[#_]/.test(this.letter(x, z))) continue;
        const corners = [at(x, z), at(x, z + 1), at(x + 1, z + 1), at(x + 1, z)];
        const cuts: Vec3[] = [];
        corners.forEach((p, i) => {
          const q = corners[(i + 1) % 4]!;
          if (p[1] > 0 !== q[1] > 0) {
            const t = p[1] / (p[1] - q[1]);
            cuts.push([p[0] + (q[0] - p[0]) * t, 0, p[2] + (q[2] - p[2]) * t]);
          }
        });
        if (cuts.length !== 2) continue;
        let [a, b] = cuts as [Vec3, Vec3];
        const low = corners.reduce((m, p) => (p[1] < m[1] ? p : m));
        // Outward (to the sea), with the shore on the left hand from a to b.
        if ((b[0] - a[0]) * (low[2] - a[2]) - (b[2] - a[2]) * (low[0] - a[0]) < 0) [a, b] = [b, a];
        const out = (p: Vec3, k: number): Vec3 => {
          const n = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
          return [p[0] - ((b[2] - a[2]) / n) * k, 0.8, p[2] + ((b[0] - a[0]) / n) * k];
        };
        const along = (p: Vec3) => (p[0] + p[2]) / 64;
        mesh.face(material, [out(a, -5), out(a, 13), out(b, 13), out(b, -5)], [[along(a), 0], [along(a), 1], [along(b), 1], [along(b), 0]], [0, 1, 0]);
      }
    }
  }
}
