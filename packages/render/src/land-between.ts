import * as THREE from 'three';
import { CHUNK_SIZE, TILE } from '@opensinnoh/world';
import { meshesOf } from './lit.ts';

const COLUMNS = CHUNK_SIZE / TILE;
/** How far south land is looked for: past it the view is over the highest trees and roofs. */
const REACH = 8 * TILE;

/**
 * The opaque faces of a built chunk by the columns of tiles they are over (the camera looks north, so what stands before
 * something is over one or two of them): nine numbers a face, its corners in the order of the side it is drawn from.
 */
function facesOf(group: THREE.Group): number[][] {
  const columns = Array.from({ length: COLUMNS }, (): number[] => []);
  group.updateWorldMatrix(true, true);
  const west = group.position.x - CHUNK_SIZE / 2;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const mesh of meshesOf(group)) {
    const { transparent, visible, side } = mesh.material as THREE.Material;
    if (transparent || !visible) continue;
    const { index, attributes } = mesh.geometry;
    const corner = (v: THREE.Vector3, i: number) => v.fromBufferAttribute(attributes.position!, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
    for (let i = 0; i < (index ?? attributes.position!).count; i += 3) {
      corner(a, i);
      corner(b, i + 1);
      corner(c, i + 2);
      const column = (x: number) => THREE.MathUtils.clamp(Math.floor((x - west) / TILE), 0, COLUMNS - 1);
      for (let k = column(Math.min(a.x, b.x, c.x)); k <= column(Math.max(a.x, b.x, c.x)); k++) {
        if (side !== THREE.BackSide) columns[k]!.push(...a, ...b, ...c);
        if (side !== THREE.FrontSide) columns[k]!.push(...a, ...c, ...b);
      }
    }
  }
  return columns;
}

/** By built chunk, worked out the first time something stands near it. */
const built = new WeakMap<THREE.Group, number[][]>();

/** Whether the ray from (px, py, pz) along (dx, dy, dz) comes out through the drawn side of the face at `i`, before the ray's end (Möller and Trumbore). */
function meets(f: readonly number[], i: number, px: number, py: number, pz: number, dx: number, dy: number, dz: number): boolean {
  const [ax, ay, az] = [f[i]!, f[i + 1]!, f[i + 2]!];
  const [ux, uy, uz] = [f[i + 3]! - ax, f[i + 4]! - ay, f[i + 5]! - az];
  const [vx, vy, vz] = [f[i + 6]! - ax, f[i + 7]! - ay, f[i + 8]! - az];
  const [nx, ny, nz] = [dy * vz - dz * vy, dz * vx - dx * vz, dx * vy - dy * vx];
  const facing = -(ux * nx + uy * ny + uz * nz);
  if (facing < 1e-9) return false;
  const [tx, ty, tz] = [px - ax, py - ay, pz - az];
  const u = -(tx * nx + ty * ny + tz * nz);
  if (u < 0 || u > facing) return false;
  const [qx, qy, qz] = [ty * uz - tz * uy, tz * ux - tx * uz, tx * uy - ty * ux];
  const v = -(dx * qx + dy * qy + dz * qz);
  if (v < 0 || u + v > facing) return false;
  const t = -(vx * qx + vy * qy + vz * qz);
  return t > 0 && t < facing;
}

/** Whether land that is drawn stands between a point and a camera. `chunkAt`: the built chunk over a tile. */
export function landBetween(from: THREE.Vector3, eye: THREE.Vector3, chunkAt: (tileX: number, tileZ: number) => THREE.Group | null | undefined): boolean {
  const along = eye.clone().sub(from);
  if (along.z > REACH) along.multiplyScalar(REACH / along.z);
  const end = from.clone().add(along);
  const seen = new Set<THREE.Group>();
  for (const x of [from.x, end.x])
    for (const z of [from.z, end.z]) {
      const group = chunkAt(Math.floor(x / TILE), Math.floor(z / TILE));
      if (!group || seen.has(group)) continue;
      seen.add(group);
      let columns = built.get(group);
      if (!columns) built.set(group, (columns = facesOf(group)));
      const west = group.position.x - CHUNK_SIZE / 2;
      const first = Math.max(0, Math.floor((Math.min(from.x, end.x) - west) / TILE));
      const last = Math.min(COLUMNS - 1, Math.floor((Math.max(from.x, end.x) - west) / TILE));
      for (let k = first; k <= last; k++) for (let i = 0; i < columns[k]!.length; i += 9) if (meets(columns[k]!, i, from.x, from.y, from.z, along.x, along.y, along.z)) return true;
    }
  return false;
}
