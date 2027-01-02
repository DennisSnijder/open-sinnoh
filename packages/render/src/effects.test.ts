import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { EffectView, Registries } from '@opensinnoh/contracts';
import type { AssetCache } from './assets.ts';
import { BILLBOARD_BACK } from './billboard.ts';
import type { FieldOutput } from './composite.ts';
import { FieldEffects } from './effects.ts';

/** `FieldEffects` over records of these names; `models` lets a model load finish, by its id. */
function effects(names: string[]) {
  const scene = new THREE.Scene();
  const models = new Map<string, () => void>();
  const model = (id: string) =>
    new Promise<THREE.Object3D>((resolve) => models.set(id, () => resolve(Object.assign(new THREE.Group().add(new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial())), { name: id }))));
  const records = new Map(names.map((name) => [`t:${name}`, { id: `t:${name}`, name, model: name }]));
  const reg = { fieldEffects: records, models: new Map(names.map((name) => [name, {}])), textureAnimations: new Map() } as unknown as Registries;
  const field = new FieldEffects(scene, reg, { model: async () => ({ scene: new THREE.Group(), animations: [] }) } as unknown as AssetCache, model, { stub: () => {} } as never, () => (e) => { throw e; });
  return {
    field,
    draw: (...views: Partial<EffectView>[]) => field.update(views.map((v) => ({ key: 1, cur: [0, 0, 0], prev: [0, 0, 0], tick: 0, ...v }) as EffectView), 1, new THREE.Color(), new THREE.PerspectiveCamera()),
    async load(name: string) {
      models.get(name)!();
      await new Promise((r) => setTimeout(r));
    },
    shown: () => scene.children.map((o) => o.name),
    materials: () => scene.children.flatMap((o) => o.children.map((c) => (c as THREE.Mesh).material as THREE.Material)),
  };
}

describe('an effect that changes under its key', () => {
  it.each([
    ["Veilstone Gym's tyres that fall", 'VEILSTONE_GYM_TIRE_STACK', 'VEILSTONE_GYM_TOPPLED_TIRE_STACK'],
    ['berry soil that is watered', 'BERRY_PATCH_SOIL_VERY_DRY', 'BERRY_PATCH_SOIL_MOIST'],
  ])('%s: the new model takes the place of the old one, which stands until it is there', async (_what, before, after) => {
    const { field, draw, load, shown } = effects([before, after]);
    draw({ effect: `t:${before}` });
    expect(field.pending()).toBe(1);
    await load(before);
    draw({ effect: `t:${before}` });
    expect([shown(), field.pending()]).toEqual([[before], 0]);
    draw({ effect: `t:${after}` });
    expect([shown(), field.pending()]).toEqual([[before], 1]);
    await load(after);
    draw({ effect: `t:${after}` });
    expect([shown(), field.pending()]).toEqual([[after], 0]);
    draw();
    expect(shown()).toEqual([]);
  });

  it('drops a model that comes in after the effect changed again', async () => {
    const { field, draw, load, shown } = effects(['DRY', 'MOIST', 'WET']);
    draw({ effect: 't:DRY' });
    draw({ effect: 't:MOIST' });
    draw({ effect: 't:WET' });
    await load('WET');
    await load('DRY');
    await load('MOIST');
    expect([shown(), field.pending()]).toEqual([['WET'], 0]);
  });

  it('drops a model that comes in after its effect is gone, though another has its key', async () => {
    const { field, draw, load, shown } = effects(['DRY', 'MOIST']);
    draw({ effect: 't:DRY' });
    draw();
    draw({ effect: 't:MOIST' });
    await load('DRY');
    expect([shown(), field.pending()]).toEqual([[], 1]);
  });
});

it("a trench in deep snow is drawn nearer, as on the DS, but not over the Pokémon that follows through it", async () => {
  const { field, draw, load, materials } = effects(['TRACK_SNOW_VERTICAL']);
  const trench = { effect: 't:TRACK_SNOW_VERTICAL', cur: [100, 0, 100] } as Partial<EffectView>;
  draw(trench);
  await load('TRACK_SNOW_VERTICAL');
  const drawnWith = (...sunk: [number, number, number][]) => {
    field.update([{ key: 1, prev: [100, 0, 100], tick: 0, ...trench } as EffectView], 1, new THREE.Color(), new THREE.PerspectiveCamera(), sunk);
    return ((materials()[0]!.userData.fieldOutput as FieldOutput).nearer as { value: number }).value;
  };
  expect(drawnWith()).toBe(4);
  expect(drawnWith([100, 0, 108])).toBe(0);
  expect(drawnWith([100, 0, 148])).toBe(4);
});

it("a puff of smoke stands before the feet of who is in it (6 south of their middle), and behind the '!' and who stands a tile further south", async () => {
  const { draw, load, materials } = effects(['UG_SMOKE', 'UG_EMOTE_ALERT']);
  const views = ['UG_SMOKE', 'UG_EMOTE_ALERT'].map((name, key): Partial<EffectView> => ({ key, effect: `t:${name}`, cur: [24, 0, 40], prev: [24, 0, 40] }));
  draw(...views);
  await load('UG_SMOKE');
  await load('UG_EMOTE_ALERT');
  draw(...views);
  const [smoke, mark] = materials().map((m) => (m.userData.fieldOutput as FieldOutput).standing!.value);
  expect(smoke).toBeGreaterThan(40 + BILLBOARD_BACK);
  expect(mark).toBeGreaterThan(smoke!);
  expect(mark).toBeLessThan(40 + 16);
});

it('the cutaway leaves an effect whole, but for the tyres that stand in the way', async () => {
  const { draw, load, materials } = effects(['ROCK_CLIMB_DUST', 'VEILSTONE_GYM_TIRE_STACK']);
  const views = ['ROCK_CLIMB_DUST', 'VEILSTONE_GYM_TIRE_STACK'].map((name, key): Partial<EffectView> => ({ key, effect: `t:${name}` }));
  draw(...views);
  await load('ROCK_CLIMB_DUST');
  await load('VEILSTONE_GYM_TIRE_STACK');
  expect(materials().map((m) => (m.userData.fieldOutput as FieldOutput).cutaway)).toEqual([false, true]);
});

/** The effect SPRAY (a clip `ride` of 6 ticks): two materials with a pattern each and a fade, on a joint clip. */
async function spray(loop: boolean) {
  const scene = new THREE.Scene();
  const mesh = (name: string) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ name, map: new THREE.Texture() }));
    m.material.userData.lantern = { texture: `tex_${name}` };
    return m;
  };
  const source = new THREE.Group().add(mesh('foam'), mesh('mist'));
  const drawn = new THREE.Group().add(mesh('foam'), mesh('mist'));
  const frames = (material: string, ticks: number[]) => ({ kind: 'frames', texture: `tex_${material}`, frames: ticks.map((t, i) => ({ texture: `${material}${i}`, ticks: t })) });
  const reg = {
    fieldEffects: new Map([['t:SPRAY', { id: 't:SPRAY', name: 'SPRAY', model: 't:M', animations: { ride: { clip: 'joint', ticks: 6, ...(loop ? { loop } : {}) } } }]]),
    models: new Map([['t:M', { gltf: 'p:m/m.gltf', animations: ['t:foam', 't:mist'] }]]),
    textureAnimations: new Map([['t:foam', frames('foam', [2, 4])], ['t:mist', frames('mist', [3, 3])]]),
  } as unknown as Registries;
  const textures = new Map<string, THREE.Texture>();
  const assets = {
    model: async () => ({ scene: source, animations: [new THREE.AnimationClip('joint', 6 / 30, [new THREE.NumberKeyframeTrack('.position[x]', [0, 6 / 30], [0, 6])])] }),
    textureSet: async () => new Set(['foam0__p', 'foam1__p', 'mist0__p', 'mist1__p']),
    texture: async (ref: string) => {
      const name = ref.slice(ref.lastIndexOf('/') + 1, ref.indexOf('__'));
      const t = textures.get(name) ?? new THREE.Texture();
      textures.set(name, Object.assign(t, { name }));
      return t;
    },
  } as unknown as AssetCache;
  const field = new FieldEffects(scene, reg, assets, async () => drawn, { stub: () => {} } as never, () => (e) => { throw e; });
  const draw = (tick: number | null) => field.update(tick === null ? [] : [{ key: 1, effect: 't:SPRAY', anim: 'ride', cur: [0, 0, 0], prev: [0, 0, 0], tick } as unknown as EffectView], 1, new THREE.Color(), new THREE.PerspectiveCamera());
  draw(0);
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r));
  const maps = () => drawn.children.map((o) => ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).map!.name);
  return { scene, field, draw, maps, materials: () => drawn.children.map((o) => (o as THREE.Mesh).material as THREE.Material), textures };
}

describe("a model effect with several patterns (the waterfall's water)", () => {
  it('runs each on its own material, over and over when its clip loops', async () => {
    const { draw, maps } = await spray(true);
    const seen = [0, 2, 3, 5, 6, 8, 9, 600].map((tick) => (draw(tick), maps().join()));
    expect(seen).toEqual(['foam0,mist0', 'foam1,mist0', 'foam1,mist1', 'foam1,mist1', 'foam0,mist0', 'foam1,mist0', 'foam1,mist1', 'foam0,mist0']);
  });

  it('holds its last picture when its clip plays once', async () => {
    const { draw, maps } = await spray(false);
    draw(60);
    expect(maps()).toEqual(['foam1', 'mist1']);
  });

  it('keeps every picture it will show for as long as it is there, and lets its materials go with it', async () => {
    const { field, scene, draw, materials, textures } = await spray(true);
    const pinned = () => {
      const out = new Set<THREE.Texture['source']>();
      field.liveSources(out);
      return [...textures].filter(([, t]) => out.has(t.source)).map(([name]) => name).sort();
    };
    expect(pinned()).toEqual(['foam0', 'foam1', 'mist0', 'mist1']);
    let gone = 0;
    for (const m of materials()) m.addEventListener('dispose', () => gone++);
    draw(null);
    expect([gone, scene.children.length, pinned()]).toEqual([2, 0, []]);
  });
});
