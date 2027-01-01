/** The patches to three.js's own shaders find their text in the version installed, and few programs come of them. */
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { billboardMaterial, reflectionMaterial } from './billboard.ts';
import { fieldOutputs } from './composite.ts';
import { CastShadows, type Caster } from './enhanced/cast-shadows.ts';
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
  const caster = (texture: THREE.Texture): Caster => ({ key: 'a', texture, at: new THREE.Vector3(), size: 32, footing: { empty: 0, reach: 8 }, feet: new THREE.Vector3(), visible: true, fade: 1, round: new THREE.Object3D() });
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
    ['cutaway', fieldOutputs(basic(), { polygonId: 1, fog: true, cutaway: true }), ['uniform vec3 uCutaway[4]', 'pc_fragField = uFieldId']],
    ['water bed', fieldOutputs(basic(), { polygonId: 1, fog: true, water: WATER.bed }), ['uBedShift', 'pc_fragField = uFieldId']],
    ['cast shadow', shadows().show([map])[0]!, ['uDark *', 'pc_fragField = uFieldId']],
  ];
  for (const [name, material, text] of all) {
    const { vertexShader, fragmentShader } = compile(material);
    for (const t of text) expect(vertexShader + fragmentShader, name).toContain(t);
  }
});

it('the map, props and effects draw with one shader, whatever their texels, colours, water and cutaway are', () => {
  const map = new THREE.Texture();
  const outputs = [{}, { texels: 'opaque' }, { texels: 'blend' }, { cutaway: true }, { water: WATER.bed }, { water: WATER.sea, cutaway: true }] as const;
  const materials = outputs.flatMap((o) => [true, false].map((vertexColors) => fieldOutputs(new THREE.MeshBasicMaterial({ map, vertexColors, alphaTest: 0.5 }), { polygonId: 1, fog: true, ...o })));
  // What three.js reads of a material for its program, and the shader itself.
  expect(new Set(materials.map((m) => [m.customProgramCacheKey(), m.vertexColors, m.alphaTest > 0].join())).size).toBe(1);
  expect(new Set(materials.map((m) => { const { vertexShader, fragmentShader } = compile(m); return vertexShader + fragmentShader; })).size).toBe(1);
  // A blended one is alpha-tested too, and an own patch is a program of its own.
  expect(fieldOutputs(new THREE.MeshBasicMaterial({ transparent: true }), { polygonId: 1, fog: true }).alphaTest).toBeGreaterThan(0);
  expect(shadows().show([map])[0]!.customProgramCacheKey()).not.toBe(materials[0]!.customProgramCacheKey());
});
