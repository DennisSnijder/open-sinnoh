import * as THREE from 'three';
import { cornersOf } from './lit.ts';
import { texels } from './materials.ts';
import type { Ray } from './photo.ts';

/** World units to a tile. */
const TILE = 16;
/** The step along a ray, on the ground: half a tile, so it misses no tile it more than cuts the corner of. */
const STEP = TILE / 2;
/** How far over and under the level of the ray's middle land is looked for: a hill in front, a cliff's foot. */
const OVER = 192;
const UNDER = 320;

/** Numbers to a face: a corner, the edges from it, 1 where only its front is drawn, and its place in `cutouts` or -1. */
const FACE = 11;

/** A texture with holes (leaves, a fence), and which of its texels are holes. */
interface Holes {
  map: THREE.Texture;
  at: Uint8Array;
  width: number;
  height: number;
}
const read = new WeakMap<object, Omit<Holes, 'map'> | null>();
/** A texture's holes, or null where it has none. */
function holesOf(map: THREE.Texture | null): Holes | null {
  if (!map) return null;
  const image = map.image as object;
  let holes = read.get(image);
  if (holes === undefined) {
    const { data, width, height } = texels(map);
    const at = new Uint8Array(width * height);
    for (let i = 0; i < at.length; i++) at[i] = data[i * 4 + 3] ? 0 : 1;
    read.set(image, (holes = at.includes(1) ? { at, width, height } : null));
  }
  return holes && { map, ...holes };
}

const uv = new THREE.Vector2();
/** Whether a texture coordinate falls into a hole (the texture's own offset and wrapping counted). */
function inHole({ map, at, width, height }: Holes, u: number, v: number): boolean {
  if (map.matrixAutoUpdate) map.updateMatrix();
  map.transformUv(uv.set(u, v));
  const x = Math.min(width - 1, Math.floor(uv.x * width));
  const y = Math.min(height - 1, Math.floor(uv.y * height));
  return at[y * width + x] === 1;
}

/**
 * A built chunk's faces by the tile they stand over, as the camera sees them: photo mode asks what shows land (photo.ts).
 * A hole in a texture shows what is behind it.
 */
export class LandFaces {
  private readonly tiles = new Map<number, number[]>();
  /** The faces whose texture has holes: it, and the texture coordinate of the corner with the edges from it. */
  private readonly cutouts: { holes: Holes; uv: readonly number[] }[] = [];

  constructor(group: THREE.Group) {
    group.updateWorldMatrix(true, true);
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    // The chunk's merged meshes are direct children (chunks.ts).
    for (const object of group.children) {
      if (!(object instanceof THREE.Mesh)) continue;
      const { side, map } = object.material as THREE.MeshBasicMaterial;
      const holes = holesOf(map);
      const { index, attributes } = object.geometry as THREE.BufferGeometry;
      const positions = attributes.position!;
      const front = side === THREE.FrontSide ? 1 : 0;
      const corner = (v: THREE.Vector3, i: number) => v.fromBufferAttribute(positions, index ? index.getX(i) : i).applyMatrix4(object.matrixWorld);
      const [from, to] = cornersOf(object.geometry as THREE.BufferGeometry);
      for (let i = from; i < to; i += 3) {
        corner(a, i);
        corner(b, i + 1);
        corner(c, i + 2);
        let cutout = -1;
        if (holes) {
          const at = attributes.uv!;
          const [p, q, r] = [i, i + 1, i + 2].map((k) => (index ? index.getX(k) : k)) as [number, number, number];
          const [x, y] = [at.getX(p), at.getY(p)];
          cutout = this.cutouts.push({ holes, uv: [x, y, at.getX(q) - x, at.getY(q) - y, at.getX(r) - x, at.getY(r) - y] }) - 1;
        }
        const lastX = Math.floor(Math.max(a.x, b.x, c.x) / TILE);
        const lastZ = Math.floor(Math.max(a.z, b.z, c.z) / TILE);
        for (let z = Math.floor(Math.min(a.z, b.z, c.z) / TILE); z <= lastZ; z++)
          for (let x = Math.floor(Math.min(a.x, b.x, c.x) / TILE); x <= lastX; x++) {
            let tile = this.tiles.get(x * 65536 + z);
            if (!tile) this.tiles.set(x * 65536 + z, (tile = []));
            tile.push(a.x, a.y, a.z, b.x - a.x, b.y - a.y, b.z - a.z, c.x - a.x, c.y - a.y, c.z - a.z, front, cutout);
          }
      }
    }
  }

  /** Whether the ray (in the world) meets a face over a tile before `far`: Möller and Trumbore's test. */
  meets(tileX: number, tileZ: number, { from, along }: Ray, far: number): boolean {
    const f = this.tiles.get(tileX * 65536 + tileZ);
    if (!f) return false;
    const dx = along[0], dy = along[1], dz = along[2];
    for (let i = 0; i < f.length; i += FACE) {
      const ux = f[i + 3]!, uy = f[i + 4]!, uz = f[i + 5]!;
      const vx = f[i + 6]!, vy = f[i + 7]!, vz = f[i + 8]!;
      const px = dy * vz - dz * vy, py = dz * vx - dx * vz, pz = dx * vy - dy * vx;
      // Positive where the ray meets the front.
      const side = ux * px + uy * py + uz * pz;
      if (f[i + 9] ? side <= 0 : side === 0) continue;
      const tx = from[0] - f[i]!, ty = from[1] - f[i + 1]!, tz = from[2] - f[i + 2]!;
      const u = (tx * px + ty * py + tz * pz) / side;
      if (u < -1e-6 || u > 1 + 1e-6) continue;
      const qx = ty * uz - tz * uy, qy = tz * ux - tx * uz, qz = tx * uy - ty * ux;
      const v = (dx * qx + dy * qy + dz * qz) / side;
      if (v < -1e-6 || u + v > 1 + 1e-6) continue;
      const t = (vx * qx + vy * qy + vz * qz) / side;
      if (t <= 0 || t > far) continue;
      const cutout = this.cutouts[f[i + 10]!];
      if (cutout) {
        const m = cutout.uv;
        if (inHole(cutout.holes, m[0]! + u * m[2]! + v * m[4]!, m[1]! + u * m[3]! + v * m[5]!)) continue;
      }
      return true;
    }
    return false;
  }
}

const built = new WeakMap<THREE.Group, LandFaces>();

/**
 * Whether the ray (in the world) shows land before `far`. It is followed from where it meets the level `y`, which is
 * nearly always land, down to a cliff's foot and then back up to a hill in front. `chunkAt`: the chunk over a tile, null
 * while it still builds (on the level it counts as land: the view reaches it, and it is there in a moment), undefined
 * where there is none.
 */
export function showsLand(ray: Ray, y: number, far: number, chunkAt: (tileX: number, tileZ: number) => THREE.Group | null | undefined): boolean {
  const { from, along } = ray;
  const level = (y - from[1]) / along[1];
  const step = STEP / Math.hypot(along[0], along[2]);
  let lastX = NaN;
  let lastZ = NaN;
  const at = (t: number): boolean => {
    const x = Math.floor((from[0] + t * along[0]) / TILE);
    const z = Math.floor((from[2] + t * along[2]) / TILE);
    if (x === lastX && z === lastZ) return false;
    lastX = x;
    lastZ = z;
    const group = chunkAt(x, z);
    if (!group) return group === null && t === level;
    let faces = built.get(group);
    if (!faces) built.set(group, (faces = new LandFaces(group)));
    return faces.meets(x, z, ray, far);
  };
  if (!(level > 0)) return false;
  for (let t = level; t <= Math.min(far, level - UNDER / along[1]); t += step) if (at(t)) return true;
  for (let t = level - step; t >= Math.max(0, level + OVER / along[1]); t -= step) if (t <= far && at(t)) return true;
  return false;
}
