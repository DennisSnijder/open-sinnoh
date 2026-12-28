import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { keepInBounds, shiftInto } from './camera-bounds.ts';
import { fogDensity, linearFogDepth, topDepth } from './composite.ts';

describe('Zone.cameraBounds', () => {
  it('a span moves inside the bounds by the least, or onto their middle when it is wider', () => {
    expect(shiftInto(10, 20, 0, 100)).toBe(0);
    expect(shiftInto(-5, 20, 0, 100)).toBe(5);
    expect(shiftInto(90, 110, 0, 100)).toBe(-10);
    expect(shiftInto(-30, 130, 0, 100)).toBe(0);
    expect(shiftInto(-40, 130, 0, 100)).toBe(5);
    expect(shiftInto(-40, 130, 0, 100, true)).toBe(-30);
  });

  /** The DS default camera (CAMERA_TYPE_DEFAULT's numbers) looking at `aim`, at a 16:9 view. */
  const camera = (aim: THREE.Vector3) => {
    const c = new THREE.PerspectiveCamera(16.18, 16 / 9, 150, 900);
    const pitch = (-59.05 * Math.PI) / 180;
    c.position.set(aim.x, aim.y - Math.sin(pitch) * 667, aim.z + Math.cos(pitch) * 667);
    c.lookAt(aim);
    c.updateProjectionMatrix();
    return c;
  };
  /** The ground the camera shows at `aim`'s height, in tiles: [minX, maxX, minZ, maxZ]. */
  const footprint = (c: THREE.Camera, y: number) => {
    c.updateMatrixWorld();
    const xs: number[] = [];
    const zs: number[] = [];
    for (const [x, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const near = new THREE.Vector3(x, v, -1).unproject(c);
      const far = new THREE.Vector3(x, v, 1).unproject(c);
      const g = near.lerp(far, (near.y - y) / (near.y - far.y));
      xs.push(g.x / 16);
      zs.push(g.z / 16);
    }
    return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)] as const;
  };

  it('the view of a player in a corner of a small room moves until it shows only the room', () => {
    const room = { x: 0, z: 0, width: 24, height: 24 };
    // The player beside the room's west wall, near its south end.
    const aim = new THREE.Vector3(2.5 * 16, 0, 20.5 * 16);
    keepInBounds(camera(aim), aim, room);
    const [minX, maxX, minZ, maxZ] = footprint(camera(aim), 0);
    expect(minX).toBeCloseTo(0, 6);
    expect(maxX).toBeLessThan(24);
    expect(minZ).toBeGreaterThan(0);
    expect(maxZ).toBeCloseTo(24, 6);
  });

  it('a view in the middle of the room stays where it is; a room narrower than the view is centred, a shallower one keeps its near edge', () => {
    const aim = new THREE.Vector3(12 * 16, 0, 12 * 16);
    keepInBounds(camera(aim), aim, { x: 0, z: 0, width: 24, height: 24 });
    expect([aim.x, aim.z]).toEqual([12 * 16, 12 * 16]);
    const narrow = new THREE.Vector3(3 * 16, 0, 12 * 16);
    keepInBounds(camera(narrow), narrow, { x: 0, z: 0, width: 8, height: 24 });
    const [minX, maxX] = footprint(camera(narrow), 0);
    expect((minX + maxX) / 2).toBeCloseTo(4, 6);
    const shallow = new THREE.Vector3(12 * 16, 0, 2 * 16);
    keepInBounds(camera(shallow), shallow, { x: 0, z: 0, width: 24, height: 6 });
    expect(footprint(camera(shallow), 0)[3]).toBeCloseTo(6, 6);
  });
});

describe('Zone.fogCamera', () => {
  // The weather's fog (OVERWORLD_WEATHER_FOG's numbers): its ramp sits just before the default camera's target.
  const fog = { slope: 6, offset: 30037, color: [1, 1, 1] as [number, number, number], alpha: 31, densities: Array.from({ length: 32 }, (_, i) => i * 4) };
  /** The window depth (0..1) of a view distance under a camera's planes. */
  const window = (z: number, near: number, far: number) => (far * (z - near)) / (z * (far - near));

  it("a fog that starts past the top of the DS's picture stays out of a taller one, and low land keeps the DS's", () => {
    // CLEAR_8's numbers.
    const haze = { ...fog, slope: 5, offset: 31247 };
    const [distance, near, far, down, half] = [666.92, 150, 900, 59.05, 8.09].map((v, i) => (i < 3 ? v : Math.tan((v * Math.PI) / 180))) as [number, number, number, number, number];
    const above = { tall: 2, half, down };
    /** The fog on land `low` world units under the player's in a row of the picture; -1 to 1. */
    const at = (row: number, low: number, more = {}) => {
      const eye = (distance * down) / Math.hypot(1, down);
      const z = ((eye + low) * Math.hypot(1, down)) / (down - row * above.tall * half);
      return fogDensity(Math.round(linearFogDepth(window(z, near, 4000), { near, far: 4000, dsNear: near, dsFar: far, shift: 0, ...more }, row) * 32767), haze);
    };
    expect(at(0.5, 0)).toBe(0);
    expect(at(1, 0)).toBeGreaterThan(40);
    for (const row of [0.6, 0.8, 1]) {
      expect(at(row, 0, { above })).toBe(0);
      expect(at(row, 0, { reach: topDepth(distance, -59.05, 16.18) })).toBe(0);
    }
    // The sea under the League's cliffs: hazed in the DS's own rows, and no more above them.
    expect(at(0.4, 100, { above })).toBeCloseTo(at(0.4, 100), 6);
    expect(at(0.5, 100)).toBeGreaterThan(20);
    for (const row of [0.6, 1]) expect(at(row, 100, { above })).toBeCloseTo(at(0.5, 100), 0);
  });

  it("measured against the default camera, the zoomed-in camera's field has the default camera's fog at the same distance from the player", () => {
    const zoomed = { distance: 515.46, near: 150, far: 900 };
    const standard = { distance: 666.92, near: 150, far: 900 };
    const l = { near: zoomed.near, far: zoomed.far, dsNear: standard.near, dsFar: standard.far, shift: standard.distance - zoomed.distance };
    for (const ahead of [-100, -30, 0, 20, 60]) {
      const drawn = window(zoomed.distance + ahead, zoomed.near, zoomed.far);
      const asDefault = fogDensity(Math.round(window(standard.distance + ahead, standard.near, standard.far) * 32767), fog);
      expect(fogDensity(Math.round(linearFogDepth(drawn, l) * 32767), fog)).toBeCloseTo(asDefault, 0);
    }
    // By its own depth the zoomed-in camera's player stands in no fog at all; the default camera's, in thick fog.
    expect(fogDensity(Math.round(window(zoomed.distance, 150, 900) * 32767), fog)).toBe(0);
    expect(fogDensity(Math.round(linearFogDepth(window(zoomed.distance, 150, 900), l) * 32767), fog)).toBeGreaterThan(100);
  });
});
