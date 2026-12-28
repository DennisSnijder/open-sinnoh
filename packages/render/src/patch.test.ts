/** The patches to three.js's own shaders find their text in the version installed, and what comes and goes keeps its program. */
import * as THREE from 'three';
import { expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import type { EffectView, Registries } from '@opensinnoh/contracts';
import type { AssetCache } from './assets.ts';
import { billboardMaterial, reflectionMaterial } from './billboard.ts';
import { fieldOutputs } from './composite.ts';
import { FieldEffects } from './effects.ts';
import { CastShadows, type Caster } from './enhanced/cast-shadows.ts';
import { GroundMap } from './enhanced/ground-map.ts';
import { LampGlows } from './enhanced/lamps.ts';
import { Particles, type ParticleKind } from './enhanced/particles.ts';
import { patch } from './patch.ts';
import { WATER } from './water.ts';

/** Runs a material's patches over the shader three.js gives it. */
function compile(material: THREE.Material) {
  const { vertexShader, fragmentShader } = material instanceof THREE.SpriteMaterial ? THREE.ShaderLib.sprite : THREE.ShaderLib.basic;
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  return shader;
}

/** The materials of a caster's shadow, as they are put in the scene. */
function shadows() {
  const casts = new CastShadows();
  const scene = new THREE.Scene();
  const caster = (texture: THREE.Texture): Caster => ({ key: 'a', texture, at: new THREE.Vector3(), size: 32, footing: { empty: 0, reach: 8 }, feet: new THREE.Vector3(), visible: true, round: new THREE.Object3D() });
  const show = (textures: THREE.Texture[]) => {
    casts.update(scene, textures.map(caster), () => ({ away: new THREE.Vector2(1, -0.5), alpha: 0.4 }), () => 0);
    return (scene.children[0]!.children as THREE.Mesh[]).map((m) => m.material as THREE.Material);
  };
  return { casts, show };
}

it('text a shader of three.js no longer has is an error', () => {
  expect(patch('a $ b', '$', '$&$1')).toBe('a $&$1 b');
  expect(() => patch('void main() {}', '#include <map_fragment>', '')).toThrow(/map_fragment/);
  expect(() => patch('no end', /}\s*$/, '')).toThrow(/has no/);
});

it("every patch finds its text in three.js's shaders", () => {
  const map = new THREE.Texture();
  const basic = () => new THREE.MeshBasicMaterial({ map, alphaTest: 0.5 });
  const all: [string, THREE.Material, string[]][] = [
    ['billboard', fieldOutputs(billboardMaterial(map).material, { polygonId: 0, fog: true, actor: true }), ['gl_FragDepth', 'uPaletteDarkness > 0.0', 'pc_fragField = uFieldId']],
    ['reflection', fieldOutputs(reflectionMaterial(map).material, { polygonId: 0, fog: true, actor: true }), ['gl_FragDepth', 'pc_fragField = uFieldId']],
    ['opaque texels', fieldOutputs(basic(), { polygonId: 1, fog: true, texels: 'opaque' }), ['254.5', 'pc_fragField = uFieldId']],
    ['blended texels', fieldOutputs(basic(), { polygonId: 1, fog: true, texels: 'blend' }), ['dsTexelAlpha', 'pc_fragField = uFieldId']],
    ['cutaway', fieldOutputs(basic(), { polygonId: 1, fog: true, cutaway: true }), ['uniform vec3 uCutaway[3]', 'pc_fragField = uFieldId']],
    ['water bed', fieldOutputs(basic(), { polygonId: 1, fog: true, water: WATER.bed }), ['uBedShift', 'pc_fragField = uFieldId']],
    ['cast shadow', shadows().show([map])[0]!, ['uDark *', 'pc_fragField = uFieldId']],
  ];
  for (const [name, material, text] of all) {
    const { vertexShader, fragmentShader } = compile(material);
    for (const t of text) expect(vertexShader + fragmentShader, name).toContain(t);
  }
});

const disposed = (m: THREE.Material) => {
  const seen = { yes: false };
  m.addEventListener('dispose', () => (seen.yes = true));
  return seen;
};

it('a footprint keeps the program for the next one: the last material goes only when another has it, or with the map', async () => {
  const id = 'fixture:FLDEFF_FOOTPRINT' as Id;
  const model = 'fixture:footprint' as Id;
  const reg = {
    fieldEffects: new Map([[id, { id, name: 'FOOTPRINT_SAND_NORTH', model }]]),
    models: new Map([[model, { id: model, gltf: 'fixture:footprint.gltf' }]]),
    textureAnimations: new Map(),
  } as unknown as Registries;
  const scene = new THREE.Scene();
  const source = fieldOutputs(new THREE.MeshBasicMaterial(), { polygonId: 0, fog: true });
  const mesh = () => Promise.resolve(new THREE.Mesh(new THREE.PlaneGeometry(16, 16), source));
  const assets = { model: () => Promise.resolve({ scene: new THREE.Group(), animations: [] }) } as unknown as AssetCache;
  const effects = new FieldEffects(scene, reg, assets, mesh, { stub: () => {} }, (what) => (e) => {
    throw new Error(what, { cause: e });
  });
  const camera = new THREE.PerspectiveCamera();
  const show = async (...keys: number[]) => add(keys, true);
  const add = async (keys: number[], inView: boolean) => {
    effects.update(keys.map((key) => ({ key, effect: id, prev: [0, 0, 0], cur: [0, 0, 0], tick: 0, facing: 'down' }) as unknown as EffectView), 1, new THREE.Color(1, 1, 1), camera);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    const meshes = scene.children as THREE.Mesh[];
    if (inView) for (const m of meshes) m.onBeforeRender({} as THREE.WebGLRenderer, scene, camera, m.geometry, m.material as THREE.Material, null as unknown as THREE.Group);
    return meshes.map((m) => m.material as THREE.Material);
  };
  const first = disposed((await show(1))[0]!);
  await show();
  expect(scene.children).toHaveLength(0);
  expect(first.yes).toBe(false);
  const second = disposed((await show(2))[0]!);
  await show();
  // One is enough to hold the program.
  expect([first.yes, second.yes]).toEqual([true, false]);
  // Tracks of someone out of view have no program to keep, and do not take the place of one that has.
  const unseen = disposed((await add([3], false))[0]!);
  await show();
  expect([second.yes, unseen.yes]).toEqual([false, true]);
  effects.clear();
  expect(second.yes).toBe(true);
});

it("a character's shadow keeps the program as its sprite sheet changes and while nobody casts one", () => {
  const { casts, show } = shadows();
  const walking = disposed(show([new THREE.Texture()])[0]!);
  const cycling = disposed(show([new THREE.Texture()])[0]!);
  expect(walking.yes).toBe(false);
  expect(show([])).toEqual([]);
  expect([walking.yes, cycling.yes]).toEqual([true, false]);
  casts.dispose();
  expect(cycling.yes).toBe(true);
});

it('the particles in the air and the lamps keep their programs from one place to the next', () => {
  const renderer = { render: () => {} } as unknown as THREE.WebGLRenderer;
  const camera = new THREE.PerspectiveCamera();
  const depth = new THREE.Texture();
  const last = (of: Particles | LampGlows) => ((of as unknown as { scene: THREE.Scene }).scene.children.at(-1) as THREE.Mesh).material as THREE.Material;

  const air = new Particles();
  const ground = new GroundMap();
  const kind = (name: string) => ({ name, count: 4, color: [1, 1, 1], drift: [0, 0, 0], wander: 0, size: 1, alpha: 1, shape: 0, additive: false }) as unknown as ParticleKind;
  const fly = (...kinds: ParticleKind[]) => air.draw(renderer, { camera, target: new THREE.Vector3(), kinds, depth, picture: depth, ground, width: 1, height: 1, projScale: 1, persp: true, time: 0, cave: 0 });
  fly(kind('petals'));
  const petals = disposed(last(air));
  fly();
  expect(petals.yes).toBe(false);
  fly(kind('dust'));
  const dust = disposed(last(air));
  fly(kind('petals'));
  expect([petals.yes, dust.yes]).toEqual([true, false]);
  air.dispose();
  expect(dust.yes).toBe(true);

  const lamps = new LampGlows();
  const lamp = (visible: boolean) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ map: new THREE.Texture() }));
    mesh.visible = visible;
    new THREE.Group().add(mesh);
    return [mesh];
  };
  const shine = (glows: THREE.Mesh[]) => lamps.draw(renderer, camera, glows, depth, 1, 1, true, 1);
  shine(lamp(true));
  const street = disposed(last(lamps));
  shine(lamp(false));
  const hidden = disposed(last(lamps));
  shine([]);
  expect([street.yes, hidden.yes]).toEqual([false, true]);
  lamps.dispose();
  expect(street.yes).toBe(true);
});
