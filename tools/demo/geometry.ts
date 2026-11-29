/**
 * Mesh building for the demo pack's models (original shapes): quads, boxes, prisms, cones and gable roofs with flat
 * normals, so the land can be lit by the area's light (day, evening and night). UVs are in tiles (16 world units)
 * unless a caller scales them, so the 16×16 and 32×32 textures repeat once or twice per tile.
 */
export type Vec3 = [number, number, number];

export interface Mesh {
  positions: number[];
  uvs: number[];
  normals: number[];
}

export const mesh = (): Mesh => ({ positions: [], uvs: [], normals: [] });

function normalOf(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n: Vec3 = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
  const l = Math.hypot(...n) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
}

/** A triangle, counter-clockwise seen from its front. */
export function tri(m: Mesh, a: Vec3, b: Vec3, c: Vec3, uv: [number, number][]): void {
  const n = normalOf(a, b, c);
  for (const [i, p] of [a, b, c].entries()) {
    m.positions.push(...p);
    m.uvs.push(...uv[i]!);
    m.normals.push(...n);
  }
}

/** A quad a-b-c-d, counter-clockwise seen from its front. */
export function quad(m: Mesh, a: Vec3, b: Vec3, c: Vec3, d: Vec3, uv: [number, number][] = [[0, 1], [1, 1], [1, 0], [0, 0]]): void {
  tri(m, a, b, c, [uv[0]!, uv[1]!, uv[2]!]);
  tri(m, a, c, d, [uv[0]!, uv[2]!, uv[3]!]);
}

/** A flat rectangle facing up at height y; its texture repeats `scale` times per tile. */
export function floor(m: Mesh, x0: number, z0: number, x1: number, z1: number, y: number, scale = 1 / 16): void {
  quad(m, [x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0], [[x0 * scale, z0 * scale], [x0 * scale, z1 * scale], [x1 * scale, z1 * scale], [x1 * scale, z0 * scale]]);
}

export type Face = 'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz';

/** An axis-aligned box; side textures repeat per 16 units across and up (`scale`), the top per tile. */
export function box(m: Mesh, min: Vec3, max: Vec3, faces: Face[] = ['px', 'nx', 'py', 'pz', 'nz'], scale = 1 / 16): void {
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  const side = (a: number, b: number): [number, number][] => [[a * scale, -y0 * scale], [b * scale, -y0 * scale], [b * scale, -y1 * scale], [a * scale, -y1 * scale]];
  for (const f of faces) {
    if (f === 'py') floor(m, x0, z0, x1, z1, y1, scale);
    if (f === 'ny') quad(m, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    if (f === 'pz') quad(m, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], side(x0, x1));
    if (f === 'nz') quad(m, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], side(x1, x0));
    if (f === 'px') quad(m, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], side(z1, z0));
    if (f === 'nx') quad(m, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], side(z0, z1));
  }
}

/**
 * A frustum around a vertical axis: `sides` faces from radius r0 at y0 to r1 at y1 (r1 0: a cone), its top capped
 * when r1 > 0. `turn` rotates it (radians) so neighbours do not line up.
 */
export function prism(m: Mesh, cx: number, cz: number, y0: number, y1: number, r0: number, r1: number, sides: number, turn = 0, cap = true): void {
  const at = (r: number, i: number, y: number): Vec3 => {
    const a = turn + (i / sides) * Math.PI * 2;
    return [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
  };
  const h = (y1 - y0) / 16;
  for (let i = 0; i < sides; i++) {
    const u0 = i / sides;
    const u1 = (i + 1) / sides;
    if (r1 > 0) quad(m, at(r0, i + 1, y0), at(r0, i, y0), at(r1, i, y1), at(r1, i + 1, y1), [[u1, h], [u0, h], [u0, 0], [u1, 0]]);
    else tri(m, at(r0, i + 1, y0), at(r0, i, y0), [cx, y1, cz], [[u1, h], [u0, h], [(u0 + u1) / 2, 0]]);
  }
  if (r1 > 0 && cap) for (let i = 1; i < sides - 1; i++) tri(m, at(r1, 0, y1), at(r1, i + 1, y1), at(r1, i, y1), [[0.5, 0], [0.5, 1], [1, 0.5]]);
}

/**
 * A gable roof over x0..x1 × z0..z1 (eaves at yEave, ridge at yRidge, `over` units of overhang), its ridge running
 * along x: two slopes (`roof` mesh) and the two gable ends (`gable` mesh, the wall's material).
 */
export function gableRoof(roof: Mesh, gable: Mesh, x0: number, z0: number, x1: number, z1: number, yEave: number, yRidge: number, over: number): void {
  const zm = (z0 + z1) / 2;
  const [a0, a1] = [x0 - over, x1 + over];
  const [b0, b1] = [z0 - over, z1 + over];
  const drop = ((yRidge - yEave) * over) / (zm - z0);
  const len = Math.hypot(zm - b0, yRidge - (yEave - drop)) / 16;
  const w = (a1 - a0) / 16;
  // south slope (toward +z) and north slope
  quad(roof, [a0, yEave - drop, b1], [a1, yEave - drop, b1], [a1, yRidge, zm], [a0, yRidge, zm], [[0, len], [w, len], [w, 0], [0, 0]]);
  quad(roof, [a1, yEave - drop, b0], [a0, yEave - drop, b0], [a0, yRidge, zm], [a1, yRidge, zm], [[0, len], [w, len], [w, 0], [0, 0]]);
  // the slopes' undersides at the overhang, so the eaves read from below too
  quad(roof, [a0, yEave - drop - 1, b1], [a0, yRidge - 1, zm], [a1, yRidge - 1, zm], [a1, yEave - drop - 1, b1]);
  quad(roof, [a1, yEave - drop - 1, b0], [a1, yRidge - 1, zm], [a0, yRidge - 1, zm], [a0, yEave - drop - 1, b0]);
  const g = (yRidge - yEave) / 16;
  tri(gable, [x1, yEave, z1], [x1, yEave, z0], [x1, yRidge, zm], [[0, g], [(z1 - z0) / 16, g], [(z1 - z0) / 32, 0]]);
  tri(gable, [x0, yEave, z0], [x0, yEave, z1], [x0, yRidge, zm], [[0, g], [(z1 - z0) / 16, g], [(z1 - z0) / 32, 0]]);
}

/** Several meshes as one. */
export function join(...ms: Mesh[]): Mesh {
  return { positions: ms.flatMap((x) => x.positions), uvs: ms.flatMap((x) => x.uvs), normals: ms.flatMap((x) => x.normals) };
}
