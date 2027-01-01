import { expect, test } from 'vitest';
import { floats, type Geometry } from './bake/geometry.ts';
import { withCaveBacks } from './cave-backs.ts';

/** A mouth's floor, its front where `turn` puts it, and a side that is no floor. */
function mouth(turn: (x: number, z: number) => [number, number]): Geometry {
  const point = (x: number, y: number, z: number) => { const [tx, tz] = turn(x, z); return [tx, y, tz]; };
  const [farLeft, farRight, left, right] = [point(-16, 1, -16), point(16, 1, -16), point(-16, 0, 16), point(16, 0, 16)];
  const side = [left, farLeft, point(-16, 15, -16)];
  return { position: floats(new Float32Array([farLeft, left, right, farLeft, right, farRight, ...side].flat()), 3), uv: floats(new Float32Array([0, 1, 2, 0, 2, 3, 1, 0, 4].flatMap((n) => [n, n])), 2) };
}

test.each([
  ['south', (x: number, z: number) => [x, z]],
  ['east', (x: number, z: number) => [z, -x]],
  ['north', (x: number, z: number) => [-x, -z]],
] as [string, (x: number, z: number) => [number, number]][])('a cave mouth that opens %s has a back, its face to the front', (_, turn) => {
  const floor = mouth(turn);
  const [out] = withCaveBacks([floor], ['dhole']);
  const before = floor.position!.array.length;
  const wall = [...out!.position!.array.slice(before)];
  expect(wall).toHaveLength(18);
  expect([...new Set(wall.filter((_, i) => i % 3 === 1))]).toEqual([1, 19]);
  const [a, b, c] = [0, 3, 6].map((i) => wall.slice(i, i + 3)) as [number[], number[], number[]];
  const [u, v] = [[0, 1, 2].map((k) => b[k]! - a[k]!), [0, 1, 2].map((k) => c[k]! - a[k]!)] as [number[], number[]];
  const normal = [u[1]! * v[2]! - u[2]! * v[1]!, u[0]! * v[1]! - u[1]! * v[0]!] as const;
  const [fx, fz] = turn(0, 1);
  expect(normal[0] * fx + normal[1] * fz).toBeGreaterThan(0);
  // The floor's shade at its far edge.
  expect(new Set(out!.uv!.array.slice(floor.uv!.array.length))).toEqual(new Set([0, 3]));
});

test('other land stays the very same', () => {
  const floor = mouth((x, z) => [x, z]);
  expect(withCaveBacks([floor, floor], ['criffp', undefined])).toEqual([floor, floor]);
  expect(withCaveBacks([floor], ['criffp'])[0]).toBe(floor);
});
