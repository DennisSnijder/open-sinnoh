import { readdirSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { AssetCache, objectsOf } from '../assets.ts';
import { meshesOf } from '../lit.ts';
import { landOf } from './bake.ts';
import type { MapWorker } from './client.ts';
import { meant, moved, sphereOf, type Attribute, type Geometry, type Numbers } from './geometry.ts';
import { readGltf, worldOf } from './gltf.ts';

const PACKS = new URL('../../../../packs/', import.meta.url);
const models = readdirSync(PACKS, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.gltf') && !f.includes('node_modules'));

// three's FileLoader (a glTF's buffer) reports progress with the browser's ProgressEvent.
globalThis.ProgressEvent ??= class extends Event {} as unknown as typeof ProgressEvent;

/** A model of the packs, its buffer in it and without its pictures, which Node cannot decode. */
function packed(path: string): string {
  const at = new URL(path, PACKS);
  const json = JSON.parse(readFileSync(at, 'utf8')) as { buffers?: { uri: string }[]; images?: unknown; textures?: unknown; materials?: { pbrMetallicRoughness?: { baseColorTexture?: unknown } }[] };
  delete json.images;
  delete json.textures;
  for (const m of json.materials ?? []) delete m.pbrMetallicRoughness?.baseColorTexture;
  for (const b of json.buffers ?? []) if (!b.uri.startsWith('data:')) b.uri = `data:application/octet-stream;base64,${readFileSync(new URL(b.uri, at)).toString('base64')}`;
  return JSON.stringify(json);
}
const read = (text: string) => readGltf(text, 'x:model.gltf', () => Promise.reject(new Error('no other file')));
const load = (text: string) => new GLTFLoader().parseAsync(text, '');

const values = (a: Attribute) => Array.from({ length: a.array.length }, (_, i) => meant(a)(i));
const plain = (g: THREE.BufferGeometry): Geometry => Object.fromEntries(Object.entries(g.attributes).map(([name, a]) => [name, { array: a.array as Numbers, itemSize: a.itemSize, normalized: a.normalized }]));

/** Reads a glTF both ways, each mesh where it stands, and expects the same numbers, not close ones. */
async function same(text: string): Promise<number> {
  const [mine, { scene }] = await Promise.all([read(text), load(text)]);
  scene.updateMatrixWorld(true);
  const theirs = meshesOf(scene);
  expect(mine.meshes.length).toBe(theirs.length);
  for (const [i, mesh] of theirs.entries()) {
    const g = (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()).applyMatrix4(mesh.matrixWorld);
    const of = moved(mine.meshes[i]!.geometry, worldOf(mine.meshes[i]!));
    expect(Object.keys(of).sort()).toEqual(Object.keys(g.attributes).sort());
    for (const [name, a] of Object.entries(plain(g))) expect(values(of[name]!)).toEqual(values(a));
    g.computeBoundingSphere();
    expect(sphereOf(of.position!.array)).toEqual([...g.boundingSphere!.center.toArray(), g.boundingSphere!.radius]);
    const { name, color, blend, doubleSided, extras } = mine.meshes[i]!.material;
    const src = mesh.material as THREE.MeshStandardMaterial;
    expect({ name, color: [...color], blend, doubleSided, extras }).toEqual({ name: src.name, color: src.color.toArray(), blend: src.transparent, doubleSided: src.side === THREE.DoubleSide, extras: src.userData.lantern ?? {} });
  }
  return theirs.length;
}

describe("the map worker's glTF reader", () => {
  it("reads the repository's models as three's loader does", async () => {
    let meshes = 0;
    for (const f of models) meshes += await same(packed(f));
    expect(meshes).toBeGreaterThan(100);
  });

  it("reads what other tools write: nested and mirrored nodes, a stride, a sparse accessor, a strip, colours in bytes", async () => {
    const buffer = new ArrayBuffer(4 * 28 + 4 * 4 + 8 + 4 + 12);
    const f = new Float32Array(buffer);
    const [b, s] = [new Uint8Array(buffer), new Uint16Array(buffer)];
    // Position, normal and one more number that nothing reads, for each of four corners.
    [[0, 0, 0], [4, 0.1, 0], [0, 0.3, 4], [4, 0, 4]].forEach((p, i) => f.set([...p, 0.6, 0.8, 0, 7], i * 7));
    b.set([255, 128, 0, 255, 0, 64, 32, 255, 9, 9, 9, 255, 200, 100, 50, 128], 112);
    s.set([0, 1, 2, 3], 64);
    s.set([1], 68);
    f.set([4, 9, 0], 35);
    const uri = `data:application/octet-stream;base64,${Buffer.from(buffer).toString('base64')}`;
    await expect(same(JSON.stringify({
      asset: { version: '2.0' },
      scenes: [{ nodes: [0] }],
      nodes: [
        { matrix: [-1, 0, 0, 0, 0, 0.6, 0.8, 0, 0, -0.8, 0.6, 0, 5, 6, 7, 1], children: [1] },
        { mesh: 0, translation: [1, 2, 3], rotation: [0.1825742, 0.3651484, 0.5477226, 0.7302967], scale: [1, 2, 0.5], children: [2] },
        { translation: [0, 1, 0], mesh: 1 },
      ],
      meshes: [
        { primitives: [{ attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 }, indices: 3, mode: 5, material: 0 }, { attributes: { POSITION: 4, NORMAL: 1 }, indices: 3, mode: 6 }] },
        { primitives: [{ attributes: { POSITION: 0 }, indices: 3, mode: 1 }, { attributes: { POSITION: 0, COLOR_0: 2 }, indices: 5 }] },
      ],
      materials: [{ name: 'a', alphaMode: 'BLEND', doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [0.2, 0.4, 0.6, 0.5] }, extras: { lantern: { lit: true } } }],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 4, type: 'VEC3', min: [0, 0, 0], max: [4, 0.3, 4] },
        { bufferView: 0, byteOffset: 12, componentType: 5126, count: 4, type: 'VEC3' },
        { bufferView: 1, componentType: 5121, normalized: true, count: 4, type: 'VEC4' },
        { bufferView: 2, componentType: 5123, count: 4, type: 'SCALAR' },
        { componentType: 5126, count: 4, type: 'VEC3', min: [0, 0, 0], max: [4, 9, 0], sparse: { count: 1, indices: { bufferView: 3, componentType: 5123 }, values: { bufferView: 4 } } },
        { bufferView: 2, componentType: 5123, count: 3, type: 'SCALAR' },
      ],
      bufferViews: [
        { buffer: 0, byteLength: 112, byteStride: 28 },
        { buffer: 0, byteOffset: 112, byteLength: 16 },
        { buffer: 0, byteOffset: 128, byteLength: 8 },
        { buffer: 0, byteOffset: 136, byteLength: 2 },
        { buffer: 0, byteOffset: 140, byteLength: 12 },
      ],
      buffers: [{ uri, byteLength: buffer.byteLength }],
    }))).resolves.toBe(3);
  });

  it('names what it cannot read', async () => {
    await expect(read(JSON.stringify({ asset: { version: '2.0' }, extensionsRequired: ['KHR_draco_mesh_compression'] }))).rejects.toThrow('glTF x:model.gltf needs KHR_draco_mesh_compression');
  });

  it("moves a model's nodes as three's loader does", async () => {
    const moving = models.filter((f) => /"animations"/.test(readFileSync(new URL(f, PACKS), 'utf8')));
    let poses = 0;
    for (const f of moving) {
      const text = packed(f);
      const [{ rig }, { scene, animations }] = await Promise.all([read(text), load(text)]);
      if (!rig) continue;
      const loaded = (await new AssetCache({ get: () => Promise.reject(new Error('no file')) }, { rig: () => Promise.resolve(rig) } as unknown as MapWorker).rig('x:model.gltf'))!;
      const { root, meshes } = objectsOf(loaded);
      expect(loaded.animations.map((c) => [c.name, c.duration])).toEqual(animations.map((c) => [c.name, c.duration]));
      for (const [i, clip] of animations.entries())
        for (const t of [0, clip.duration * 0.37, clip.duration * 0.9]) {
          const matrices = [[scene, clip, meshesOf(scene)], [root, loaded.animations[i]!, meshes.map((m) => m.mesh)]].map((side) => {
            const [of, own, all] = side as [THREE.Object3D, THREE.AnimationClip, THREE.Mesh[]];
            const mixer = new THREE.AnimationMixer(of);
            mixer.clipAction(own).play().time = t;
            mixer.update(0);
            of.updateMatrixWorld(true);
            const at = all.map((m) => m.matrixWorld.toArray());
            mixer.stopAllAction();
            return at;
          });
          expect(matrices[1]).toEqual(matrices[0]);
          poses++;
        }
    }
    expect(poses).toBeGreaterThan(0);
  });
});

it("a chunk's land leaves out its plain black faces: a cave's dark past the walls (Turnback Cave)", () => {
  const face = (from: number, to: number, grey: number) => {
    const g = new THREE.PlaneGeometry(to - from, to - from).rotateX(-Math.PI / 2).translate((from + to) / 2, 0, (from + to) / 2);
    return plain(g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12).fill(grey), 3)));
  };
  expect(landOf([face(-240, 112, 0.8), face(-256, 240, 0)])).toEqual({ minX: 16, maxX: 368, minZ: 16, maxZ: 368 });
  const bare = face(-240, 112, 0.8);
  delete bare.color;
  expect(landOf([bare, face(100, 200, 0.1)])).toEqual({ minX: 16, maxX: 456, minZ: 16, maxZ: 456 });
});
