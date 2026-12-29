import * as THREE from 'three';
import { CHUNK_SIZE, TILE } from '@opensinnoh/world';
import { cornersOf, meshesOf } from './lit.ts';
import { texels } from './materials.ts';

const COLUMNS = CHUNK_SIZE / TILE;
/** How far south land is looked for: past it the view is over the highest trees and roofs. */
const REACH = 8 * TILE;

/** A face's numbers: its corners in the order of the side it is drawn from, their places in its texture, and that one's in `Faces.maps` (-1: drawn whole). */
const FACE = 16;

/** The opaque faces of a built chunk by the tiles they are over, row by row, each with its highest point. */
interface Faces {
  tiles: { faces: number[]; top: number }[];
  maps: THREE.Texture[];
}

function facesOf(group: THREE.Group): Faces {
  const tiles = Array.from({ length: COLUMNS * COLUMNS }, () => ({ faces: [] as number[], top: -Infinity }));
  const maps: THREE.Texture[] = [];
  group.updateWorldMatrix(true, true);
  const { x: midX, z: midZ } = group.position;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const mesh of meshesOf(group)) {
    const { transparent, visible, side, alphaTest, map } = mesh.material as THREE.MeshBasicMaterial;
    if (transparent || !visible) continue;
    const { index, attributes } = mesh.geometry;
    const uv = attributes.uv;
    const sheet = alphaTest && map && uv ? maps.push(map) - 1 : -1;
    const place = (i: number) => (sheet < 0 ? [0, 0] : [uv!.getX(index ? index.getX(i) : i), uv!.getY(index ? index.getX(i) : i)]);
    const corner = (v: THREE.Vector3, i: number) => v.fromBufferAttribute(attributes.position!, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
    const [from, to] = cornersOf(mesh.geometry);
    for (let i = from; i < to; i += 3) {
      corner(a, i);
      corner(b, i + 1);
      corner(c, i + 2);
      const [ta, tb, tc] = [place(i), place(i + 1), place(i + 2)];
      const numbers = [
        ...(side === THREE.BackSide ? [] : [...a, ...b, ...c, ...ta, ...tb, ...tc, sheet]),
        ...(side === THREE.FrontSide ? [] : [...a, ...c, ...b, ...ta, ...tc, ...tb, sheet]),
      ];
      for (let z = tileIn(Math.min(a.z, b.z, c.z), midZ); z <= tileIn(Math.max(a.z, b.z, c.z), midZ); z++)
        for (let x = tileIn(Math.min(a.x, b.x, c.x), midX); x <= tileIn(Math.max(a.x, b.x, c.x), midX); x++) {
          const tile = tiles[z * COLUMNS + x]!;
          tile.faces.push(...numbers);
          tile.top = Math.max(tile.top, a.y, b.y, c.y);
        }
    }
  }
  return { tiles, maps };
}

/** Which of a chunk's tiles, from its west or north edge, a place is over; the nearest for what stands out over the edge. */
const tileIn = (at: number, middle: number): number => THREE.MathUtils.clamp(Math.floor((at - middle) / TILE) + COLUMNS / 2, 0, COLUMNS - 1);

const sheets = new WeakMap<object, ReturnType<typeof texels>>();

/** Whether a texture is opaque at a place: a tree is a picture on a card. */
function opaqueAt(map: THREE.Texture, uv: THREE.Vector2): boolean {
  let sheet = sheets.get(map.image as object);
  if (!sheet) sheets.set(map.image as object, (sheet = texels(map)));
  const { data, width, height } = sheet;
  map.transformUv(uv);
  return data[(Math.min(height - 1, Math.floor(uv.y * height)) * width + Math.min(width - 1, Math.floor(uv.x * width))) * 4 + 3]! > 127;
}
const uv = new THREE.Vector2();

/** By built chunk, worked out the first time something stands near it. */
const built = new WeakMap<THREE.Group, Faces>();

/** Whether the ray from (px, py, pz) along (dx, dy, dz) comes out through an opaque place on the drawn side of the face at `i`, before the ray's end (Möller and Trumbore). */
function meets(maps: readonly THREE.Texture[], f: readonly number[], i: number, px: number, py: number, pz: number, dx: number, dy: number, dz: number): boolean {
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
  if (t <= 0 || t >= facing) return false;
  const map = maps[f[i + 15]!];
  if (!map) return true;
  const [b, c] = [u / facing, v / facing];
  const at = (k: number) => f[i + 9 + k]! * (1 - b - c) + f[i + 11 + k]! * b + f[i + 13 + k]! * c;
  return opaqueAt(map, uv.set(at(0), at(1)));
}

/** Whether land that is drawn stands between a point and a camera south of it. `chunkAt`: the built chunk over a tile. */
export function landBetween(from: THREE.Vector3, eye: THREE.Vector3, chunkAt: (tileX: number, tileZ: number) => THREE.Group | null | undefined): boolean {
  const along = eye.clone().sub(from);
  if (along.z > REACH) along.multiplyScalar(REACH / along.z);
  // The tiles under the way there, row by row. It rises, so land lower than where it comes over a tile is under it.
  const last = Math.floor((from.z + along.z) / TILE);
  for (let z = Math.floor(from.z / TILE); z <= last; z++) {
    const enters = Math.max(0, (z * TILE - from.z) / along.z);
    const leaves = Math.min(1, ((z + 1) * TILE - from.z) / along.z);
    const y = from.y + along.y * enters;
    const [x0, x1] = [from.x + along.x * enters, from.x + along.x * leaves];
    for (let x = Math.floor(Math.min(x0, x1) / TILE); x <= Math.floor(Math.max(x0, x1) / TILE); x++) {
      const group = chunkAt(x, z);
      if (!group) continue;
      let land = built.get(group);
      if (!land) built.set(group, (land = facesOf(group)));
      const { faces, top } = land.tiles[tileIn((z + 0.5) * TILE, group.position.z) * COLUMNS + tileIn((x + 0.5) * TILE, group.position.x)]!;
      if (top < y) continue;
      for (let i = 0; i < faces.length; i += FACE) if (meets(land.maps, faces, i, from.x, from.y, from.z, along.x, along.y, along.z)) return true;
    }
  }
  return false;
}
