import * as THREE from 'three';
import { expect, it } from 'vitest';
import type { Registries, ShipScene } from '@opensinnoh/contracts';
import type { AssetCache } from './assets.ts';
import type { LightTemplate } from './lighting.ts';
import { shipFade, Ships } from './ships.ts';
import { extendSky, SUMMONING_LIGHTS } from './story-scenes.ts';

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

it('hides a joint with all of its shapes, one material or several, and not the joints under it', async () => {
  const source = new THREE.MeshStandardMaterial();
  source.userData.lantern = { alpha: 31, lights: 1, lit: true, polygonId: 0, cull: 'back', diffuse: [1, 1, 1], ambient: [1, 1, 1], specular: [0, 0, 0], emission: [0, 0, 0] };
  const shape = (name: string) => Object.assign(new THREE.Mesh(new THREE.PlaneGeometry(), source), { name });
  const joint = <T extends THREE.Object3D>(o: T, visibilityNode: number) => ((o.userData.lantern = { visibilityNode }), o);
  // As three.js loads them: a joint of two materials is a group of two meshes with no node of their own.
  const scene = new THREE.Group().add(joint(new THREE.Group().add(shape('two a'), shape('two b'), joint(shape('under two'), 1)), 0), joint(shape('one'), 2).add(joint(shape('under one'), 1)));
  const record = { model: 'x', clip: '', frames: 2, camera: { position: [0, 0, 1], target: [0, 0, 0], fovY: 30, near: 1, far: 10 }, srt: [], colors: [], patterns: [], visibility: [[false, true, false], [true, false, true]] } as unknown as ShipScene;
  const ships = new Ships({ models: new Map([['x', {}]]) } as unknown as Registries, { model: async () => ({ scene, animations: [] }) } as unknown as AssetCache, (e) => { throw e; }, [record]);
  await expect.poll(() => ships.ready()).toBe(true);
  // What the renderer draws: visible, with every object over it, in a visible material.
  const drawn = (tick: number) => {
    const names: string[] = [];
    ships.pose({ direction: 0, tick, frames: 2 }, 1, { lights: SUMMONING_LIGHTS })!.root.traverseVisible((o) => {
      if ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material).visible) names.push(o.name);
    });
    return names;
  };
  expect(drawn(0)).toEqual(['under two', 'under one']);
  expect(drawn(1)).toEqual(['two a', 'two b', 'one']);
});

it('turns a texture about its middle and scales it from its corner', async () => {
  const source = new THREE.MeshStandardMaterial({ name: 'm' });
  source.userData.lantern = { alpha: 31, lights: 1, lit: true, polygonId: 0, cull: 'back', diffuse: [1, 1, 1], ambient: [1, 1, 1], specular: [0, 0, 0], emission: [0, 0, 0] };
  const scene = new THREE.Group().add(new THREE.Mesh(new THREE.PlaneGeometry(), source));
  const still = { material: 'm', translateS: 0, translateT: 0, scaleS: 1, scaleT: 1, rotation: [0, 1] };
  const moved = async (srt: object, u: number, v: number) => {
    const record = { model: 'x', clip: '', frames: 1, camera: { position: [0, 0, 1], target: [0, 0, 0], fovY: 30, near: 1, far: 10 }, srt: [{ name: 'a', frames: 1, materials: [{ ...still, ...srt }] }], colors: [], patterns: [] } as unknown as ShipScene;
    const ships = new Ships({ models: new Map([['x', {}]]) } as unknown as Registries, { model: async () => ({ scene, animations: [] }) } as unknown as AssetCache, (e) => { throw e; }, [record]);
    await expect.poll(() => ships.ready()).toBe(true);
    const at = new THREE.Vector3(u, v, 1).applyMatrix3(ships.pose({ direction: 0, tick: 0, frames: 1 }, 1, { lights: SUMMONING_LIGHTS })!.materials[0]!.uniforms.uvMatrix!.value as THREE.Matrix3);
    return [at.x, at.y].map((x) => Math.round(x * 1000) / 1000 + 0);
  };
  expect(await moved({ rotation: [1, 0] }, 0.5, 0.5)).toEqual([0.5, 0.5]);
  expect(await moved({ rotation: [1, 0] }, 0, 0)).toEqual([0, 1]);
  expect(await moved({ scaleS: 1, scaleT: 4, translateS: -0.25 }, 0.5, 0.5)).toEqual([0.25, 2]);
});

it("turns a story model's cards to the scene's own camera", async () => {
  const source = new THREE.MeshStandardMaterial();
  source.userData.lantern = { alpha: 31, lights: 1, lit: true, polygonId: 0, cull: 'back', diffuse: [1, 1, 1], ambient: [1, 1, 1], specular: [0, 0, 0], emission: [0, 0, 0] };
  const card = new THREE.Mesh(new THREE.PlaneGeometry(), source);
  card.name = 'card';
  card.userData.lantern = { billboard: 'full' };
  const upright = new THREE.Mesh(new THREE.PlaneGeometry(), source);
  upright.name = 'upright';
  const scene = new THREE.Group().add(card, upright);
  const record = { model: 'x', clip: '', frames: 1, camera: { position: [0, 0, 1], target: [0, 0, 0], fovY: 30, near: 1, far: 10 }, srt: [], colors: [], patterns: [] } as unknown as ShipScene;
  const ships = new Ships({ models: new Map([['x', {}]]) } as unknown as Registries, { model: async () => ({ scene, animations: [] }) } as unknown as AssetCache, (e) => { throw e; }, [record]);
  await expect.poll(() => ships.ready()).toBe(true);
  const { root } = ships.pose({ direction: 0, tick: 0, frames: 1 }, 1, { lights: SUMMONING_LIGHTS })!;
  // Seen from above, as Spear Pillar is: a card left upright is drawn at half its height.
  const above = new THREE.PerspectiveCamera();
  above.position.set(0, 10, 6);
  above.lookAt(0, 0, 0);
  above.updateMatrixWorld();
  root.updateMatrixWorld(true);
  const up = (name: string) => {
    const mesh = root.getObjectByName(name) as THREE.Mesh;
    mesh.onBeforeRender({} as THREE.WebGLRenderer, new THREE.Scene(), above, mesh.geometry, mesh.material as THREE.Material, null as unknown as THREE.Group);
    return new THREE.Vector3().setFromMatrixColumn(mesh.matrixWorld, 1).dot(new THREE.Vector3().setFromMatrixColumn(above.matrixWorld, 1));
  };
  expect(up('card')).toBeCloseTo(1);
  expect(up('upright')).toBeLessThan(0.6);
});

it("carries the summit's sky on past its top, and leaves what a DS view shows of it", () => {
  const map = new THREE.Texture();
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(928, 288).translate(0, -112, -416), new THREE.ShaderMaterial({ name: 'lambert2', uniforms: { map: { value: map } } }));
  // As glTF has it: the texture's top row at v = 0.
  const v = sky.geometry.attributes.uv!;
  for (let i = 0; i < v.count; i++) v.setY(i, 1 - v.getY(i));
  const at = (y: number) => {
    sky.updateMatrixWorld(true);
    const hit = new THREE.Raycaster(new THREE.Vector3(0, y, 0), new THREE.Vector3(0, 0, -1)).intersectObject(sky)[0];
    return hit?.uv?.y;
  };
  const before = [-200, 0, 30].map(at);
  expect(at(100)).toBeUndefined();
  const geometry = sky.geometry;
  extendSky(new THREE.Group().add(sky));
  sky.geometry.boundingBox = sky.geometry.boundingSphere = null;
  [-200, 0, 30].forEach((y, i) => expect(at(y)).toBeCloseTo(before[i]!));
  // Above it: the top row, held.
  expect(at(100)).toBeLessThan(0);
  expect(map.wrapT).toBe(THREE.ClampToEdgeWrapping);
  // The loaded model is shared: a second mount starts from it again.
  expect(sky.geometry).not.toBe(geometry);
});
