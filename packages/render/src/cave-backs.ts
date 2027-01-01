import type { Geometry } from './bake/geometry.ts';

/**
 * The back of a cave's mouth. The game models a mouth as a hole in the cliff with a floor and two sides, and nothing behind:
 * the DS's camera looks down on the floor. A lower one (the angled camera, photo mode) looked through the hole at what lies
 * beyond the mountain, sea or grass. So a wall stands at the floor's far edge, in the floor's own shade there. It is as high as
 * the hole, which hides it from everywhere else.
 */

const MOUTH = /^(dun_)?dhole/;
/** A mouth's floor is two tiles each way and rises a unit to the back. */
const FLOOR = 32;
const RISE = 1;
const HEIGHT = 18;
const near = (a: number, b: number) => Math.abs(a - b) < 0.1;

/** A chunk's land with a back in each cave's mouth. `textures`: each geometry's. */
export function withCaveBacks(land: readonly Geometry[], textures: readonly (string | undefined)[]): Geometry[] {
  return land.map((geometry, i) => (MOUTH.test(textures[i] ?? '') ? backed(geometry) : geometry));
}

function backed(geometry: Geometry): Geometry {
  const p = geometry.position!.array;
  const at = (v: number) => [p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!] as const;
  /** The walls' corners: each a corner of the floor, raised by so much. */
  const corners: [vertex: number, up: number][] = [];
  for (let first = 0; first < p.length / 3; first += 3) {
    const triangle = [first, first + 1, first + 2];
    const spread = (axis: number) => Math.max(...triangle.map((v) => at(v)[axis]!)) - Math.min(...triangle.map((v) => at(v)[axis]!));
    if (!near(spread(0), FLOOR) || !near(spread(2), FLOOR) || !near(spread(1), RISE)) continue;
    const top = Math.max(...triangle.map((v) => at(v)[1]));
    const far = triangle.filter((v) => near(at(v)[1], top));
    // Of the floor's two triangles, the one that holds the whole far edge.
    if (far.length !== 2) continue;
    const [front] = triangle.filter((v) => !far.includes(v)).map(at);
    let [a, b] = far as [number, number];
    const [[ax, , az], [bx, , bz]] = [at(a), at(b)];
    // Its face to the front.
    if ((az - bz) * (front![0] - ax) + (bx - ax) * (front![2] - az) < 0) [a, b] = [b, a];
    corners.push([a, 0], [b, 0], [b, HEIGHT], [a, 0], [b, HEIGHT], [a, HEIGHT]);
  }
  if (!corners.length) return geometry;
  return Object.fromEntries(Object.entries(geometry).map(([name, { array, itemSize, normalized }]) => {
    const out = new (array.constructor as Float32ArrayConstructor)(array.length + corners.length * itemSize);
    out.set(array);
    corners.forEach(([v, up], n) => {
      for (let k = 0; k < itemSize; k++) out[array.length + n * itemSize + k] = array[v * itemSize + k]! + (name === 'position' && k === 1 ? up : 0);
    });
    return [name, { array: out, itemSize, normalized }];
  }));
}
