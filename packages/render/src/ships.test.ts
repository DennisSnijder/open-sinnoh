import * as THREE from 'three';
import { expect, it } from 'vitest';
import type { Registries, ShipScene } from '@opensinnoh/contracts';
import type { AssetCache } from './assets.ts';
import type { LightTemplate } from './lighting.ts';
import { shipFade, Ships } from './ships.ts';
import { SUMMONING_LIGHTS } from './story-scenes.ts';

it('fades over the animation and holds the final pose through the six-frame exit', () => {
  expect([0, 3, 6, 89, 90, 93, 96].map(t => shipFade(t, 90))).toEqual([1, 0.5, 0, 0, 0, 0.5, 1]);
});

it("lights a boat with the area's material colours, and Spear Pillar's models with their own", async () => {
  const own = { alpha: 31, lights: 3, lit: true, polygonId: 0, cull: 'back', diffuse: [0.8, 0.8, 0.8], ambient: [1, 1, 1], specular: [0, 0, 0], emission: [0, 0, 0] };
  const source = new THREE.MeshStandardMaterial();
  source.userData.lantern = own;
  const scene = new THREE.Group().add(new THREE.Mesh(new THREE.PlaneGeometry(), source));
  const record = { model: 'x', clip: '', frames: 1, camera: { position: [0, 0, 1], target: [0, 0, 0], fovY: 30, near: 1, far: 10 }, srt: [], colors: [], patterns: [] } as unknown as ShipScene;
  const ships = new Ships({ models: new Map([['x', {}]]) } as unknown as Registries, { model: async () => ({ scene, animations: [] }) } as unknown as AssetCache, (e) => { throw e; }, [record]);
  ships.ready();
  await expect.poll(() => ships.ready()).toBe(true);
  const night: LightTemplate = { lights: [{ direction: [0, -1, 0], color: [0.2, 0.2, 0.4] }, null, null, null], diffuse: [0.5, 0.5, 0.5], ambient: [0.3, 0.3, 0.3], specular: [0, 0, 0], emission: [0.1, 0.1, 0.1] };
  const view = { direction: 0, tick: 0, frames: 1 };
  const drawn = (light: Parameters<Ships['pose']>[2]) => {
    const u = ships.pose(view, 1, light)!.materials[0]!.uniforms;
    return { diffuse: u.diffuse!.value.toArray(), ambient: u.ambient!.value.toArray(), light1: u.lightColor!.value[1].toArray() };
  };
  expect(drawn(night)).toEqual({ diffuse: night.diffuse, ambient: night.ambient, light1: [0, 0, 0] });
  expect(drawn({ lights: SUMMONING_LIGHTS })).toEqual({ diffuse: own.diffuse, ambient: own.ambient, light1: [23 / 31, 23 / 31, 25 / 31] });
});
