import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { EffectView, Registries } from '@opensinnoh/contracts';
import type { AssetCache } from './assets.ts';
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
