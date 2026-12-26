import * as THREE from 'three';

/**
 * Walls under a chunk's edges. Neighbouring chunks do not always meet at one height: the filler land round Sinnoh stands
 * up to 128 units over a route's edge, or under it, with nothing between. The DS camera seldom looks there; a tall or
 * wide view, or a lower camera, saw through the gap. So the land folds down at its edge: the edge's own texture runs on
 * down the wall, out of sight behind the neighbour's land wherever the two do meet.
 */

/** Half a chunk: where its edges are, in its own coordinates. */
const EDGE = 256;
/** How far down a wall goes (world units): past the largest step between two chunks. */
const DEPTH = 320;
/** The wall stands so far inside the edge, behind a cliff the neighbour has drawn on it. */
const INSET = 0.25;
/** A wall out of the light, over the ground's colour (land without lights; the lights shade the rest by its normal). */
const SHADE = 0.6;
/** The edge is looked at in pieces so long: a cliff's steps are a few units wide. */
const PIECE = 2;
const PIECES = (2 * EDGE) / PIECE;

/** The sides the camera can see a wall on: it looks north. */
export type Side = 'south' | 'east' | 'west';
/** Out of the chunk, and to the right along the edge as seen from outside. */
const SIDES: Record<Side, { out: readonly [x: number, z: number]; right: readonly [x: number, z: number] }> = {
  south: { out: [0, 1], right: [1, 0] },
  east: { out: [1, 0], right: [0, -1] },
  west: { out: [-1, 0], right: [0, 1] },
};

/** A piece of the land's edge: the triangle it is on, and its ends as shares of that triangle's side `from`..`to`. */
interface Piece {
  geometry: number;
  corner: number;
  from: number;
  to: number;
  start: number;
  end: number;
  /** Its lower end. */
  low: number;
}

/**
 * The land with its walls: `land` is a chunk's own model (not indexed, in the chunk's coordinates), `sides` those with a
 * neighbour. Where land lies over land (a bridge), the wall hangs from the lowest. A side that see-through land
 * (`clear`) crosses with nothing under it has none: every wall there would show through the water (the ponds round the
 * lakefronts, which the DS draws over black).
 */
export function withSkirts(land: readonly THREE.BufferGeometry[], sides: readonly Side[], clear: readonly boolean[] = []): THREE.BufferGeometry[] {
  const walls: number[][][][] = land.map(() => []);
  for (const side of sides) {
    const { out, right } = SIDES[side];
    const lowest: (Piece | undefined)[] = [];
    land.forEach((geometry, g) => {
      const p = geometry.attributes.position!;
      const onEdge = (i: number) => Math.abs(p.getX(i) * out[0] + p.getZ(i) * out[1] - EDGE) < 0.5;
      const along = (i: number) => p.getX(i) * right[0] + p.getZ(i) * right[1];
      for (let corner = 0; corner < p.count; corner += 3)
        for (const [a, b] of [[0, 1], [1, 2], [2, 0]] as const) {
          let [from, to] = [corner + a, corner + b];
          if (!onEdge(from) || !onEdge(to)) continue;
          if (along(from) > along(to)) [from, to] = [to, from];
          const [start, length] = [along(from), along(to) - along(from)];
          if (length < 1) continue;
          const y = (t: number) => p.getY(from) + (p.getY(to) - p.getY(from)) * t;
          for (let k = Math.max(0, Math.floor((start + EDGE) / PIECE)); k < PIECES && k * PIECE - EDGE < start + length; k++) {
            const [t0, t1] = [Math.max(0, (k * PIECE - EDGE - start) / length), Math.min(1, ((k + 1) * PIECE - EDGE - start) / length)];
            const low = Math.min(y(t0), y(t1));
            const before = lowest[k];
            if (before && (clear[g] || (!clear[before.geometry] && before.low <= low + 0.5))) continue;
            lowest[k] = { geometry: g, corner, from, to, start: t0, end: t1, low };
          }
        }
    });
    if (lowest.some((piece) => piece && clear[piece.geometry])) continue;
    // A wall as long as one side of a triangle goes along the edge.
    let wall: Piece | null = null;
    for (let k = 0; k <= PIECES; k++) {
      const piece = lowest[k];
      if (wall && piece?.geometry === wall.geometry && piece.from === wall.from && piece.to === wall.to) {
        wall.end = piece.end;
        continue;
      }
      if (wall) walls[wall.geometry]!.push(...wallOf(land[wall.geometry]!, wall, side));
      wall = piece ? { ...piece } : null;
    }
  }
  return land.map((geometry, g) => {
    const added = walls[g]!;
    if (!added.length) return geometry;
    const out = new THREE.BufferGeometry();
    Object.entries(geometry.attributes).forEach(([name, from], n) => {
      const { count, itemSize } = from;
      const all = new Float32Array((count + added.length) * itemSize);
      for (let i = 0; i < count; i++) for (let k = 0; k < itemSize; k++) all[i * itemSize + k] = from.getComponent(i, k);
      added.forEach((vertex, i) => all.set(vertex[n]!, (count + i) * itemSize));
      out.setAttribute(name, new THREE.BufferAttribute(all, itemSize));
    });
    geometry.dispose();
    return out;
  });
}

/** The six corners of a wall, each with its values in the geometry's attributes (in their order). */
function wallOf(geometry: THREE.BufferGeometry, { corner, from, to, start, end }: Piece, side: Side): number[][][] {
  const { out } = SIDES[side];
  const { position, uv } = geometry.attributes;
  // The texture's way out of the chunk, on the ground: the wall is the ground folded down, so it takes that way down.
  const down = [0, 0];
  if (uv) {
    const [a, b, c] = [corner, corner + 1, corner + 2] as const;
    const [ax, az] = [position!.getX(b) - position!.getX(a), position!.getZ(b) - position!.getZ(a)];
    const [bx, bz] = [position!.getX(c) - position!.getX(a), position!.getZ(c) - position!.getZ(a)];
    const area = ax * bz - bx * az;
    // Not from an upright face: its texture runs along the wall alone.
    if (Math.abs(area) > 1) for (const k of [0, 1]) {
      const [du, dv] = [uv.getComponent(b, k) - uv.getComponent(a, k), uv.getComponent(c, k) - uv.getComponent(a, k)];
      down[k] = (out[0] * (du * bz - dv * az) + out[1] * (dv * ax - du * bx)) / area;
    }
  }
  const at = (t: number, depth: number) => Object.entries(geometry.attributes).map(([name, attribute]) => {
    if (name === 'normal') return [out[0], 0, out[1]];
    const v = Array.from({ length: attribute.itemSize }, (_, k) => attribute.getComponent(from, k) + (attribute.getComponent(to, k) - attribute.getComponent(from, k)) * t);
    if (name === 'position') return [v[0]! - out[0] * INSET, v[1]! - depth, v[2]! - out[1] * INSET];
    if (name === 'uv') return v.map((x, k) => x + down[k]! * depth);
    if (name === 'color') return v.map((x, k) => (k < 3 ? x * SHADE : x));
    return v;
  });
  const [topLeft, topRight, bottomLeft, bottomRight] = [at(start, 0), at(end, 0), at(start, DEPTH), at(end, DEPTH)];
  return [bottomLeft, bottomRight, topRight, bottomLeft, topRight, topLeft];
}
