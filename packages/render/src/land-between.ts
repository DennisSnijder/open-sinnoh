import * as THREE from 'three';
import { CHUNK_SIZE, TILE } from '@opensinnoh/world';
import { meshesOf } from './lit.ts';
import { texels } from './materials.ts';

const COLUMNS = CHUNK_SIZE / TILE;
/** How far south land is looked for: past it the view is over the highest trees and roofs. */
const REACH = 8 * TILE;

/** A face's numbers: its corners in the order of the side it is drawn from, their places in its texture, and that one's in `Faces.maps` (-1: drawn whole). */
const FACE = 16;

/** The opaque faces of a built chunk by the columns of tiles they are over: the camera looks north, so what stands before something is over one or two of them. */
interface Faces {
  columns: number[][];
  maps: THREE.Texture[];
}

function facesOf(group: THREE.Group): Faces {
  const columns = Array.from({ length: COLUMNS }, (): number[] => []);
  const maps: THREE.Texture[] = [];
  group.updateWorldMatrix(true, true);
  const west = group.position.x - CHUNK_SIZE / 2;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const mesh of meshesOf(group)) {
    const { transparent, visible, side, alphaTest, map } = mesh.material as THREE.MeshBasicMaterial;
    if (transparent || !visible) continue;
    const { index, attributes } = mesh.geometry;
    const uv = attributes.uv;
    const sheet = alphaTest && map && uv ? maps.push(map) - 1 : -1;
    const place = (i: number) => (sheet < 0 ? [0, 0] : [uv!.getX(index ? index.getX(i) : i), uv!.getY(index ? index.getX(i) : i)]);
    const corner = (v: THREE.Vector3, i: number) => v.fromBufferAttribute(attributes.position!, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
    for (let i = 0; i < (index ?? attributes.position!).count; i += 3) {
      corner(a, i);
      corner(b, i + 1);
      corner(c, i + 2);
      const [ta, tb, tc] = [place(i), place(i + 1), place(i + 2)];
      const column = (x: number) => THREE.MathUtils.clamp(Math.floor((x - west) / TILE), 0, COLUMNS - 1);
      for (let k = column(Math.min(a.x, b.x, c.x)); k <= column(Math.max(a.x, b.x, c.x)); k++) {
        if (side !== THREE.BackSide) columns[k]!.push(...a, ...b, ...c, ...ta, ...tb, ...tc, sheet);
        if (side !== THREE.FrontSide) columns[k]!.push(...a, ...c, ...b, ...ta, ...tc, ...tb, sheet);
      }
    }
  }
  return { columns, maps };
}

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
      let faces = built.get(group);
      if (!faces) built.set(group, (faces = facesOf(group)));
      const { columns, maps } = faces;
      const west = group.position.x - CHUNK_SIZE / 2;
      const first = Math.max(0, Math.floor((Math.min(from.x, end.x) - west) / TILE));
      const last = Math.min(COLUMNS - 1, Math.floor((Math.max(from.x, end.x) - west) / TILE));
      for (let k = first; k <= last; k++) for (let i = 0; i < columns[k]!.length; i += FACE) if (meets(maps, columns[k]!, i, from.x, from.y, from.z, along.x, along.y, along.z)) return true;
    }
  return false;
}
