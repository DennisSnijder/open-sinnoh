import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BILLBOARD_BACK, figureOf, slopeDepthLift } from './billboard.ts';
import { fieldOutputs } from './composite.ts';
import { cutAt, CUTAWAY, Cutaway, cutPlanes, holeOnScreen, type Hole, type Standing, windowPlane } from './cutaway.ts';
import { Sight } from './sight.ts';

const TILE = 16;
const DEG = Math.PI / 180;
const [LOW, DS] = [45, 59];
const PERSON = { low: 0, top: 24, half: 10 };
const BALL = { low: 1, top: 13, half: 6 };
const standing = (z = 0, over: Partial<Standing> = {}): Standing => ({ feet: new THREE.Vector3(0, 0, z + 6), figure: PERSON, lift: new THREE.Vector3(), back: BILLBOARD_BACK, ceiling: Infinity, ...over });

/** A camera that looks at (0, `y`, 0) from the south, `pitch` degrees down. */
function camera(pitch: number, y = 0): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(20, 16 / 9, 100, 2000);
  c.position.set(0, y + 500 * Math.sin(pitch * DEG), 500 * Math.cos(pitch * DEG));
  c.lookAt(0, y, 0);
  c.updateMatrixWorld();
  return c;
}

/** Whether the hole over `s` leaves out land at `at`, which `c` draws into a `width`×`height` buffer. */
function cuts(s: Standing, c: THREE.PerspectiveCamera, at: THREE.Vector3, width = 1280, height = 720): boolean {
  const on = at.clone().project(c).multiplyScalar(0.5).addScalar(0.5);
  const planes = cutPlanes(s, new THREE.Vector3().setFromMatrixColumn(c.matrixWorld, 2)).map((p) => windowPlane(p, c, width, height, new THREE.Vector3()));
  return on.z < cutAt(planes.map((p) => p.x * on.x * width + p.y * on.y * height + p.z));
}

describe("the angled camera's cutaway", () => {
  it('is open to map and prop parts alone, and off but for the picture of a hole', () => {
    const planes = (cutaway: boolean) => {
      const material = fieldOutputs(new THREE.MeshBasicMaterial(), { polygonId: 0, fog: true, cutaway });
      const shader = { ...THREE.ShaderLib.basic, uniforms: {} as Record<string, { value: unknown }> };
      material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
      return shader.uniforms.uCutaway as typeof CUTAWAY;
    };
    expect(planes(true)).toBe(CUTAWAY);
    expect(planes(false)).not.toBe(CUTAWAY);
    for (const { x, y, z } of [...planes(true).value, ...planes(false).value]) expect([x, y, z]).toEqual([0, 0, -1]);
  });

  it('cuts a tree straight to the south away from head to feet, and leaves the ground, a fence and what is behind', () => {
    const c = camera(LOW);
    // The slanted cards of a tree one tile south, where they are before the head, the middle and the feet.
    for (const [y, z] of [[36, 18], [22, 12], [18, 18], [15, 22]] as const) expect(cuts(standing(), c, new THREE.Vector3(0, y, z)), `the tree at ${y} over the ground, ${z} south`).toBe(true);
    for (const [y, z] of [[0, 12], [0, 24], [8, 12], [30, -10], [0, -20]] as const) expect(cuts(standing(), c, new THREE.Vector3(0, y, z)), `${y} over the ground, ${z} south`).toBe(false);
  });

  it('cuts a bush before an item, and never a sign out of its own picture', () => {
    const c = camera(LOW);
    const bush = new THREE.Vector3(0, 10, 18);
    expect(cuts(standing(), c, bush)).toBe(false);
    expect(cuts(standing(0, { figure: BALL }), c, bush)).toBe(true);
    // A signpost: a model, whose anchor is its front.
    const sign = { figure: { low: 0, top: 40, half: 12 }, back: 0 };
    for (const y of [2, 26, 32, 40]) expect(cuts(standing(0, sign), c, new THREE.Vector3(0, y, 5.9)), `its board at ${y}`).toBe(false);
    expect(cuts(standing(0, sign), c, new THREE.Vector3(0, 30, 20))).toBe(true);
  });

  it('keeps the landing at the feet of someone on a stair down to the north', () => {
    // Halfway up the last step (Route 209): the landing is 8 units higher.
    const c = camera(38, 8);
    const feet = new THREE.Vector3(0, 8, 6);
    const lift = slopeDepthLift(feet, c.position.clone().sub(feet).normalize(), 8, (_x, z) => [Math.min(16, Math.max(0, 8 + z))]);
    const on = { feet, figure: PERSON, lift, back: BILLBOARD_BACK, ceiling: Infinity };
    const { y, radius } = holeOnScreen(on, c, 1280, 720);
    let inHole = 0;
    for (let z = 8; z < 60; z++) {
      const at = new THREE.Vector3(0, 16, z);
      if (Math.abs((at.clone().project(c).y * 0.5 + 0.5) * 720 - y) > radius) continue;
      inHole++;
      expect(cuts(on, c, at), `the landing ${z} units south`).toBe(false);
    }
    expect(inHole).toBeGreaterThan(4);
    // A canopy or a roof two tiles south still is.
    expect(cuts(on, c, new THREE.Vector3(0, 48, 40))).toBe(true);
  });

  it('cuts all of a deck that is lower than the head of someone under it, and none of the ground there', () => {
    // Cycling Road: the deck begins 14 units over the feet, and lies behind the upright plane where the head is drawn.
    const c = camera(LOW);
    const deck = [8, 0, -8, -14].map((z) => new THREE.Vector3(0, 16, z));
    expect(deck.map((at) => cuts(standing(), c, at))).not.toEqual([true, true, true, true]);
    for (const at of deck) expect(cuts(standing(0, { ceiling: 10 }), c, at), `the deck at ${at.z}`).toBe(true);
    for (const z of [-20, 0, 12, 20]) expect(cuts(standing(0, { ceiling: 10 }), c, new THREE.Vector3(0, 0, z)), `the ground at ${z}`).toBe(false);
  });

  it('is as large as what is drawn of the sprite', () => {
    const rgba = new Uint8Array(8 * 4 * 4);
    for (const [x, y] of [[1, 1], [2, 2], [4 + 3, 2]] as const) rgba[(y * 8 + x) * 4 + 3] = 255;
    expect(figureOf(rgba, 8, 4, 4)).toEqual({ low: 1, top: 3, half: 2 });
    const c = camera(LOW);
    const [person, ball] = [PERSON, BALL].map((figure) => holeOnScreen(standing(0, { figure }), c, 1280, 720)) as [ReturnType<typeof holeOnScreen>, ReturnType<typeof holeOnScreen>];
    expect(ball.radius).toBeLessThan(person.radius);
    expect(ball.y).toBeLessThan(person.y);
    expect(person.x).toBeCloseTo(640);
  });

  it('draws each hole as large as it is, the farther one last, and gives the camera and the planes back as they were', () => {
    const c = camera(LOW);
    const projection = c.projectionMatrix.toArray();
    const point = new THREE.Vector3(0, 12, 6);
    const scene = new THREE.Scene();
    const drawn: { side: number; at: THREE.Vector3; far: number }[] = [];
    let target: THREE.WebGLRenderTarget | null = null;
    const renderer = {
      setRenderTarget: (t: THREE.WebGLRenderTarget) => (target = t), clear: () => {}, getContext: () => ({ clearBufferfv: () => {} }),
      render: (what: THREE.Scene) => what === scene && drawn.push({ side: target!.viewport.z, at: point.clone().project(c), far: CUTAWAY.value[2]!.z }),
    } as unknown as THREE.WebGLRenderer;
    const into = new THREE.WebGLRenderTarget(1280, 720);
    const near: Hole = { ...standing(), open: 1 };
    const cutaway = new Cutaway();
    cutaway.draw(renderer, scene, c, into, [{ ...standing(-40), open: 0.5 }, near]);
    expect(drawn).toHaveLength(2);
    // A point of the field is at the same pixel of the hole's picture as on the screen, less its corner.
    const { x, y } = holeOnScreen(near, c, 1280, 720);
    const [{ side, at }] = drawn as [(typeof drawn)[0]];
    const screen = point.clone().project(c);
    expect((at.x * 0.5 + 0.5) * side + Math.round(x - side / 2)).toBeCloseTo((screen.x * 0.5 + 0.5) * 1280);
    expect((at.y * 0.5 + 0.5) * side + Math.round(y - side / 2)).toBeCloseTo((screen.y * 0.5 + 0.5) * 720);
    expect(c.projectionMatrix.toArray()).toEqual(projection);
    for (const plane of CUTAWAY.value) expect(plane.toArray()).toEqual([0, 0, -1]);
    cutaway.dispose();
  });
});

describe('whom the cutaway opens for', () => {
  /** A chunk around the origin with a wall across it, `high` over the ground, `south` of the origin. */
  function land(high: number, south: number): THREE.Group {
    const group = new THREE.Group();
    const wall = new THREE.PlaneGeometry(512, high).translate(0, high / 2, south);
    const ground = new THREE.PlaneGeometry(512, 512).rotateX(-Math.PI / 2);
    group.add(...[wall, ground].map((g) => new THREE.Mesh(g, new THREE.MeshBasicMaterial())));
    return group;
  }
  const eye = (pitch: number) => {
    const c = camera(pitch);
    const axis = (i: number) => new THREE.Vector3().setFromMatrixColumn(c.matrixWorld, i);
    return { at: c.position, up: axis(1), facing: axis(2) };
  };
  const seen = (group: THREE.Group, middle = new THREE.Vector3()) => ({ middle, player: null, ds: eye(DS), angled: eye(LOW), chunkAt: () => group });
  const one = (over: Partial<Standing> = {}) => new Map([['a', standing(0, over)]]);

  it('is someone whom only the angled camera hides, and no one whom the DS hides too or whom nothing hides', () => {
    const open = (high: number, south: number) => new Sight().holes(one(), 0, seen(land(high, south))).map((h) => h.open);
    expect(open(44, 30)).toEqual([1]);
    expect(open(120, 30)).toEqual([]);
    expect(open(10, 30)).toEqual([]);
  });

  it('is whoever the DS hides too, right beside the player: their own hole would show half of them', () => {
    const under = (x: number) => new Sight().holes(one(), 0, { ...seen(land(120, 30)), player: { ...standing(), feet: new THREE.Vector3(x * TILE, 0, 6) } }).length;
    expect([under(1), under(-1), under(4)]).toEqual([1, 1, 0]);
    // Nothing in the way: no hole.
    expect(new Sight().holes(one(), 0, { ...seen(land(4, 30)), player: standing() })).toEqual([]);
  });

  it('sees past the empty places of a tree card', () => {
    const card = (top: number) => {
      const group = land(44, 30);
      const map = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255, 0, 0, 0, top]), 1, 2);
      (group.children[0] as THREE.Mesh).material = new THREE.MeshBasicMaterial({ map, alphaTest: 0.5 });
      return new Sight().holes(one(), 0, seen(group)).length;
    };
    expect([card(255), card(0)]).toEqual([1, 0]);
  });

  it('opens softly: by the way to the player, and by the ticks when something comes between', () => {
    const [hides, open] = [land(44, 30), land(4, 30)];
    const from = (x: number) => new Sight().holes(one(), 0, seen(hides, new THREE.Vector3(x * TILE, 0, 0)))[0]?.open ?? 0;
    expect([from(0), from(8), from(12)]).toEqual([1, 1, 0]);
    expect(from(10)).toBeGreaterThan(from(11));
    const sight = new Sight();
    expect(sight.holes(one(), 0, seen(open))).toEqual([]);
    const opens = Array.from({ length: 12 }, (_, tick) => sight.holes(one(), tick + 1, seen(hides))[0]?.open ?? 0);
    expect(opens).toEqual([...opens].sort((a, b) => a - b));
    expect(opens[0]).toBeLessThan(0.1);
    expect(opens[11]).toBe(1);
    // Two frames of one tick are the same, and whoever is gone is forgotten.
    expect(sight.holes(one(), 12, seen(open))[0]!.open).toBe(1);
    expect(sight.holes(new Map(), 13, seen(hides))).toEqual([]);
  });
});
