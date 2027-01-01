/**
 * Regression tests for render GPU/heap lifecycle fixes:
 * - active-set scoping in Materials.animate() so unloaded areas do not burn CPU or break fieldAs caching;
 * - safe LRU pruning across Materials, AssetCache, and Baker (including worker re-fetch after eviction);
 * - explicit material/geometry disposal in FieldEffects, Actors, FeatureModels, DistortionProps, and EnhancedPipeline.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssetRef, AssetSource, Registries, TextureAnimation } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { AssetCache, collectTreeRefs } from './assets.ts';
import { Baker } from './bake/bake.ts';
import type { MapWorker } from './bake/client.ts';
import { readGltf } from './bake/gltf.ts';
import { Chunks } from './chunks.ts';
import { DistortionProps } from './distortion/index.ts';
import { FieldEffects } from './effects.ts';
import { FeatureModels } from './gyms/index.ts';
import { Materials, withTranslucentParts } from './materials.ts';
import { Actors } from './actors.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const stubLog = { stub: () => {} };

function dataTex(rgba: [number, number, number, number] = [255, 255, 255, 255]): THREE.DataTexture {
  const data = new Uint8Array(16);
  for (let i = 0; i < 16; i += 4) data.set(rgba, i);
  return new THREE.DataTexture(data, 2, 2);
}

describe('Materials active-set animation and pruning', () => {
  it('reads no picture of a field that goes away while its materials load', async () => {
    const closed = new Set<unknown>();
    vi.stubGlobal('createImageBitmap', async () => {
      const image = { width: 1, height: 1, close: () => closed.add(image) };
      return image;
    });
    const read: unknown[] = [];
    vi.stubGlobal('OffscreenCanvas', class {
      getContext() {
        return {
          drawImage: (image: unknown) => {
            if (closed.has(image)) throw new Error('The image source is detached');
            read.push(image);
          },
          getImageData: () => ({ data: new Uint8ClampedArray(4) }),
        };
      }
    });
    let second!: (b: Blob) => void;
    const assets = new AssetCache({
      get: (ref) => (ref.endsWith('index.json') ? Promise.resolve(new Blob(['["a__p","b__p"]'])) : ref.endsWith('b__p.png') ? new Promise<Blob>((r) => (second = r)) : Promise.resolve(new Blob())),
    });
    const frames: TextureAnimation = { id: 'p:SEA' as Id, kind: 'frames', texture: 'a', frames: [{ texture: 'a', ticks: 1 }, { texture: 'b', ticks: 1 }] };
    const materials = new Materials(assets, [], stubLog);
    const source = Object.assign(new THREE.MeshStandardMaterial({ transparent: true }), { name: 'sea', userData: { lantern: { texture: 'a', palette: 'p', alpha: 31 } } });
    const settled = vi.fn();
    materials.convert(source, 'p:set' as AssetRef, false, [frames]).then(settled, settled);
    await vi.waitFor(() => expect(second).toBeDefined());
    await new Promise((r) => setTimeout(r));
    // As `Field.dispose` does (a save is loaded, the game is reset): the first picture is closed, the second still on its way.
    materials.dispose();
    assets.dispose();
    await vi.waitFor(() => expect(closed.size).toBe(1));
    second(new Blob());
    await vi.waitFor(() => expect(closed.size).toBe(2));
    await new Promise((r) => setTimeout(r));
    expect(settled).not.toHaveBeenCalled();
    expect(read).toEqual([]);
  });

  it('skips inactive animated and fading materials when an active set is given, and restores exact state on re-entry', async () => {
    const materials = new Materials(new AssetCache({ get: () => Promise.reject(new Error('no assets')) }), [], stubLog);
    const scroll: TextureAnimation = { id: 'p:WATER' as Id, kind: 'scroll', material: 'water', frames: 4, translateS: 0, translateT: [0, 0.25, 0.5, 0.75] };
    const fade: TextureAnimation = { id: 'p:FALL' as Id, kind: 'alpha', material: 'fall', alpha: [31, 16, 0] };
    const waterSrc = Object.assign(new THREE.MeshStandardMaterial({ map: dataTex() }), { name: 'water', userData: { lantern: { alpha: 31 } } });
    const fallSrc = Object.assign(new THREE.MeshStandardMaterial({ map: dataTex() }), { name: 'fall', userData: { lantern: { alpha: 31 } } });

    const water = (await materials.convert(waterSrc, undefined, false, [scroll])) as THREE.MeshBasicMaterial;
    const fall = (await materials.convert(fallSrc, undefined, false, [fade])) as THREE.MeshBasicMaterial;

    // Active: animates and bumps `changes`.
    const active = new Set<THREE.Material>([water, fall]);
    materials.animate(1, [], new Map([[fade.id, 1]]), new Set(), active);
    const afterActive = materials.changes;
    expect(afterActive).toBeGreaterThan(0);
    expect(water.map!.offset.y).toBe(0.25);

    // Inactive (e.g. player walked indoors): neither animates nor bumps `changes`.
    const empty = new Set<THREE.Material>();
    materials.animate(2, [], new Map([[fade.id, 2]]), new Set(), empty);
    materials.animate(3, [], new Map([[fade.id, 0]]), new Set(), empty);
    expect(materials.changes).toBe(afterActive);
    expect(water.map!.offset.y).toBe(0.25);

    // Active again: immediately jumps to the exact current tick.
    materials.animate(3, [], new Map([[fade.id, 2]]), new Set(), active);
    expect(water.map!.offset.y).toBe(0.75);
    expect(fall.visible).toBe(false);
    expect(materials.changes).toBeGreaterThan(afterActive);
  });

  it('prunes least-recently-used non-live materials without dropping shader programs, preserves live cloned textures, and drops stale source references', async () => {
    const materials = new Materials(new AssetCache({ get: () => Promise.reject(new Error('no assets')) }), [], stubLog);
    const scroll: TextureAnimation = { id: 'p:S' as Id, kind: 'scroll', material: 'm', frames: 4, translateS: 0, translateT: [0, 0.25, 0.5, 0.75] };
    const makeMat = (name: string, tex: THREE.Texture, anims: TextureAnimation[] = []) => {
      const src = Object.assign(new THREE.MeshStandardMaterial({ map: tex }), { name, userData: { lantern: { alpha: 31 } } });
      return materials.convert(src, undefined, false, anims);
    };
    const t1 = dataTex();
    const t2 = dataTex();
    const t3 = dataTex();
    const m1 = (await makeMat('m', t1, [scroll])) as THREE.MeshBasicMaterial;
    const m2 = (await makeMat('m2', t2)) as THREE.MeshBasicMaterial;
    const m3 = (await makeMat('m3', t3)) as THREE.MeshBasicMaterial;

    const m1Dispose = vi.spyOn(m1, 'dispose');
    const m1MapDispose = vi.spyOn(m1.map!, 'dispose');
    const m2Dispose = vi.spyOn(m2, 'dispose');

    // Prune to 1 entry with m3 live: m1 and m2 evicted, m1's cloned scroll map disposed,
    // while MeshBasicMaterial itself is left to GC so compiled WebGLPrograms stay pinned.
    const evicted = materials.prune(new Set([m3]), 1);
    expect(evicted.has(m1)).toBe(true);
    expect(evicted.has(m2)).toBe(true);
    expect(evicted.has(m3)).toBe(false);
    expect(m1MapDispose).toHaveBeenCalledTimes(1);
    expect(m1Dispose).not.toHaveBeenCalled();
    expect(m2Dispose).not.toHaveBeenCalled();
    expect(materials.size).toBe(1);

    // Evicted animated material no longer updates.
    const changesBefore = materials.changes;
    materials.animate(2);
    expect(materials.changes).toBe(changesBefore);

    // Live cloned material sharing an `entry.made` texture prevents disposing that texture.
    const mShared = (await makeMat('m', dataTex(), [scroll])) as THREE.MeshBasicMaterial;
    const sharedMapDispose = vi.spyOn(mShared.map!, 'dispose');
    materials.prune(new Set([m3]), 1, new Set([mShared.map!]));
    expect(sharedMapDispose).not.toHaveBeenCalled();

    // pruneSources evicts non-live material whose texture source was evicted by AssetCache.
    const evictedBySource = materials.pruneSources(new Set(), new Set([t3.source]));
    expect(evictedBySource.has(m3)).toBe(true);
    expect(materials.size).toBe(0);
  });

  it('evicts both opaque and translucent companion parts from cache and fading list when pruning a fading material', async () => {
    const materials = new Materials(new AssetCache({ get: () => Promise.reject(new Error('no assets')) }), [], stubLog);
    const fade: TextureAnimation = { id: 'p:F' as Id, kind: 'alpha', material: 'f', alpha: [31, 15, 0] };
    const src = Object.assign(new THREE.MeshStandardMaterial({ map: dataTex() }), { name: 'f', userData: { lantern: { alpha: 31 } } });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), await materials.convert(src, undefined, false, [fade]));
    withTranslucentParts(mesh);
    const part = (mesh.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial;

    const evicted = materials.prune(new Set(), 0);
    expect(evicted.has(mesh.material)).toBe(true);
    expect(evicted.has(part)).toBe(true);
    expect(materials.size).toBe(0);
    const before = materials.changes;
    materials.animate(1, [], new Map([[fade.id, 1]]));
    expect(materials.changes).toBe(before);
  });
});

describe('AssetCache pruning and worker re-fetch safety', () => {
  it('evicts non-live textures in LRU order, closes their ImageBitmaps, preserves clones via THREE.Source, and notifies worker.forget', async () => {
    const closed: string[] = [];
    const forgotten: { textures?: readonly AssetRef[]; rigs?: readonly AssetRef[] }[] = [];
    let loads = 0;
    const worker = {
      texture: async (ref: AssetRef) => {
        loads++;
        return {
          image: { width: 2, height: 2, close: () => closed.push(ref) } as unknown as ImageBitmap,
          alphas: { opaque: true, partial: false, clear: false },
        };
      },
      rig: async () => ({ nodes: [], clips: [] }),
      forget: (what: { textures?: readonly AssetRef[]; rigs?: readonly AssetRef[] }) => forgotten.push(what),
      close: () => {},
    } as unknown as MapWorker;

    const assets = new AssetCache({ get: () => Promise.reject(new Error('unused')) } as AssetSource, worker);
    const a = await assets.texture('p:a.png');
    const b = await assets.texture('p:b.png');
    const c = await assets.texture('p:c.png');
    await assets.rig('p:door.gltf');
    await assets.rig('p:gate.gltf');

    // Touch `a` so `b` becomes oldest; keep a clone of `b` live via its shared `source`.
    await assets.texture('p:a.png');
    const bClone = b.clone();
    const aDispose = vi.spyOn(a, 'dispose');
    const bDispose = vi.spyOn(b, 'dispose');
    const cDispose = vi.spyOn(c, 'dispose');

    // Step 1: prune to 2 textures — `b` is live via clone, `c` is oldest non-live, touched `a` stays.
    const first = assets.prune(new Set([bClone.source]), new Set(), { textures: 2, models: 0, rigs: 1 });
    expect(first.textures).toBe(1);
    expect(cDispose).toHaveBeenCalledTimes(1);
    expect(aDispose).not.toHaveBeenCalled();
    expect(bDispose).not.toHaveBeenCalled();
    expect(first.rigs).toBe(1);
    expect(forgotten).toEqual([{ textures: ['p:c.png'], rigs: ['p:door.gltf'] }]);

    // Step 2: prune to 1 texture — now `a` is evicted while cloned `b` stays live.
    const second = assets.prune(new Set([bClone.source]), new Set(), { textures: 1, models: 0, rigs: 1 });
    expect(second.textures).toBe(1);
    expect(aDispose).toHaveBeenCalledTimes(1);
    expect(bDispose).not.toHaveBeenCalled();
    expect(closed).toEqual(['p:c.png', 'p:a.png']);
    expect(second.evictedSources.has(b.source)).toBe(false);
    expect(forgotten[1]).toEqual({ textures: ['p:a.png'], rigs: [] });

    // Requesting an evicted texture re-fetches cleanly from the worker.
    const loadsBefore = loads;
    const aAgain = await assets.texture('p:a.png');
    expect(loads).toBe(loadsBefore + 1);
    expect(aAgain).not.toBe(a);
    bClone.dispose();
  });

  it('evicts non-live glTF models while keeping models pinned by live geometries or texture sources, closing model ImageBitmaps', () => {
    const assets = new AssetCache({ get: () => Promise.reject(new Error('unused')) } as AssetSource);
    const makeModel = (tag: string) => {
      const closed = vi.fn();
      const tex = new THREE.Texture({ width: 2, height: 2, close: closed } as unknown as ImageBitmap);
      const geom = new THREE.BoxGeometry();
      const mat = new THREE.MeshBasicMaterial({ map: tex });
      const scene = new THREE.Group();
      scene.add(new THREE.Mesh(geom, mat));
      return { loaded: { scene, animations: [] }, geom, tex, mat, closed, tag };
    };
    const mPinnedGeom = makeModel('geom');
    const mPinnedTex = makeModel('tex');
    const mEvict = makeModel('evict');
    const internal = assets as unknown as {
      models: Map<AssetRef, Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>>;
      resolvedModels: Map<AssetRef, { scene: THREE.Group; animations: THREE.AnimationClip[] }>;
    };
    for (const [ref, m] of [['p:evict.gltf', mEvict], ['p:geom.gltf', mPinnedGeom], ['p:tex.gltf', mPinnedTex]] as const) {
      internal.models.set(ref, Promise.resolve(m.loaded));
      internal.resolvedModels.set(ref, m.loaded);
    }
    const geomDispose = vi.spyOn(mEvict.geom, 'dispose');
    const matDispose = vi.spyOn(mEvict.mat, 'dispose');
    const res = assets.prune(new Set([mPinnedTex.tex.source]), new Set([mPinnedGeom.geom]), { textures: 0, models: 0, rigs: 0 });
    expect(res.models).toBe(1);
    expect(geomDispose).toHaveBeenCalledTimes(1);
    expect(matDispose).toHaveBeenCalledTimes(1);
    expect(mEvict.closed).toHaveBeenCalledTimes(1);
    expect(res.evictedSources.has(mEvict.tex.source)).toBe(true);
    expect(assets.sizes().gltfModels).toBe(2);
  });

  it('readGltf image() reads both bufferView and data-URI images cleanly after releasing json/buffers', async () => {
    const raw = new Uint8Array([1, 2, 3, 4]);
    const gltf = JSON.stringify({
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
      bufferViews: [
        { buffer: 0, byteLength: 36 },
        { buffer: 1, byteOffset: 0, byteLength: 4 },
      ],
      buffers: [
        { uri: `data:application/octet-stream;base64,${Buffer.from(new Float32Array(9).buffer).toString('base64')}`, byteLength: 36 },
        { uri: `data:application/octet-stream;base64,${Buffer.from(raw).toString('base64')}`, byteLength: 4 },
      ],
      images: [
        { bufferView: 1, mimeType: 'image/png' },
        { uri: `data:image/png;base64,${Buffer.from([9, 8]).toString('base64')}` },
      ],
    });
    const model = await readGltf(gltf, 'p:m.gltf', () => Promise.reject(new Error('unexpected external read')));
    const b0 = await model.image(0);
    const b1 = await model.image(1);
    expect(b0.type).toBe('image/png');
    expect(new Uint8Array(await b0.arrayBuffer())).toEqual(raw);
    expect(new Uint8Array(await b1.arrayBuffer())).toEqual(new Uint8Array([9, 8]));
  });

  it('Baker re-sends textures and rigs on explicit request or after forget(), and evicts prop models LRU', async () => {
    const sent: { ref: AssetRef; kind: string }[] = [];
    vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close: () => {} }));
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          let fill = '';
          return {
            set fillStyle(v: string) { fill = v; },
            fillRect() {},
            drawImage() {},
            getImageData: (_x: number, _y: number, w: number, h: number) => {
              const data = new Uint8ClampedArray(w * h * 4);
              const px = fill === 'rgb(123 66 189)' ? [123, 66, 189, 255] : [255, 255, 255, 255];
              for (let i = 0; i < data.length; i += 4) data.set(px, i);
              return { data, width: w, height: h };
            },
          };
        }
      },
    );
    const minimalGltf = JSON.stringify({
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
      bufferViews: [{ buffer: 0, byteLength: 36 }],
      buffers: [{ uri: `data:application/octet-stream;base64,${Buffer.from(new Float32Array(9).buffer).toString('base64')}`, byteLength: 36 }],
    });
    const reads = new Map<AssetRef, number>();
    const baker = new Baker(
      async (ref) => {
        reads.set(ref, (reads.get(ref) ?? 0) + 1);
        return new Blob([ref.endsWith('.gltf') ? minimalGltf : 'png']);
      },
      (ref, piece) => sent.push({ ref, kind: 'image' in piece ? 'texture' : 'rig' in piece ? 'rig' : 'set' }),
    );

    // Initial proactive texture + rig send.
    await baker.texture('p:t.png');
    await baker.rig('p:m.gltf');
    expect(sent).toEqual([{ ref: 'p:t.png', kind: 'texture' }, { ref: 'p:m.gltf', kind: 'rig' }]);

    // Repeat non-forced call is deduped.
    await baker.texture('p:t.png');
    await baker.rig('p:m.gltf');
    expect(sent).toHaveLength(2);

    // Explicit page request (`sendTexture`/`sendRig`) always re-sends so page never hangs.
    await baker.sendTexture('p:t.png');
    await baker.sendRig('p:m.gltf');
    expect(sent).toHaveLength(4);

    // After `forget()`, proactive calls re-send too.
    baker.forget({ textures: ['p:t.png'], rigs: ['p:m.gltf'] });
    await baker.texture('p:t.png');
    await baker.rig('p:m.gltf');
    expect(sent).toHaveLength(6);

    // Prop LRU evicts oldest props past KEPT_PROPS (96), forcing a re-read of prop 0.
    const light = { lights: [null, null, null, null] as [null, null, null, null], diffuse: [1, 1, 1] as [number, number, number], ambient: [0, 0, 0] as [number, number, number], specular: [0, 0, 0] as [number, number, number], emission: [0, 0, 0] as [number, number, number] };
    for (let i = 0; i < 100; i++) {
      await baker.bake({
        chunk: `c${i}`,
        origin: [0, 0, 0],
        models: { land: { gltf: 'p:land.gltf', animations: [] }, prop: { gltf: `p:prop_${i}.gltf` as AssetRef, animations: [] } },
        animations: [],
        land: { model: 'land', sets: {}, colours: 'own', sides: [], goesOn: false },
        props: { sets: {}, colours: 'own', placed: [{ model: 'prop', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }], moving: [] },
        light,
        view: { x: 0, y: 0, z: 0, w: 1 },
        cards: null,
        glows: false,
        caves: false,
        tops: false,
      });
    }
    expect(reads.get('p:prop_0.gltf')).toBe(1);
    await baker.rig('p:prop_0.gltf');
    // Prop 0 was evicted from Baker.models, so requesting it again re-reads it instead of retaining all 100 props.
    expect(reads.get('p:prop_0.gltf')).toBe(2);
  });
});

describe('Explicit GPU disposal in effects, actors, gyms, and distortion props', () => {
  it('disposes billboard SpriteMaterial when FieldEffects removes an effect', async () => {
    const scene = new THREE.Scene();
    const baseTex = dataTex();
    const assets = { texture: async () => baseTex } as unknown as AssetCache;
    const reg = {
      fieldEffects: new Map([['p:GRASS' as Id, { id: 'p:GRASS' as Id, name: 'TALL_GRASS', sprite: 'p:S' as Id }]]),
      sprites: new Map([['p:S' as Id, { id: 'p:S' as Id, atlas: 'p:s.png' as AssetRef, frameSize: 16, animations: { 'stand-down': [{ frame: 0, ticks: 1 }] } }]]),
    } as unknown as Registries;
    const effects = new FieldEffects(scene, reg, assets, async () => new THREE.Group(), stubLog, () => (e) => { throw e; });
    const camera = new THREE.PerspectiveCamera();
    const light = new THREE.Color(1, 1, 1);

    effects.update([{ key: 1, effect: 'p:GRASS' as Id, prev: [0, 0, 0], cur: [0, 0, 0], tick: 0 }], 0, light, camera);
    await vi.waitFor(() => expect(scene.children.length).toBe(1));
    const sprite = scene.children[0] as THREE.Sprite;
    const matDispose = vi.spyOn(sprite.material, 'dispose');
    const texDispose = vi.spyOn(sprite.material.map!, 'dispose');

    effects.update([], 0, light, camera);
    expect(scene.children.length).toBe(0);
    expect(matDispose).toHaveBeenCalledTimes(1);
    expect(texDispose).toHaveBeenCalledTimes(1);
  });

  it('disposes emote and bubble SpriteMaterials when Actors removes them', async () => {
    const scene = new THREE.Scene();
    const baseTex = dataTex();
    const assets = { texture: async () => baseTex } as unknown as AssetCache;
    const spriteRec = { id: 'p:HERO' as Id, atlas: 'p:hero.png' as AssetRef, frameSize: 32, animations: { 'stand-down': [{ frame: 0, ticks: 1 }] } };
    const markRec = { id: 'p:MARK' as Id, atlas: 'p:mark.png' as AssetRef, frameSize: 16, animations: { 'stand-down': [{ frame: 0, ticks: 1 }] } };
    const reg = {
      newGame: new Map([['p:ng' as Id, { exclamationSprite: 'p:MARK' as Id }]]),
      sprites: new Map([['p:HERO' as Id, spriteRec], ['p:MARK' as Id, markRec]]),
      fieldEffects: new Map(),
    } as unknown as Registries;
    const camera = new THREE.PerspectiveCamera(45, 4 / 3, 1, 1000);
    camera.position.set(0, 100, 100);
    camera.lookAt(0, 0, 0);
    const actors = new Actors({
      scene,
      reg,
      state: { tick: 0 } as never,
      assets,
      debug: { spritesOnly: false, kept: true },
      chunks: { byCell: new Map() },
      grid: { behaviour: () => 'NONE', heightAt: () => 0, blocked: () => false } as never,
      stats: { chunkBuilds: 0 },
      camera,
      enhancedCamera: false,
      billboardColor: new THREE.Color(1, 1, 1),
      playerRoll: 0,
      reachOf: () => ({ ds: 0, view: 0 }),
      modelObject: async () => new THREE.Group(),
      failed: () => (e) => { throw e; },
      reportOnce: () => {},
    });
    await vi.waitFor(() => expect(actors.loading()).toBe(false));

    const actor = { localId: 1, sprite: 'p:HERO' as Id, prev: [0, 0, 0] as [number, number, number], cur: [0, 0, 0] as [number, number, number], visible: true, facing: 'down' as const, anim: 'stand' as const, animTick: 0, emote: true, bubble: { sprite: 'p:MARK' as Id, frame: 0, rise: 0 } };
    const view = { actors: [actor], previews: [], effects: [] } as never;
    actors.draw(view, 0);
    await vi.waitFor(() => expect(actors.loading()).toBe(false));
    actors.draw(view, 0);

    const sprites = scene.children.filter((c): c is THREE.Sprite => c instanceof THREE.Sprite && c.renderOrder === 10);
    expect(sprites).toHaveLength(2); // emote + bubble
    const matDisposes = sprites.map((s) => vi.spyOn(s.material, 'dispose'));

    actors.draw({ actors: [{ ...actor, emote: false, bubble: undefined }], previews: [], effects: [] } as never, 0);
    for (const spy of matDisposes) expect(spy).toHaveBeenCalledTimes(1);
    actors.dispose();
  });

  it("keeps a gym light's and a Distortion World prop's texture moving, which they draw on materials of their own", async () => {
    const beam: TextureAnimation = { id: 'p:BEAM' as Id, kind: 'scroll', material: 'beam', frames: 4, translateS: 0, translateT: [0, 0.25, 0.5, 0.75] };
    const portal: TextureAnimation = { ...beam, id: 'p:PORTAL' as Id, material: 'portal' };
    const materials = new Materials(new AssetCache({ get: () => Promise.reject(new Error('no assets')) }), [beam, portal], stubLog);
    const load = async (name: string) => new THREE.Mesh(new THREE.BoxGeometry(), await materials.convert(Object.assign(new THREE.MeshStandardMaterial({ map: dataTex() }), { name, userData: { lantern: { alpha: 31 } } }), undefined, false));
    const failed = () => (e: unknown) => { throw e; };
    const scene = new THREE.Scene();
    new FeatureModels(scene, () => load('beam'), () => load('beam'), failed).update({ models: [{ key: 'beam', model: 'p:B' as Id, position: [0, 0, 0], rotation: [0, 0, 0], light: true }] }, 1, 0);
    new DistortionProps(scene, { props: { portal: { model: 'p:P' as Id } } } as never, () => load('portal'), failed).update([{ key: 'portal', prop: 'portal', prev: [0, 0, 0], cur: [0, 0, 0], opacity: 31 }] as never, 1, 0);
    await vi.waitFor(() => expect(scene.children).toHaveLength(2));
    const maps = scene.children.map((c) => ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).map!);
    const live = new Set<THREE.Material>();
    collectTreeRefs(scene, live, null);

    materials.animate(1, [], new Map(), new Set(), live);
    expect(maps.map((m) => m.offset.y)).toEqual([0.25, 0.25]);

    // Nor does a prune take the shared materials away from under them.
    materials.prune(live, 0);
    materials.animate(2, [], new Map(), new Set(), live);
    expect(maps.map((m) => m.offset.y)).toEqual([0.5, 0.5]);
  });

  it('disposes cloned materials on remove and geometries on cancelled async loads in FeatureModels and DistortionProps', async () => {
    const scene = new THREE.Scene();
    let resolveProp!: (o: THREE.Object3D) => void;
    const features = new FeatureModels(
      scene,
      () => new Promise((r) => (resolveProp = r)),
      async () => new THREE.Group(),
      () => (e) => { throw e; },
    );
    // Start load, then cancel via map load bump before resolution.
    features.update({ models: [{ key: 'beam', prop: 'p:B' as Id, position: [0, 0, 0], rotation: [0, 0, 0], light: true }] }, 1, 0);
    features.update({ models: [] }, 2, 0);
    const cancelledMesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    const cancelledGeomDispose = vi.spyOn(cancelledMesh.geometry, 'dispose');
    resolveProp(cancelledMesh);
    await new Promise((r) => setTimeout(r));
    expect(cancelledGeomDispose).toHaveBeenCalledTimes(1);

    // Live light model clones material and disposes clone on remove.
    features.update({ models: [{ key: 'beam2', prop: 'p:B' as Id, position: [0, 0, 0], rotation: [0, 0, 0], light: true }] }, 2, 0);
    const liveMesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    const baseMat = liveMesh.material;
    resolveProp(liveMesh);
    await new Promise((r) => setTimeout(r));
    expect(liveMesh.material).not.toBe(baseMat);
    const clonedDispose = vi.spyOn(liveMesh.material, 'dispose');
    features.update({ models: [] }, 2, 0);
    expect(clonedDispose).toHaveBeenCalledTimes(1);

    // DistortionProps: clones materials via own() and disposes clones on remove, plus geometries on cancel.
    let resolveDw!: (o: THREE.Object3D) => void;
    const dwProps = new DistortionProps(
      scene,
      { props: { portal: { model: 'p:P' as Id } } } as never,
      () => new Promise((r) => (resolveDw = r)),
      () => (e) => { throw e; },
    );
    dwProps.update([{ key: 'p1', prop: 'portal', prev: [0, 0, 0], cur: [0, 0, 0], opacity: 31 }], 1, 0);
    const dwMesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    const dwBase = dwMesh.material;
    resolveDw(dwMesh);
    await new Promise((r) => setTimeout(r));
    expect(dwMesh.material).not.toBe(dwBase);
    const dwMatDispose = vi.spyOn(dwMesh.material, 'dispose');
    dwProps.update([], 1, 0);
    expect(dwMatDispose).toHaveBeenCalledTimes(1);
  });

  it('detaches the webglcontextrestored listener in enhancedPrograms so temporary rehearsal pipelines are not pinned', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    const { enhancedPrograms } = await import('./enhanced/pipeline.ts');
    const { visualStyleConfig } = await import('./enhanced/config.ts');
    const listeners = new Set<EventListenerOrEventListenerObject>();
    const domElement = {
      addEventListener: (_: string, fn: EventListenerOrEventListenerObject) => listeners.add(fn),
      removeEventListener: (_: string, fn: EventListenerOrEventListenerObject) => listeners.delete(fn),
    };
    const fakeRenderer = {
      domElement,
      getDrawingBufferSize: (v: THREE.Vector2) => v.set(256, 192),
      getPixelRatio: () => 1,
      getSize: (v: THREE.Vector2) => v.set(256, 192),
      capabilities: { maxTextures: 16, isWebGL2: true },
    } as unknown as THREE.WebGLRenderer;

    const rehearsals = enhancedPrograms(fakeRenderer, visualStyleConfig('cinematic', true, false)!);
    expect(rehearsals.length).toBeGreaterThan(0);
    expect(listeners.size).toBe(0);
    for (const r of rehearsals) {
      r.target?.dispose();
      r.cleanup?.();
    }
  });

  it('Chunks.pruneConverted drops evicted material aliases and Chunks.liveSources pins door/heal textures', () => {
    const chunks = new Chunks({} as never);
    const mKeep = new THREE.MeshBasicMaterial();
    const mEvict = new THREE.MeshBasicMaterial();
    const pinned = dataTex();
    const internal = chunks as unknown as {
      converted: Map<number, Promise<THREE.Material>>;
      convertedResolved: Map<number, THREE.Material>;
      byCell: Map<number, { cell: number; group: THREE.Group | null; built: { group: THREE.Group; pinnedTextures: THREE.Texture[]; doors: never[]; loops: never[]; posed: never[]; healBalls: never[]; elevators: never[]; ownedMaterials: THREE.Material[]; ownedTextures: THREE.Texture[]; mixers: THREE.AnimationMixer[] } | null; cancelled: boolean; started: boolean }>;
    };
    internal.converted.set(1, Promise.resolve(mKeep));
    internal.convertedResolved.set(1, mKeep);
    internal.converted.set(2, Promise.resolve(mEvict));
    internal.convertedResolved.set(2, mEvict);
    internal.byCell.set(0, {
      cell: 0,
      group: new THREE.Group(),
      built: { group: new THREE.Group(), pinnedTextures: [pinned], doors: [], loops: [], posed: [], healBalls: [], elevators: [], ownedMaterials: [], ownedTextures: [], mixers: [] },
      cancelled: false,
      started: true,
    });

    const sources = new Set<THREE.Texture['source']>();
    chunks.liveSources(sources);
    expect(sources.has(pinned.source)).toBe(true);

    chunks.pruneConverted(new Set([mEvict]));
    expect(internal.converted.has(1)).toBe(true);
    expect(internal.converted.has(2)).toBe(false);
    expect(internal.convertedResolved.has(2)).toBe(false);
  });
});
