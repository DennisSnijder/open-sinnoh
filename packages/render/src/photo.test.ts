import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { allowedView, emptyPart, groundAt, photoAim, PHOTO_LIMITS, withinLimits, type Lens, type PhotoGround, type PhotoView, type Ray } from './photo.ts';
import { showsLand } from './photo-land.ts';

const lens: Lens = { perspective: true, distance: 667, tan: Math.tan((8.1 * Math.PI) / 180), aspect: 16 / 9, far: 1620 };
const own: PhotoView = { turn: 0, tilt: 59, zoom: 1, right: 0, away: 0 };

/** Flat land at height 0 inside `[minX, maxX, minZ, maxZ]`. */
const flat = ([minX, maxX, minZ, maxZ]: readonly [number, number, number, number], o: Partial<PhotoGround> = {}): PhotoGround => ({
  lens,
  ...PHOTO_LIMITS.outside,
  land: ({ from, along }: Ray) => {
    const t = -from[1] / along[1];
    const [x, z] = [from[0] + t * along[0], from[2] + t * along[2]];
    return t > 0 && t < lens.far && x >= minX && x <= maxX && z >= minZ && z <= maxZ;
  },
  ...o,
});
const everywhere = flat([-1e6, 1e6, -1e6, 1e6]);

describe('photo mode: the camera', () => {
  it('sees, at the game\'s own view, what the game\'s camera sees', () => {
    // A camera of three.js at the same place says where the corners fall.
    for (const view of [own, { turn: 30, tilt: 35, zoom: 1.5, right: 2, away: -1 }]) {
      const camera = new THREE.PerspectiveCamera(16.2, lens.aspect, 1, 2000);
      const aim = photoAim(view);
      const [tilt, turn] = [(view.tilt * Math.PI) / 180, (view.turn * Math.PI) / 180];
      camera.zoom = view.zoom;
      camera.position.set(0, Math.sin(tilt) * lens.distance, Math.cos(tilt) * lens.distance).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn).add(new THREE.Vector3(aim.x, 0, aim.z));
      camera.lookAt(aim.x, 0, aim.z);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]] as const) {
        const at = groundAt(view, lens, x, y)!;
        const drawn = new THREE.Vector3(at.x, 0, at.z).project(camera);
        expect(drawn.x).toBeCloseTo(x, 4);
        expect(drawn.y).toBeCloseTo(y, 4);
      }
    }
  });

  it('keeps every way of moving inside its limits', () => {
    const far: PhotoView = { turn: 200, tilt: 5, zoom: 50, right: 90, away: -90 };
    expect(allowedView(far, everywhere)).toEqual({ turn: 45, tilt: 25, zoom: 3, right: 2, away: -2 });
    expect(withinLimits(far, PHOTO_LIMITS.inside)).toEqual({ turn: 30, tilt: 40, zoom: 3, right: 2, away: -2 });
    expect(allowedView({ turn: -200, tilt: 89, zoom: 0.1, right: 0, away: 0 }, everywhere)).toEqual({ turn: -45, tilt: 80, zoom: 0.75, right: 0, away: 0 });
  });

  it('leaves a view over whole land as it is', () => {
    expect(allowedView(own, everywhere)).toEqual(own);
  });

  it('never shows past the land, whatever is asked for', () => {
    // Land that ends a few tiles from the player on two sides, as at a matrix's corner.
    const corner = flat([-100, 1e6, -1e6, 80]);
    for (let turn = -45; turn <= 45; turn += 15)
      for (let tilt = 25; tilt <= 80; tilt += 11)
        for (const zoom of [0.75, 1, 2]) {
          const view = allowedView({ turn, tilt, zoom, right: 0, away: 0 }, corner);
          expect(emptyPart(view, corner).share).toBe(0);
          expect(view.turn).toBe(turn);
          expect(withinLimits(view, corner)).toEqual(view);
        }
  });

  it('sees a thin wedge at the edge of an upright phone\'s picture', () => {
    // The land's corner comes in at the left, between two rows of a coarse grid.
    const phone: Lens = { ...lens, aspect: 390 / 844 };
    const at = groundAt(own, phone, -1, 0.92)!;
    const wedge = flat([-1e6, 1e6, -1e6, 1e6], { lens: phone, land: (ray) => {
      const t = -ray.from[1] / ray.along[1];
      return Math.hypot(ray.from[0] + t * ray.along[0] - at.x, ray.from[2] + t * ray.along[2] - at.z) > 10;
    } });
    expect(emptyPart(own, wedge).share).toBeGreaterThan(0);
  });

  it('stops at the edge and does not spring back from it', () => {
    const edge = flat([-1e6, 1e6, -700, 1e6]);
    let view: PhotoView = { ...own };
    const tilts: number[] = [];
    for (let i = 0; i < 40; i++) tilts.push((view = allowedView({ ...view, tilt: view.tilt - 1 }, edge)).tilt);
    // Down all the way, or held where the land ends: never more than the search's precision back up.
    tilts.slice(1).forEach((t, i) => expect(t).toBeLessThan(tilts[i]! + 0.1));
    expect(emptyPart(view, edge).share).toBe(0);
  });

  it('shows no more of the dark around a room than the game does', () => {
    const room = flat([-90, 90, -70, 60], PHOTO_LIMITS.inside);
    const most = emptyPart(own, room, 1).share;
    expect(most).toBeGreaterThan(0);
    for (const turn of [-30, 0, 30]) expect(emptyPart(allowedView({ ...own, turn, tilt: 40 }, room, most), room, most).share).toBeLessThanOrEqual(most);
  });

  it('gives the best there is where nothing fits', () => {
    const nothing = flat([0, 0, 0, 0]);
    const view = allowedView(own, nothing);
    expect(withinLimits(view, nothing)).toEqual(view);
  });
});

describe('photo mode: what shows land', () => {
  /** A chunk of `quads`, each four corners, seen from the side their winding faces. */
  const chunk = (quads: number[][][]) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(quads.flatMap(([a, b, c, d]) => [a!, b!, c!, a!, c!, d!].flat()), 3));
    return new THREE.Group().add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()));
  };
  const floor = (minZ: number, maxZ: number, y: number) => [[-256, y, maxZ], [256, y, maxZ], [256, y, minZ], [-256, y, minZ]];
  /** From the south, 45 degrees down, at the level 0 at `z`. */
  const ray = (z: number): Ray => ({ from: [0, 100, z + 100], along: [0, -1, -1] });

  it('sees a floor, a cliff\'s foot, and through a step without a wall', () => {
    const whole = chunk([floor(-256, 256, 0)]);
    expect(showsLand(ray(0), 0, 1000, () => whole)).toBe(true);
    expect(showsLand(ray(0), 0, 100, () => whole)).toBe(true);
    expect(showsLand(ray(0), 0, 60, () => whole)).toBe(false);
    // The floor ends at z 0 and goes on 64 lower: the ray lands down there.
    const cliff = chunk([floor(0, 256, 0), floor(-256, 0, -64)]);
    expect(showsLand(ray(-20), 0, 1000, () => cliff)).toBe(true);
    // It goes on 64 higher, and nothing stands between: under the upper floor there is nothing.
    const gap = [floor(0, 256, 0), floor(-256, 0, 64)];
    expect(showsLand(ray(-20), 0, 1000, () => chunk(gap))).toBe(false);
    const wall = [[-256, 0, 0], [256, 0, 0], [256, 64, 0], [-256, 64, 0]];
    expect(showsLand(ray(-20), 0, 1000, () => chunk([...gap, wall]))).toBe(true);
    // The same wall seen from behind is not drawn.
    expect(showsLand(ray(-20), 0, 1000, () => chunk([...gap, [...wall].reverse()]))).toBe(false);
  });

  it('sees through the holes of a texture', () => {
    // Left half leaves, right half holes, over the tiles from x -256 to 256.
    const map = new THREE.DataTexture(new Uint8Array([0, 99, 0, 255, 0, 0, 0, 0]), 2, 1);
    const leaves = chunk([floor(-256, 256, 0)]);
    const mesh = leaves.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    mesh.material.map = map;
    mesh.geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0], 2));
    const at = (x: number): Ray => ({ from: [x, 100, 100], along: [0, -1, -1] });
    expect(showsLand(at(-100), 0, 1000, () => leaves)).toBe(true);
    expect(showsLand(at(100), 0, 1000, () => leaves)).toBe(false);
  });

  it('counts a chunk still on its way as land on the player\'s level, and none where there is none', () => {
    expect(showsLand(ray(0), 0, 1000, () => null)).toBe(true);
    expect(showsLand(ray(0), 0, 1000, () => undefined)).toBe(false);
  });
});
