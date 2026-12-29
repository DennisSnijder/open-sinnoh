/**
 * Vertex data and matrices as plain arrays: what the map's worker (map-worker.ts) builds chunks with. No three.js here or in
 * what this folder's worker imports: it would be a second copy of it in the build. The arithmetic is three's own, operation for
 * operation, so that a chunk built here is bit for bit the one its classes make (bake.test.ts).
 */

export type Numbers = Float32Array | Int8Array | Uint8Array | Int16Array | Uint16Array | Uint32Array;
export interface Attribute {
  array: Numbers;
  itemSize: number;
  /** Whole numbers that stand for 0..1. */
  normalized: boolean;
}
/** A mesh's attributes by three's names (`position`, `normal`, `uv`, `color`, …); every three vertices are a triangle. */
export type Geometry = Record<string, Attribute>;
export type Vec3 = [number, number, number];
export type Quat = readonly [number, number, number, number];
/** Column by column, as three keeps them. */
export type Mat4 = readonly number[];

export const floats = (array: Float32Array, itemSize: number): Attribute => ({ array, itemSize, normalized: false });
export const countOf = (a: Attribute): number => a.array.length / a.itemSize;

/** An attribute's numbers as they are meant (0..1 where it is normalized). */
export function meant({ array, normalized }: Attribute): (i: number) => number {
  if (!normalized || array instanceof Float32Array) return (i) => array[i]!;
  const most = array instanceof Uint8Array ? 255 : array instanceof Uint16Array ? 65535 : array instanceof Int8Array ? 127 : 32767;
  return (i) => Math.max(array[i]! / most, -1);
}

export const IDENTITY: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16);
  for (let c = 0; c < 16; c += 4) for (let r = 0; r < 4; r++) out[c + r] = a[r]! * b[c]! + a[r + 4]! * b[c + 1]! + a[r + 8]! * b[c + 2]! + a[r + 12]! * b[c + 3]!;
  return out;
}

export function compose([px, py, pz]: readonly number[], [x, y, z, w]: readonly number[], [sx, sy, sz]: readonly number[]): Mat4 {
  const [x2, y2, z2] = [x! + x!, y! + y!, z! + z!];
  const [xx, xy, xz] = [x! * x2, x! * y2, x! * z2];
  const [yy, yz, zz] = [y! * y2, y! * z2, z! * z2];
  const [wx, wy, wz] = [w! * x2, w! * y2, w! * z2];
  return [(1 - (yy + zz)) * sx!, (xy + wz) * sx!, (xz - wy) * sx!, 0, (xy - wz) * sy!, (1 - (xx + zz)) * sy!, (yz + wx) * sy!, 0, (xz + wy) * sz!, (yz - wx) * sz!, (1 - (xx + yy)) * sz!, 0, px!, py!, pz!, 1];
}

/** A place, a turn and a scale. */
export type Pose = readonly [place: Vec3, turn: Quat, scale: Vec3];
/** The matrix three keeps of a matrix: taken apart into a pose, and put together again (Object3D.applyMatrix4). */
export const recompose = (m: Mat4): Mat4 => compose(...decompose(m));

export function decompose(m: Mat4): Pose {
  const place: Vec3 = [m[12]!, m[13]!, m[14]!];
  const det = m[0]! * (m[5]! * m[10]! - m[9]! * m[6]!) - m[4]! * (m[1]! * m[10]! - m[9]! * m[2]!) + m[8]! * (m[1]! * m[6]! - m[5]! * m[2]!);
  if (det === 0) return [place, [0, 0, 0, 1], [1, 1, 1]];
  const length = (i: number) => Math.sqrt(m[i]! * m[i]! + m[i + 1]! * m[i + 1]! + m[i + 2]! * m[i + 2]!);
  const [sx, sy, sz] = [det < 0 ? -length(0) : length(0), length(4), length(8)];
  const [ix, iy, iz] = [1 / sx, 1 / sy, 1 / sz];
  const [m11, m21, m31] = [m[0]! * ix, m[1]! * ix, m[2]! * ix];
  const [m12, m22, m32] = [m[4]! * iy, m[5]! * iy, m[6]! * iy];
  const [m13, m23, m33] = [m[8]! * iz, m[9]! * iz, m[10]! * iz];
  const trace = m11 + m22 + m33;
  let q: Quat;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    q = [(m32 - m23) * s, (m13 - m31) * s, (m21 - m12) * s, 0.25 / s];
  } else if (m11 > m22 && m11 > m33) {
    const s = 2 * Math.sqrt(1 + m11 - m22 - m33);
    q = [0.25 * s, (m12 + m21) / s, (m13 + m31) / s, (m32 - m23) / s];
  } else if (m22 > m33) {
    const s = 2 * Math.sqrt(1 + m22 - m11 - m33);
    q = [(m12 + m21) / s, 0.25 * s, (m23 + m32) / s, (m13 - m31) / s];
  } else {
    const s = 2 * Math.sqrt(1 + m33 - m11 - m22);
    q = [(m13 + m31) / s, (m23 + m32) / s, 0.25 * s, (m21 - m12) / s];
  }
  return [place, q, [sx, sy, sz]];
}

const DEG = Math.PI / 180;
/** The turn of degrees about x, then y, then z (three's Euler order XYZ). */
export function turned([x, y, z]: readonly number[]): Quat {
  const [c1, c2, c3] = [Math.cos((x! * DEG) / 2), Math.cos((y! * DEG) / 2), Math.cos((z! * DEG) / 2)];
  const [s1, s2, s3] = [Math.sin((x! * DEG) / 2), Math.sin((y! * DEG) / 2), Math.sin((z! * DEG) / 2)];
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3];
}

/** Positions moved by a matrix. */
export function movePositions(from: Numbers, m: Mat4): Float32Array {
  const out = new Float32Array(from.length);
  const [e0, e1, e2, e3, e4, e5, e6, e7, e8, e9, e10, e11, e12, e13, e14, e15] = m as number[];
  for (let i = 0; i < from.length; i += 3) {
    const x = from[i]!, y = from[i + 1]!, z = from[i + 2]!;
    const w = 1 / (e3! * x + e7! * y + e11! * z + e15!);
    out[i] = (e0! * x + e4! * y + e8! * z + e12!) * w;
    out[i + 1] = (e1! * x + e5! * y + e9! * z + e13!) * w;
    out[i + 2] = (e2! * x + e6! * y + e10! * z + e14!) * w;
  }
  return out;
}

/** Normals turned by a matrix (its inverse transpose). */
export function moveNormals(from: Numbers, m: Mat4): Float32Array {
  const [n11, n21, n31, n12, n22, n32, n13, n23, n33] = [m[0]!, m[1]!, m[2]!, m[4]!, m[5]!, m[6]!, m[8]!, m[9]!, m[10]!];
  const [t11, t12, t13] = [n33 * n22 - n32 * n23, n32 * n13 - n33 * n12, n23 * n12 - n22 * n13];
  const det = n11 * t11 + n21 * t12 + n31 * t13;
  const inverse = det === 0 ? 0 : 1 / det;
  // The inverse's columns, read as rows: transposed.
  const a = [t11 * inverse, (n31 * n23 - n33 * n21) * inverse, (n32 * n21 - n31 * n22) * inverse];
  const b = [t12 * inverse, (n33 * n11 - n31 * n13) * inverse, (n31 * n12 - n32 * n11) * inverse];
  const c = [t13 * inverse, (n21 * n13 - n23 * n11) * inverse, (n22 * n11 - n21 * n12) * inverse];
  return directions(from, 3, [a[0]!, b[0]!, c[0]!, a[1]!, b[1]!, c[1]!, a[2]!, b[2]!, c[2]!]);
}

/** Tangents (their fourth number is a sign) turned by a matrix. */
export const moveTangents = (from: Numbers, m: Mat4): Float32Array => directions(from, 4, [m[0]!, m[1]!, m[2]!, m[4]!, m[5]!, m[6]!, m[8]!, m[9]!, m[10]!]);

function directions(from: Numbers, itemSize: number, [e0, e1, e2, e3, e4, e5, e6, e7, e8]: readonly number[]): Float32Array {
  const out = Float32Array.from(from);
  for (let i = 0; i < from.length; i += itemSize) {
    const x = from[i]!, y = from[i + 1]!, z = from[i + 2]!;
    const nx = e0! * x + e3! * y + e6! * z, ny = e1! * x + e4! * y + e7! * z, nz = e2! * x + e5! * y + e8! * z;
    const scale = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
    out[i] = nx * scale;
    out[i + 1] = ny * scale;
    out[i + 2] = nz * scale;
  }
  return out;
}

/** A copy of a geometry, moved: positions, normals and tangents are new, what does not move is shared. */
export function moved(g: Geometry, m: Mat4): Geometry {
  const out: Geometry = { ...g, position: floats(movePositions(g.position!.array, m), 3) };
  if (g.normal) out.normal = floats(moveNormals(g.normal.array, m), 3);
  if (g.tangent) out.tangent = floats(moveTangents(g.tangent.array, m), 4);
  return out;
}

export type Sphere = [x: number, y: number, z: number, radius: number];
/** What three.js culls a mesh by: about the middle of the box round its positions. */
export function sphereOf(p: Numbers): Sphere {
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i]!, y = p[i + 1]!, z = p[i + 2]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  if (maxX < minX) return [0, 0, 0, 0];
  const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, cz = (minZ + maxZ) * 0.5;
  let most = 0;
  for (let i = 0; i < p.length; i += 3) {
    const dx = cx - p[i]!, dy = cy - p[i + 1]!, dz = cz - p[i + 2]!;
    most = Math.max(most, dx * dx + dy * dy + dz * dz);
  }
  return [cx, cy, cz, Math.sqrt(most)];
}
