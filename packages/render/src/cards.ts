import type { Geometry, Numbers, Vec3 } from './bake/geometry.ts';

/**
 * Texture cards: a map prop drawn as one flat quad leaning toward the camera (a parked bicycle, a pot, a
 * telescope), its art cut out by the texture's alpha. On the DS the camera only ever sees a card from about
 * where its artist did, so the art's lowest opaque row may float above the ground and still look grounded:
 * the DS camera's ray through that row meets the ground where the art seems to stand. The wider view, and the
 * camera following the player across it, look at a card from further aside, and the floating row slides over
 * the ground (parallax). `restCards` moves each card along the DS view direction until that row rests on the
 * map geometry: from the DS camera's direction it looks the same, and from any other the art stays put.
 */

/** Lean range of a card: neither a floor decal nor an upright wall plane (posters, doors, windows). */
const MIN_LEAN = Math.sin((10 * Math.PI) / 180);
const MAX_LEAN = Math.cos((10 * Math.PI) / 180);

const at = (p: Numbers, i: number): Vec3 => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** A triangle's normal, of length one. */
function facing(p: Numbers, corner: number): Vec3 {
  const a = at(p, corner);
  const [ux, uy, uz] = minus(at(p, corner + 1), a), [vx, vy, vz] = minus(at(p, corner + 2), a);
  const n: Vec3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  const scale = 1 / (Math.sqrt(dot(n, n)) || 1);
  return [n[0] * scale, n[1] * scale, n[2] * scale];
}

/** The middles of a card's top and bottom edges, and the texture's V there. */
export interface Card {
  top: Vec3;
  bottom: Vec3;
  vTop: number;
  vBottom: number;
}

/** A geometry (its triangles not indexed) as a texture card, or null when it is none: one planar quad, leaning, its texture V running down the card within one copy of the image. */
export function cardOf({ position, uv }: Geometry): Card | null {
  if (!position || !uv || position.array.length !== 18) return null;
  const p = position.array;
  const normal = facing(p, 0);
  if (Math.abs(dot(facing(p, 3), normal)) < 0.999 || Math.abs(dot(minus(at(p, 3), at(p, 0)), normal)) > 1e-3) return null;
  if (Math.abs(normal[1]) < MIN_LEAN || Math.abs(normal[1]) > MAX_LEAN) return null;
  const v = [0, 1, 2, 3, 4, 5].map((i) => uv.array[i * uv.itemSize + 1]!);
  const [vTop, vBottom] = [Math.min(...v), Math.max(...v)];
  if (vTop < 0 || vBottom > 1) return null;
  // The corners at the least and greatest V.
  const middle = (edge: number): Vec3 | null => {
    const corners = v.flatMap((x, i) => (x === edge ? [at(p, i)] : []));
    const half = (k: 0 | 1 | 2) => (Math.min(...corners.map((c) => c[k])) + Math.max(...corners.map((c) => c[k]))) * 0.5;
    return corners.length ? [half(0), half(1), half(2)] : null;
  };
  const top = middle(vTop), bottom = vTop === vBottom ? null : middle(vBottom);
  // V must run down the card, or its lowest row is not the art's base.
  return top && bottom && bottom[1] < top[1] ? { top, bottom, vTop, vBottom } : null;
}

/** The point where a card's art meets what it stands on: the middle of its lowest opaque row (`foot`: bake/texels.ts `footV`). */
export function cardFoot({ top, bottom, vTop, vBottom }: Card, foot: number): Vec3 {
  const t = (foot - vTop) / (vBottom - vTop);
  return [top[0] + (bottom[0] - top[0]) * t, top[1] + (bottom[1] - top[1]) * t, top[2] + (bottom[2] - top[2]) * t];
}

/**
 * Moves each card along `direction` (the DS camera's view direction) until its foot meets the nearest of
 * `ground`'s triangles (positions, not indexed), and returns the feet where they now rest. A card whose foot meets nothing
 * keeps its placement and is returned in `unrested`.
 */
export function restCards(cards: readonly { positions: Numbers; foot: Vec3 }[], ground: readonly Numbers[], direction: Vec3): { rested: Vec3[]; unrested: Vec3[] } {
  const rested: Vec3[] = [], unrested: Vec3[] = [];
  for (const { positions, foot } of cards) {
    const nearest = Math.min(...ground.map((p) => nearestHit(p, foot, direction)));
    if (nearest === Infinity) {
      unrested.push(foot);
      continue;
    }
    const move: Vec3 = [direction[0] * nearest, direction[1] * nearest, direction[2] * nearest];
    for (let i = 0; i < positions.length; i++) positions[i] = positions[i]! + move[i % 3]!;
    rested.push([foot[0] + move[0], foot[1] + move[1], foot[2] + move[2]]);
  }
  return { rested, unrested };
}

/** How far along a ray (its direction of length one) the nearest triangle is, seen from either side; Infinity for none. The ray and triangle test is three's (watertight: Woop, Benthin, Wald, JCGT 2013). */
function nearestHit(p: Numbers, [ox, oy, oz]: Vec3, direction: Vec3): number {
  const [adx, ady, adz] = direction.map(Math.abs) as Vec3;
  const kz = adx >= ady && adx >= adz ? 0 : ady >= adz ? 1 : 2;
  const [kx, ky] = direction[kz] >= 0 ? [(kz + 1) % 3, (kz + 2) % 3] : [(kz + 2) % 3, (kz + 1) % 3];
  const o = [ox, oy, oz];
  const [okx, oky, okz] = [o[kx!]!, o[ky!]!, o[kz]!];
  const sx = direction[kx as 0]! / direction[kz], sy = direction[ky as 0]! / direction[kz], sz = 1 / direction[kz];
  let nearest = Infinity;
  for (let i = 0; i < p.length; i += 9) {
    const az = p[i + kz]! - okz, bz = p[i + 3 + kz]! - okz, cz = p[i + 6 + kz]! - okz;
    const ax = p[i + kx!]! - okx - sx * az, ay = p[i + ky!]! - oky - sy * az;
    const bx = p[i + 3 + kx!]! - okx - sx * bz, by = p[i + 3 + ky!]! - oky - sy * bz;
    const cx = p[i + 6 + kx!]! - okx - sx * cz, cy = p[i + 6 + ky!]! - oky - sy * cz;
    const u = cx * by - cy * bx, v = ax * cy - ay * cx, w = bx * ay - by * ax;
    if ((u < 0 || v < 0 || w < 0) && (u > 0 || v > 0 || w > 0)) continue;
    const det = u + v + w;
    if (det === 0) continue;
    const t = (sz * (u * az + v * bz + w * cz)) / det;
    if (t >= 0) nearest = Math.min(nearest, t);
  }
  return nearest;
}
