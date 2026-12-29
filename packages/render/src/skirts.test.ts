import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Geometry, Numbers } from './bake/geometry.ts';
import { withSkirts as skirted } from './skirts.ts';

const plain = (g: THREE.BufferGeometry): Geometry => Object.fromEntries(Object.entries(g.attributes).map(([name, a]) => [name, { array: a.array as Numbers, itemSize: a.itemSize, normalized: a.normalized }]));
function withSkirts(land: THREE.BufferGeometry[], ...rest: [Parameters<typeof skirted>[1], ...boolean[][]]): THREE.BufferGeometry[] {
  return skirted(land.map(plain), ...rest).map((g) => {
    const out = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(g)) out.setAttribute(name, new THREE.BufferAttribute(a.array, a.itemSize, a.normalized));
    return out;
  });
}

/** A chunk's ground at `y`, its texture once per 64 units, optionally with vertex colours. */
function ground(y: number, color?: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(512, 512).rotateX(-Math.PI / 2).translate(0, y, 0).toNonIndexed();
  const { position, uv } = g.attributes;
  for (let i = 0; i < position!.count; i++) uv!.setXY(i, position!.getX(i) / 64, position!.getZ(i) / 64);
  if (color !== undefined) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(position!.count * 3).fill(color), 3));
  return g;
}
/** The vertices `withSkirts` added to a ground of six. */
const added = (g: THREE.BufferGeometry) => Array.from({ length: g.attributes.position!.count - 6 }, (_, i) => new THREE.Vector3().fromBufferAttribute(g.attributes.position as THREE.BufferAttribute, i + 6));
const hit = (g: THREE.BufferGeometry, from: THREE.Vector3, along: THREE.Vector3) => new THREE.Raycaster(from, along.normalize()).intersectObject(new THREE.Mesh(g, new THREE.MeshBasicMaterial()))[0];

describe("walls under a chunk's edges", () => {
  it('fold the land down on the sides asked for, seen from outside', () => {
    const [g] = withSkirts([ground(128)], ['south', 'east', 'west']);
    for (const [x, z] of [[0, 1], [1, 0], [-1, 0]] as const) {
      const wall = hit(g!, new THREE.Vector3(x * 400 + z * 100, 40, z * 400 + x * 100), new THREE.Vector3(-x, 0, -z));
      expect(wall?.distance).toBeCloseTo(144.25, 3);
      expect(wall!.normal!.toArray().map((v) => Math.round(v) + 0)).toEqual([x, 0, z]);
    }
    expect(hit(g!, new THREE.Vector3(0, 40, -400), new THREE.Vector3(0, 0, 1))).toBeUndefined();
    expect(withSkirts([ground(0)], [])[0]!.attributes.position!.count).toBe(6);
  });

  it("carry the ground's own texture on down, darker", () => {
    const [g] = withSkirts([ground(0, 0.5)], ['south']);
    const { position, uv, color } = g!.attributes;
    for (let i = 6; i < position!.count; i++) {
      expect(uv!.getX(i)).toBeCloseTo(position!.getX(i) / 64, 5);
      expect(uv!.getY(i)).toBeCloseTo((256 - position!.getY(i)) / 64, 5);
      expect(color!.getX(i)).toBeCloseTo(0.3, 5);
    }
  });

  it('hang from the lowest land on the edge: under a bridge, not across the way below it', () => {
    const [bridge, way] = withSkirts([ground(96), ground(0)], ['south']);
    expect(bridge!.attributes.position!.count).toBe(6);
    expect(Math.max(...added(way!).map((v) => v.y))).toBeCloseTo(0, 6);
  });

  it('hang from the bed of a pond; a pond without one leaves its side bare', () => {
    const [water, bed] = withSkirts([ground(16), ground(0)], ['east'], [true, false]);
    expect(water!.attributes.position!.count).toBe(6);
    expect(added(bed!).length).toBeGreaterThan(0);
    // The ground beside the pond ends before the edge's middle: its wall would show through the water.
    const beside = ground(16).scale(1, 1, 0.25).translate(0, 0, -192);
    for (const g of withSkirts([ground(16), beside], ['east'], [true, false])) expect(g.attributes.position!.count).toBe(6);
  });

  it('follow a slope along the edge', () => {
    const slope = ground(0);
    const p = slope.attributes.position!;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getX(i) / 4);
    const [g] = withSkirts([slope], ['south']);
    for (const x of [-200, 0, 100]) {
      expect(hit(g!, new THREE.Vector3(x, x / 4 - 2, 400), new THREE.Vector3(0, 0, -1))?.distance).toBeCloseTo(144.25, 2);
      expect(hit(g!, new THREE.Vector3(x, x / 4 + 2, 400), new THREE.Vector3(0, 0, -1))?.distance ?? 999).toBeGreaterThan(145);
    }
  });
});
