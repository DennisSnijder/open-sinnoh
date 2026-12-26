import { describe, expect, it } from 'vitest';
import type { Camera, Zone } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { BLEND_CAMERA_ID, CameraRegions } from './camera-regions.ts';

const cam = (id: string, distance: number, angle: [number, number, number], fovY: number): Camera => ({ id: id as Id, distance, angle, projection: 'perspective', fovY, near: 150, far: 900 });
const BASE = cam('t:BASE', 500, [-55, 0, 0], 20);
const LOW = cam('t:LOW', 400, [-35, 350, 0], 24);
const WIDE = cam('t:WIDE', 600, [-60, 20, 0], 16);
const cameras = new Map<Id, Camera>([BASE, LOW, WIDE].map((c) => [c.id, c]));

const zone = (id: string, regions: Zone['cameraRegions']) => ({ id: id as Id, camera: BASE.id, cameraRegions: regions }) as Zone;
// LOW over x 10..11, z 14..15 (blend 20); WIDE over x 10..14, z 14 (blend 10): (10,14) and (11,14) are in both.
const VALLEY = zone('t:VALLEY', [
  { x: 10, z: 14, width: 2, height: 2, camera: LOW.id, blend: 20 },
  { x: 10, z: 14, width: 5, height: 1, camera: WIDE.id, blend: 10 },
]);

describe('camera regions', () => {
  it('outside every region: the zone camera', () => {
    const r = new CameraRegions();
    expect(r.camera(VALLEY, cameras, { x: 9, z: 14 }, 0, 0)).toBe(BASE);
    expect(r.camera(VALLEY, cameras, { x: 12, z: 15 }, 5, 0)).toBe(BASE);
    expect(r.blending).toBe(false);
    expect(r.camera(zone('t:PLAIN', undefined), cameras, { x: 10, z: 14 }, 6, 0)).toBe(BASE);
  });

  it("entering blends to the region's camera over its ticks (angles the short way, frame alphas between ticks)", () => {
    const r = new CameraRegions();
    r.camera(VALLEY, cameras, { x: 9, z: 15 }, 100, 0);
    const at = (now: number) => r.camera(VALLEY, cameras, { x: 10, z: 15 }, now, 0);
    expect(at(110)).toBe(BASE);
    expect(r.blending).toBe(true);
    const half = at(120);
    expect(half).toEqual({ id: BLEND_CAMERA_ID, distance: 450, angle: [-45, -5, 0], projection: 'perspective', fovY: 22, near: 150, far: 900 });
    expect(at(125.5).distance).toBeCloseTo(422.5);
    expect(at(130)).toBe(LOW);
    expect(r.blending).toBe(false);
    expect(at(200)).toBe(LOW);
  });

  it("leaving blends back over the left region's ticks, from wherever the camera is", () => {
    const r = new CameraRegions();
    r.camera(VALLEY, cameras, { x: 11, z: 15 }, 0, 0);
    expect(r.camera(VALLEY, cameras, { x: 11, z: 15 }, 1, 0)).toBe(LOW);
    r.camera(VALLEY, cameras, { x: 12, z: 15 }, 10, 0);
    expect(r.camera(VALLEY, cameras, { x: 12, z: 15 }, 20, 0).distance).toBe(450);
    expect(r.camera(VALLEY, cameras, { x: 12, z: 15 }, 30, 0)).toBe(BASE);
    // Back in after 5 of the 20 ticks out: from that camera, not from the zone's.
    r.camera(VALLEY, cameras, { x: 11, z: 15 }, 40, 0);
    r.camera(VALLEY, cameras, { x: 12, z: 15 }, 45, 0);
    expect(r.camera(VALLEY, cameras, { x: 12, z: 15 }, 45, 0).distance).toBe(475);
    expect(r.camera(VALLEY, cameras, { x: 12, z: 15 }, 55, 0).distance).toBe(487.5);
  });

  it('says how far the camera is a region\'s', () => {
    const r = new CameraRegions();
    const at = (x: number, now: number) => (r.camera(VALLEY, cameras, { x, z: 15 }, now, 0), r.share);
    expect(at(9, 0)).toBe(0);
    expect(at(10, 1)).toBe(0);
    expect(at(10, 11)).toBe(0.5);
    // Out again halfway in.
    expect(at(12, 11)).toBe(0.5);
    expect(at(12, 21)).toBe(0.25);
    expect(at(12, 31)).toBe(0);
    // Loaded in a region: its own at once.
    expect([r.camera(VALLEY, cameras, { x: 10, z: 15 }, 40, 1), r.share]).toEqual([LOW, 1]);
  });

  it('the first region holding the player wins', () => {
    const r = new CameraRegions();
    expect(r.camera(VALLEY, cameras, { x: 10, z: 14 }, 0, 0)).toBe(LOW);
    expect(r.camera(VALLEY, cameras, { x: 13, z: 14 }, 1, 0)).toBe(LOW);
    // 350° to 20° the short way: through 0°, at 365° (5°) halfway.
    expect(r.camera(VALLEY, cameras, { x: 13, z: 14 }, 6, 0).angle[1] % 360).toBeCloseTo(5);
    expect(r.camera(VALLEY, cameras, { x: 13, z: 14 }, 11, 0)).toBe(WIDE);
  });

  it('a new zone or map load starts at its camera for the player tile, with no blend', () => {
    const r = new CameraRegions();
    r.camera(VALLEY, cameras, { x: 9, z: 15 }, 0, 0);
    r.camera(VALLEY, cameras, { x: 10, z: 15 }, 1, 0);
    expect(r.camera(zone('t:OTHER', undefined), cameras, { x: 10, z: 15 }, 2, 0)).toBe(BASE);
    expect(r.blending).toBe(false);
    expect(r.camera(VALLEY, cameras, { x: 10, z: 15 }, 3, 0)).toBe(LOW);
    // A warp within the zone (FieldView.loads) as well.
    expect(r.camera(VALLEY, cameras, { x: 12, z: 15 }, 4, 1)).toBe(BASE);
    expect(r.blending).toBe(false);
  });

  it('with reduce motion a region is a cut, also in the middle of a blend', () => {
    const r = new CameraRegions();
    const z = zone('t:CALM', [{ x: 5, z: 0, width: 2, height: 1, camera: LOW.id, blend: 20 }]);
    const at = (x: number, now: number, calm: boolean) => r.camera(z, cameras, { x, z: 0 }, now, 0, calm);
    expect(at(0, 0, true)).toBe(BASE);
    expect(at(5, 1, true)).toBe(LOW);
    expect(r.blending).toBe(false);
    expect(at(0, 2, true)).toBe(BASE);
    // Turned on while one blends.
    at(5, 3, false);
    expect(at(5, 10, false).id).toBe(BLEND_CAMERA_ID);
    expect(at(5, 11, true)).toBe(LOW);
  });

  it('fails loudly on an unknown camera or a blend across projections', () => {
    expect(() => new CameraRegions().camera(zone('t:BAD', [{ x: 0, z: 0, width: 1, height: 1, camera: 't:NONE' as Id, blend: 4 }]), cameras, { x: 0, z: 0 }, 0, 0)).toThrow('render: zone t:BAD names unknown camera t:NONE');
    const flat = cam('t:FLAT', 500, [-55, 0, 0], 20);
    flat.projection = 'orthographic';
    const r = new CameraRegions();
    const z = zone('t:MIXED', [{ x: 0, z: 0, width: 1, height: 1, camera: flat.id, blend: 4 }]);
    r.camera(z, new Map([...cameras, [flat.id, flat]]), { x: 1, z: 0 }, 0, 0);
    expect(() => r.camera(z, new Map([...cameras, [flat.id, flat]]), { x: 0, z: 0 }, 1, 0)).toThrow(/blends t:BASE \(perspective\) with t:FLAT \(orthographic\)/);
  });
});
