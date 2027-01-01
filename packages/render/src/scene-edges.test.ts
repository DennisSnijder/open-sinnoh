import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { Id } from '@opensinnoh/core';
import type { ActorView, AssetRef, FieldView, Registries, Vec3 } from '@opensinnoh/contracts';
import { Actors } from './actors.ts';
import type { AssetCache } from './assets.ts';
import { arrived, onTheWayIn, wayIn } from './scene-edges.ts';

type Walk = NonNullable<NonNullable<ActorView['arrival']>['walk']>;
const walk = (over: Partial<Walk> = {}): Walk => ({ dir: 'right', tiles: 8, ticks: 64, done: 1, behind: 8, ...over });
const person = (over: Partial<ActorView> = {}): ActorView => ({ localId: 1, sprite: 'p:HERO' as Id, home: 'p:ZONE' as Id, prev: [0, 0, 0], cur: [0, 0, 0], visible: true, facing: 'right', anim: 'stand', animTick: 0, emote: false, ...over });

describe('the way in', () => {
  it('starts where the picture ends; none where the way is not free or too long', () => {
    expect(wayIn(walk(), (n) => n < 5)).toBe(5);
    expect(wayIn(walk(), () => false)).toBe(0);
    expect(wayIn(walk({ behind: 4 }), (n) => n < 5)).toBeNull();
    // At most twice their pace, and nobody faster than three ticks a tile.
    expect(wayIn(walk({ tiles: 2, ticks: 16 }), (n) => n < 3)).toBeNull();
    expect(wayIn(walk({ tiles: 9, ticks: 36, behind: 9 }), (n) => n < 4)).toBeNull();
    expect(wayIn(walk({ tiles: 9, ticks: 36, behind: 9 }), (n) => n < 3)).toBe(3);
  });

  it('is caught up evenly by the end of the walk, the legs with it', () => {
    const at = (done: number): ActorView => onTheWayIn(person({ cur: [done * 2, 0, 0], prev: [done * 2 - 2, 0, 0], anim: 'walk', arrival: { ticks: done, walk: walk({ done }) } }), 4, () => 7);
    const xs = Array.from({ length: 64 }, (_, i) => at(i + 1).cur[0]);
    expect(at(1).prev).toEqual([-64, 7, 0]);
    for (const [i, x] of xs.entries()) expect(x - (i ? xs[i - 1]! : -64)).toBeCloseTo(3);
    expect(at(64).cur).toEqual([128, 0, 0]);
    // 12 tiles are walked in the time of 8: 1.5 of the loop's frames a tick.
    expect([1, 2, 4, 64].map((done) => at(done).animTick)).toEqual([1, 3, 6, 0]);
  });

  it('others fade in over their first steps, or once it is known that they stand', () => {
    expect([1, 6, 12, 40].map((done) => arrived({ ticks: 3, walk: walk({ done }) }))).toEqual([1 / 12, 0.5, 1, 1]);
    expect(arrived({ ticks: 3, walk: walk({ ticks: 8, tiles: 1, done: 8 }) })).toBe(1);
    expect([0, 4, 10, 16, 20].map((ticks) => arrived({ ticks }))).toEqual([0, 0, 0.5, 1, 1]);
  });
});

describe('Actors', () => {
  /** A camera that sees x −160 to 160; the DS's picture ends at ±128. */
  async function stage(wide = 160) {
    const scene = new THREE.Scene();
    const texture = new THREE.DataTexture(new Uint8Array(4 * 32 * 32).fill(255), 32, 32);
    const camera = new THREE.OrthographicCamera(-wide, wide, 96, -96, 1, 1000);
    camera.position.set(0, 300, 300);
    camera.lookAt(0, 0, 0);
    const animations = Object.fromEntries(['stand-right', 'walk-right'].map((n) => [n, [{ frame: 0, ticks: 16 }]]));
    const actors = new Actors({
      scene,
      reg: {
        newGame: new Map([['p:ng' as Id, { exclamationSprite: 'p:HERO' as Id }]]),
        sprites: new Map([['p:HERO' as Id, { id: 'p:HERO' as Id, atlas: 'p:hero.png' as AssetRef, frameSize: 32, animations: { ...animations, 'stand-down': animations['stand-right'] } }]]),
        fieldEffects: new Map(),
      } as unknown as Registries,
      state: { tick: 0 } as never,
      assets: { texture: async () => texture } as unknown as AssetCache,
      debug: { spritesOnly: false, kept: true },
      chunks: { byCell: new Map() },
      grid: { behaviour: () => 'NONE', heightAt: () => 0, blocked: () => false } as never,
      stats: { chunkBuilds: 0 },
      camera,
      enhancedCamera: false,
      billboardColor: new THREE.Color(1, 1, 1),
      playerRoll: 0,
      reachOf: ({ x }) => ({ ds: Math.abs(x) / 128, view: Math.abs(x) / wide }),
      modelObject: async () => new THREE.Group(),
      failed: () => (e) => { throw e; },
      reportOnce: () => {},
    });
    await vi.waitFor(() => expect(actors.loading()).toBe(false));
    const draw = (view: Partial<FieldView>) => actors.draw({ actors: [], previews: [], effects: [], ...view } as unknown as FieldView, 1);
    return { actors, draw, scene };
  }
  const at = (x: number): Partial<ActorView> => ({ cur: [x, 0, 0] as Vec3, prev: [x, 0, 0] as Vec3 });
  const load = async (s: Awaited<ReturnType<typeof stage>>, v: ActorView) => {
    s.draw({ actors: [v] });
    await vi.waitFor(() => expect(s.actors.loading()).toBe(false));
    return s.draw({ actors: [v] })[0]!;
  };

  it('one who leaves outside the DS’s picture keeps their drawable until they are off this one', async () => {
    const s = await stage();
    const before = await load(s, person(at(140)));
    const gone = s.draw({ leaving: [{ key: 1, actor: person(at(142)), fade: 0.5 }] });
    expect(gone).toMatchObject([{ kind: 'leaving', object: before.object, fade: 0.5 }]);
    const sprite = s.scene.getObjectByProperty('uuid', before.object!) as THREE.Sprite;
    expect(sprite.material).toMatchObject({ transparent: true, opacity: 0.5, alphaTest: 0.25, depthWrite: false });
    expect(s.actors.leavers.has(1)).toBe(true);
    expect(s.draw({ leaving: [{ key: 1, actor: person(at(240)), fade: 1 }] })).toEqual([]);
    // Off for good, also when the view follows them.
    expect(s.draw({ leaving: [{ key: 1, actor: person(at(142)), fade: 1 }] })).toEqual([]);
    expect(s.actors.leavers.has(1)).toBe(false);
    expect(s.actors.byKey.size).toBe(0);
  });

  it('nobody is kept whom the DS’s picture shows, nor on a screen of its size, nor who was never drawn', async () => {
    const inside = await stage();
    await load(inside, person(at(100)));
    expect(inside.draw({ leaving: [{ key: 1, actor: person(at(100)), fade: 1 }] })).toEqual([]);
    const ds = await stage(128);
    await load(ds, person(at(130)));
    expect(ds.draw({ leaving: [{ key: 1, actor: person(at(130)), fade: 1 }] })).toEqual([]);
    const unseen = await stage();
    expect(unseen.draw({ leaving: [{ key: 1, actor: person(at(140)), fade: 1 }] })).toEqual([]);
  });

  it('one who comes back while they leave is drawn twice, each with a drawable of their own', async () => {
    const s = await stage();
    const before = await load(s, person(at(140)));
    const view = { actors: [person(at(0))], leaving: [{ key: 1, actor: person(at(140)), fade: 0.5 }] };
    s.draw(view);
    await vi.waitFor(() => expect(s.actors.loading()).toBe(false));
    const [left, back] = s.draw(view);
    expect(left!.object).toBe(before.object);
    expect(back).toMatchObject({ kind: 'live', fade: 1 });
    expect(back!.object).not.toBe(before.object);
  });

  it('one who arrives outside the DS’s picture is drawn from further out, inside it where they are', async () => {
    const arriving = (x: number, arrival?: ActorView['arrival']) => person({ ...at(x), ...(arrival ? { arrival } : {}) });
    const s = await stage();
    const first = await load(s, arriving(-140, { ticks: 1 }));
    expect(first).toMatchObject({ visible: false });
    const [drawn] = s.draw({ actors: [arriving(-140, { ticks: 2, walk: walk({ done: 1 }) })] });
    expect(drawn).toMatchObject({ visible: true, fade: 1 });
    expect(drawn!.at[0]).toBeLessThan(-180);
    expect(s.draw({ actors: [arriving(-12)] })[0]!.at[0]).toBe(-12);
    const shut = await stage();
    await load(shut, arriving(-140, { ticks: 1 }));
    expect(shut.draw({ actors: [arriving(-140, { ticks: 2, walk: walk({ done: 3, behind: 1 }) })] })[0]).toMatchObject({ visible: true, fade: 0.25, at: [-140, expect.anything(), expect.anything()] });
    const inside = await stage();
    expect(await load(inside, arriving(-100, { ticks: 1 }))).toMatchObject({ visible: true, fade: 1 });
    expect(inside.draw({ actors: [arriving(-100, { ticks: 2, walk: walk() })] })[0]!.at[0]).toBe(-100);
  });
});
