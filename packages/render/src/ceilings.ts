import * as THREE from 'three';
import { cornersOf } from './lit.ts';
import { texelAlphas } from './materials.ts';
import { CELL, indexOverhead, type Overhead } from './bake/overhead.ts';

/** Faces this close above the floor touch it: ramps, or what stands on the floor (see `above`). */
const TOUCHING = 4;
/** Over a walkable tile, faces lower than half a tile above the floor are at the actor's feet (see `above`). */
const FEET = 8;
export interface Ceiling {
  /** Lowest edge of the sampled face, so a sloped eave covers the whole overlapping hat. */
  readonly height: number;
  /** Bounds of the connected overhead surface, including its sloped sections. Shared: do not modify. */
  readonly bounds: THREE.Box3;
}

/** What the static surfaces of a chunk are overhead, by its index (bake/overhead.ts): cheap to ask while actors move. */
export class Ceilings {
  private readonly index: Overhead;
  /** The ceiling found at a face, by floor level (see `level`); each built once. */
  private readonly found = new Map<number, Map<number, Ceiling>>();

  /** `of`: the index the map's worker made, or a group to make one of. */
  constructor(of: Overhead | THREE.Group) {
    this.index = of instanceof THREE.Group ? placed(of) : of;
  }

  /**
   * Lowest overhead surface above the floor (`ground`) at x/z. Triangles touching the floor are ramps, not
   * ceilings. On a tile actors can walk (`walkable`, from the collision map) the actor stands under no face
   * lower than half a tile: such a face (the head of a bed overhanging the walkable strip behind it) is at
   * its feet, where its depth plane (billboard.ts) decides the overlap. Over a blocked tile a low face still caps the
   * actor beside it (a conveyor's deck beside the upper floor). Runs per actor, width sample and chunk
   * every frame: it allocates nothing once each surface's ceiling for this floor level exists.
   */
  above(x: number, ground: number, z: number, walkable: boolean): Ceiling | null {
    const clearance = walkable ? FEET : TOUCHING;
    const { cellStart, cellFaces } = this.index;
    const cell = this.cell(x, z);
    if (cell < 0) return null;
    let height = Infinity;
    let found = -1;
    for (let i = cellStart[cell]!; i < cellStart[cell + 1]!; i++) {
      const face = cellFaces[i]!;
      if (this.low(face) <= ground + clearance) continue;
      const y = this.heightOn(face, x, z);
      if (y < height) {
        height = y;
        found = face;
      }
    }
    return found < 0 ? null : this.ceiling(found, ground);
  }

  /** Pushes the heights of the level and sloped faces at x/z that one can stand on (floors, steps, decks; no cards) to `out`. */
  heightsAt(x: number, z: number, out: number[]): void {
    const { cellStart, cellFaces, cards } = this.index;
    const cell = this.cell(x, z);
    if (cell < 0) return;
    for (let i = cellStart[cell]!; i < cellStart[cell + 1]!; i++) {
      const face = cellFaces[i]!;
      if (cards[face]) continue;
      const y = this.heightOn(face, x, z);
      if (y !== Infinity) out.push(y);
    }
  }

  private cell(x: number, z: number): number {
    const { minX, minZ, width, depth } = this.index;
    const cx = Math.floor(x / CELL) - minX;
    const cz = Math.floor(z / CELL) - minZ;
    return cx >= 0 && cx < width && cz >= 0 && cz < depth ? cz * width + cx : -1;
  }

  private low(face: number): number {
    const { positions: p, origin } = this.index;
    return Math.min(p[face * 9 + 1]!, p[face * 9 + 4]!, p[face * 9 + 7]!) + origin[1];
  }

  /** A face's height at x/z; Infinity past its sides. */
  private heightOn(face: number, x: number, z: number): number {
    const { positions: p, origin } = this.index;
    const i = face * 9;
    const ax = p[i]! + origin[0], az = p[i + 2]! + origin[2];
    const bx = p[i + 3]! + origin[0], bz = p[i + 5]! + origin[2];
    const cx = p[i + 6]! + origin[0], cz = p[i + 8]! + origin[2];
    const denominator = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / denominator;
    const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / denominator;
    if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) return Infinity;
    return u * (p[i + 1]! + origin[1]) + v * (p[i + 4]! + origin[1]) + (1 - u - v) * (p[i + 7]! + origin[1]);
  }

  /** The connected faces of `face` above `ground`, built once per floor level. */
  private ceiling(face: number, ground: number): Ceiling {
    let levels = this.found.get(face);
    if (!levels) this.found.set(face, (levels = new Map()));
    const level = this.level(ground);
    let ceiling = levels.get(level);
    if (!ceiling) levels.set(level, (ceiling = this.connected(face, ground)));
    return ceiling;
  }

  /**
   * The number of face heights at or below `ground`. The connected faces depend on the floor only through
   * which faces stay above it, so every floor height on one level has the same ceiling.
   */
  private level(ground: number): number {
    const { lows } = this.index;
    let lo = 0, hi = lows.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (lows[mid]! <= ground) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /**
   * The faces connected to `found` that stay above the floor (`ground`): a deck with its lips and slopes,
   * not the walls or ramps reaching down to the floor.
   */
  private connected(found: number, ground: number): Ceiling {
    const { positions, origin, points, pointStart, pointFaces } = this.index;
    const bounds = new THREE.Box3();
    const corner = new THREE.Vector3();
    const seen = new Set([found]);
    for (const face of seen) {
      for (let i = face * 3; i < face * 3 + 3; i++) {
        bounds.expandByPoint(corner.fromArray(positions, i * 3).add({ x: origin[0], y: origin[1], z: origin[2] }));
        const point = points[i]!;
        for (let k = pointStart[point]!; k < pointStart[point + 1]!; k++) if (this.low(pointFaces[k]!) > ground) seen.add(pointFaces[k]!);
      }
    }
    // Include the depth inset below the geometry. Keep its sides and top exact so a nearby
    // low object cannot catch a ray through the hat.
    bounds.min.y -= TOUCHING;
    return { height: this.low(found), bounds };
  }
}

/** The index of a group's static faces in the world. The chunk's merged static meshes are direct children; animated props have their own groups. */
function placed(group: THREE.Group): Overhead {
  group.updateWorldMatrix(true, true);
  const out: number[] = [];
  const cards: number[] = [];
  for (const object of group.children) {
    if (!(object as THREE.Mesh).isMesh) continue;
    const { geometry, material } = object as THREE.Mesh;
    const { map, transparent } = material as THREE.MeshBasicMaterial;
    const card = transparent || (!!map && texelAlphas(map).clear);
    const { index, attributes } = geometry;
    const [from, to] = cornersOf(geometry);
    const positions = attributes.position!;
    const v = new THREE.Vector3();
    for (let i = from; i < to; i++) out.push(...v.fromBufferAttribute(positions, index ? index.getX(i) : i).applyMatrix4(object.matrixWorld).toArray());
    for (let i = from; i < to; i += 3) cards.push(Number(card));
  }
  return indexOverhead(Float64Array.from(out), [0, 0, 0], Uint8Array.from(cards));
}

/** How far apart `climbTop` looks, and the most a stair or slope rises between two looks (they rise one unit in one). */
const LOOK = 8;
const RISE = 9;

/**
 * How high an actor at x/y/z is climbing, by the terrain's `heightAt`: to the head of the stair or slope it is on, or past
 * everything while it is off the ground (a waterfall, a rock face, a lift); `y` on level ground. What stands beside it up to
 * there is what it climbs, not a deck over it (the floor at the head of Pastoria Gym's stairs, a waterfall's cliff).
 */
export function climbTop(x: number, y: number, z: number, heightAt: (x: number, z: number, y: number) => number): number {
  if (Math.abs(heightAt(x, z, y) - y) > TOUCHING) return Infinity;
  let top = y;
  for (const [dx, dz] of [[LOOK, 0], [-LOOK, 0], [0, LOOK], [0, -LOOK]] as const) {
    let h = y;
    for (let i = 1; ; i++) {
      const next = heightAt(x + dx * i, z + dz * i, h);
      if (next <= h || next > h + RISE) break;
      h = next;
    }
    top = Math.max(top, h);
  }
  return top;
}

const indices = new WeakMap<THREE.Group, Ceilings>();
export function ceilingsFor(group: THREE.Group): Ceilings {
  let index = indices.get(group);
  if (!index) { index = new Ceilings(group); indices.set(group, index); }
  return index;
}
/** Keeps the index the map's worker made of a chunk for `ceilingsFor`. */
export const keepCeilings = (group: THREE.Group, overhead: Overhead): void => void indices.set(group, new Ceilings(overhead));
