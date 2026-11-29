import * as THREE from 'three';
import type { Zone } from '@opensinnoh/contracts';

const TILE = 16;
/** The corners of the view (normalized device coordinates). */
const CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;

/**
 * How far to move a span [lo, hi] so it lies inside [min, max]: none when it does, to the nearer edge when it crosses
 * one; when it is the wider, onto the middle, or with `keepHi` its high end onto `max`.
 */
export function shiftInto(lo: number, hi: number, min: number, max: number, keepHi = false): number {
  if (hi - lo >= max - min) return keepHi ? max - hi : (min + max) / 2 - (lo + hi) / 2;
  if (lo < min) return min - lo;
  if (hi > max) return max - hi;
  return 0;
}

/**
 * Zone.cameraBounds: moves `aim` (the camera's target, which `camera` looks at already) so the ground the camera shows
 * around it, at the target's height, stays inside the bounds' tiles. A view wider than the bounds is centred on them; a
 * view deeper than them (a tall phone screen) keeps its near, south edge inside: its far side, where the fog is
 * thickest and the north walls stand, gives way. The view moves with its target, so one shift is enough; the caller
 * places the camera at the new target.
 */
export function keepInBounds(camera: THREE.Camera, aim: THREE.Vector3, bounds: NonNullable<Zone['cameraBounds']>): void {
  camera.updateMatrixWorld();
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, y] of CORNERS) {
    const near = new THREE.Vector3(x, y, -1).unproject(camera);
    const far = new THREE.Vector3(x, y, 1).unproject(camera);
    // Where the corner's ray meets the ground (at the far plane, for a ray that does not reach it).
    const t = near.y === far.y ? 1 : Math.min(1, Math.max(0, (near.y - aim.y) / (near.y - far.y)));
    const ground = near.lerp(far, t);
    minX = Math.min(minX, ground.x);
    maxX = Math.max(maxX, ground.x);
    minZ = Math.min(minZ, ground.z);
    maxZ = Math.max(maxZ, ground.z);
  }
  aim.x += shiftInto(minX, maxX, bounds.x * TILE, (bounds.x + bounds.width) * TILE);
  aim.z += shiftInto(minZ, maxZ, bounds.z * TILE, (bounds.z + bounds.height) * TILE, true);
}
