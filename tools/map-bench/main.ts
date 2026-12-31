/** The page of `run.ts`: builds the bench's maps with the renderer's own `Chunks`, from files in IndexedDB as in the game. */
import * as THREE from 'three';
import type { AssetSource, Registries } from '@opensinnoh/contracts';
import { AssetCache } from '../../packages/render/src/assets.ts';
import { MapWorker } from '../../packages/render/src/bake/client.ts';
import { groundReach, viewToWorld } from '../../packages/render/src/camera.ts';
import { ceilingsFor } from '../../packages/render/src/ceilings.ts';
import { Chunks, type ChunkField } from '../../packages/render/src/chunks.ts';
import { lightAt } from '../../packages/render/src/lighting.ts';
import { Materials } from '../../packages/render/src/materials.ts';
import { batchedReader, connect, openDb, putFiles, storedFiles } from '../../packages/app/src/store.ts';
import { city, SCENES, type BenchScene, type Data } from './scenes.ts';

declare const __PACKS__: { id: string; data: Data; files: string[] }[];

/** The pack of the made-up city; each pack is stored under its id. */
const CITY = 'bench';
/** World units a frame: a bicycle at 60 Hz (16 tiles a second). */
const PACE = 16 * 16 / 60;
const data: Data = { newGame: [] };
let registries: Registries;
let read: (key: string, path: string) => Promise<Blob | undefined>;

async function setup(): Promise<void> {
  const files = new Map([...__PACKS__.map((p) => p.id), CITY].map((id) => [id, new Map<string, Uint8Array>()]));
  for (const p of __PACKS__) {
    for (const [kind, records] of Object.entries(p.data)) if (Array.isArray(records)) (data[kind] ??= []).push(...records);
    await Promise.all(p.files.map(async (f) => files.get(p.id)!.set(f, new Uint8Array(await (await fetch(`/packs/${p.id}/${f}`)).arrayBuffer()))));
  }
  await city((path, bytes) => files.get(CITY)!.set(path, bytes), data);
  const kinds = new Map<string, Map<string, unknown>>();
  registries = new Proxy({}, { get: (_, kind: string) => kinds.get(kind) ?? kinds.set(kind, new Map((data[kind] ?? []).map((r) => [r.id, r]))).get(kind) }) as Registries;
  const db = await connect(openDb);
  for (const [id, own] of files) await db.use((d) => putFiles(d, id, own));
  read = batchedReader(db);
}

const SOURCE: AssetSource = {
  get: async (ref) => {
    const blob = await read(...(ref.split(':') as [string, string]));
    if (!blob) throw new Error(`no file ${ref}`);
    return blob;
  },
  stored: Object.fromEntries([CITY, ...__PACKS__.map((p) => p.id)].map((id) => [id, storedFiles(id)])),
};

/** What the renderer gives `Chunks`, without the rest of the field. */
class BenchField {
  readonly scene = new THREE.Scene();
  readonly reg = registries;
  readonly state = { tick: 0 } as ChunkField['state'];
  readonly assets = new AssetCache(SOURCE, new MapWorker(SOURCE));
  readonly materials: Materials;
  readonly everyLook = false;
  readonly modelAnimations = new Map();
  readonly stats = { chunkBuilds: 0, doors: 0, doorsPosed: 0 };
  readonly chunks: Chunks;
  readonly stubs: string[] = [];
  lightTemplate!: ChunkField['lightTemplate'];
  lightKey = '';
  fieldCamera!: ChunkField['fieldCamera'];
  camera!: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  reach = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  failure: unknown = null;

  constructor() {
    const animations = registries.textureAnimations;
    const owned = new Set<string>();
    for (const m of registries.models.values()) if (m.animations) this.modelAnimations.set(m.id, m.animations.map((id) => (owned.add(id), animations.get(id)!)));
    this.materials = new Materials(this.assets, [...animations.values()].filter((a) => !owned.has(a.id)), { stub: (k, d) => void this.stubs.push(`${k} ${d}`) });
    this.chunks = new Chunks(this as unknown as ChunkField);
  }

  enter(s: { matrix: string; area: string; camera: string }): void {
    this.chunks.clear();
    const rec = registries.cameras.get(s.camera as never)!;
    this.fieldCamera = rec;
    const tan = Math.tan((rec.fovY / 2) * (Math.PI / 180));
    const [w, h] = [tan * rec.distance * (16 / 9), tan * rec.distance];
    this.camera = rec.projection === 'perspective' ? new THREE.PerspectiveCamera(rec.fovY, 16 / 9, rec.near, rec.far * 1.8) : new THREE.OrthographicCamera(-w, w, h, -h, rec.near, rec.far);
    this.camera.updateProjectionMatrix();
    this.reach = groundReach(this.camera, rec);
    const light = registries.lights.get(registries.areas.get(s.area as never)!.light)!;
    const { template, index } = lightAt(light, 12 * 3600);
    this.lightTemplate = template;
    this.lightKey = `${light.id}#${index}`;
  }

  viewToWorld = () => viewToWorld(this.fieldCamera!);
  failed = () => (e: unknown): never => {
    this.failure ??= e;
    throw e;
  };
  reportOnce = (_key: string, stub: string, detail: string) => void this.stubs.push(`${stub} ${detail}`);

  /** As a frame does: asks for the chunks around a place. */
  update(s: { matrix: string; area: string }, at: readonly number[], step: readonly number[] = [0, 0, 0]): void {
    if (this.failure) throw this.failure;
    const view = { matrix: s.matrix, area: s.area, camera: { cur: at, prev: at.map((v, i) => v - step[i]!) } };
    this.chunks.update(view as never, new THREE.Vector3(...(at as [number, number, number])));
  }

  /** Until every chunk asked for is built, and the renderer has them. */
  async whole(s: { matrix: string; area: string }, at: readonly number[], step?: readonly number[]): Promise<{ view: number; all: number }> {
    const t0 = performance.now();
    let view = NaN;
    for (;;) {
      this.update(s, at, step);
      if (Number.isNaN(view) && !this.chunks.loading()) view = performance.now() - t0;
      if ([...this.chunks.byCell.values()].every((c) => c.group)) return { view, all: performance.now() - t0 };
      await new Promise((r) => setTimeout(r, 8));
    }
  }
}

const canvas = document.getElementById('c') as HTMLCanvasElement;
let renderer: THREE.WebGLRenderer;

/** Lets everything started before end, so that it is not counted in the next step. */
const rest = () => new Promise((r) => setTimeout(r, 120));
async function step<T>(name: string, run: () => T | Promise<T>): Promise<T> {
  await rest();
  performance.mark(`bench:${name}:start`);
  // Its own tasks, whole ones, between the marks.
  await new Promise((r) => setTimeout(r));
  const out = await run();
  await new Promise((r) => setTimeout(r, 30));
  performance.mark(`bench:${name}:end`);
  return out;
}

/** The first frame's work for the chunks in: the characters' index of what is overhead, then the drawing (buffers and textures go to the GPU). */
function look(f: BenchField, at: readonly number[]): void {
  for (const c of f.chunks.byCell.values()) if (c.group) ceilingsFor(c.group).above(at[0]!, at[1]!, at[2]!, true);
}
function draw(f: BenchField, at: readonly number[]): void {
  const back = new THREE.Vector3(0, 0, f.fieldCamera!.distance).applyQuaternion(f.viewToWorld());
  f.camera.position.set(at[0]!, at[1]!, at[2]!).add(back);
  f.camera.quaternion.copy(f.viewToWorld());
  f.camera.updateMatrixWorld();
  renderer.render(f.scene, f.camera);
}

/** A digest of all that is drawn: every mesh's place, arrays and material, whatever order they come in. */
async function digest(f: BenchField): Promise<{ hash: string; meshes: string[] }> {
  const hex = async (bytes: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest('SHA-1', bytes as Uint8Array<ArrayBuffer>))].slice(0, 6).map((b) => b.toString(16).padStart(2, '0')).join('');
  const lines: string[] = [];
  f.scene.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  f.scene.traverse((o) => void ((o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh)));
  for (const m of meshes) {
    const g = m.geometry;
    const from = g.drawRange.start;
    const to = Math.min((g.index ?? g.attributes.position!).count, from + g.drawRange.count);
    const arrays: string[] = [];
    for (const [name, a] of Object.entries(g.attributes).sort(([a], [b]) => (a < b ? -1 : 1))) {
      const v = Float32Array.from({ length: (to - from) * a.itemSize }, (_, i) => a.getComponent(from + Math.floor(i / a.itemSize), i % a.itemSize));
      arrays.push(`${name}${a.itemSize}:${await hex(new Uint8Array(v.buffer))}`);
    }
    const mat = m.material as THREE.MeshBasicMaterial;
    const lit = m.userData.lit as { mask: number; normals: Float32Array; own?: unknown } | undefined;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const s = g.boundingSphere!;
    lines.push([
      m.matrixWorld.elements.map((e) => e.toFixed(3)).join(','), m.renderOrder, mat.name, mat.map?.name.replace(/^blob:.*/, ''), mat.transparent, mat.side, mat.opacity, mat.color.getHexString(), mat.vertexColors, JSON.stringify(mat.userData.fieldOutput), mat.customProgramCacheKey().length,
      g.index ? 'indexed' : '-', ...arrays, lit ? `lit${lit.mask}:${JSON.stringify(lit.own ?? null)}:${await hex(new Uint8Array(Float32Array.from(lit.normals).buffer))}` : '-', JSON.stringify([m.userData.glow, m.userData.cave, m.userData.said]), [s.center.x, s.center.y, s.center.z, s.radius].map((v) => v.toFixed(2)).join(','),
    ].join('|'));
  }
  // What the characters are told of the decks and floors over and under them.
  const probes: string[] = [];
  for (const [cell, c] of [...f.chunks.byCell].sort((a, b) => a[0] - b[0])) {
    const o = c.group!.position;
    const index = ceilingsFor(c.group!);
    for (let x = -250; x < 256; x += 23) for (let z = -250; z < 256; z += 19) {
      const heights: number[] = [];
      index.heightsAt(o.x + x, o.z + z, heights);
      const over = index.above(o.x + x, o.y, o.z + z, (x + z) % 2 === 0);
      probes.push(`${cell} ${x} ${z} ${heights.sort((a, b) => a - b).map((h) => h.toFixed(3)).join()} ${over ? [over.height, ...over.bounds.min.toArray(), ...over.bounds.max.toArray()].map((v) => v.toFixed(3)).join() : '-'}`);
    }
    lines.push(`chunk ${cell} ${JSON.stringify(c.group!.userData.land ?? null)} cards ${(c.group!.userData.cardFeet as THREE.Vector3[]).map((p) => p.toArray().map((v) => v.toFixed(3)).join()).sort().join(';')} doors ${c.built!.doors.map((d) => `${d.tileX},${d.tileZ},${Object.keys(d.clips).join()}`).sort().join(';')} loops ${c.built!.loops.length}`);
  }
  lines.push(`probes ${await hex(new TextEncoder().encode(probes.join('\n')))}`);
  lines.sort();
  return { hash: await hex(new TextEncoder().encode(lines.join('\n'))), meshes: lines };
}

async function picture(f: BenchField, at: readonly number[]): Promise<string> {
  draw(f, at);
  return canvas.toDataURL('image/png');
}

async function run(name: string, check: boolean) {
  const s: BenchScene = SCENES[name]!;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setSize(1280, 720, false);
  // Every buffer on the GPU that is not freed.
  const gl = renderer.getContext();
  let buffers = 0;
  const [create, free] = [gl.createBuffer.bind(gl), gl.deleteBuffer.bind(gl)];
  gl.createBuffer = () => (buffers++, create());
  gl.deleteBuffer = (b) => (buffers--, free(b));
  const f = new BenchField();
  const times: Record<string, { view: number; all: number }> = {};
  const checks: Record<string, unknown> = {};
  // The shaders are compiled before anything is counted: their number depends on the materials, not on how chunks are built.
  const warm = new BenchField();
  warm.enter(s);
  await warm.whole(s, s.from);
  draw(warm, s.from);
  warm.enter(s.away);
  await warm.whole(s.away, s.away.from);
  draw(warm, s.away.from);

  f.enter(s);
  times.load = await step('load', () => f.whole(s, s.from));
  await step('load-look', () => look(f, s.from));
  await step('load-draw', () => draw(f, s.from));
  if (check) checks.load = { ...(await digest(f)), picture: await picture(f, s.from) };
  // Leaves and comes back.
  f.enter(s.away);
  await f.whole(s.away, s.away.from);
  draw(f, s.away.from);
  if (check) checks.away = { ...(await digest(f)), picture: await picture(f, s.away.from) };
  f.enter(s);
  times.revisit = await step('revisit', () => f.whole(s, s.from));
  await step('revisit-look', () => look(f, s.from));
  await step('revisit-draw', () => draw(f, s.from));
  // Walks across the map: the chunks ahead build as it goes.
  const steps = 24;
  const at = (i: number) => s.from.map((v, k) => v + ((s.to[k]! - v) * i) / steps);
  times.walk = { view: 0, all: 0 };
  const before = f.stats.chunkBuilds;
  await step('walk', async () => {
    for (let i = 1; i <= steps; i++) {
      const t = await f.whole(s, at(i));
      times.walk!.view = Math.max(times.walk!.view, t.view);
      times.walk!.all = Math.max(times.walk!.all, t.all);
    }
  });
  await step('walk-look', () => look(f, s.to));
  await step('walk-draw', () => draw(f, s.to));
  if (check) checks.walk = { ...(await digest(f)), picture: await picture(f, s.to) };
  // The same way back at a cyclist's pace, frame by frame as the game draws it: update, characters, draw.
  await step('stroll', async () => {
    const [dx, dz] = [s.from[0] - s.to[0], s.from[2] - s.to[2]];
    const frames = Math.ceil(Math.hypot(dx, dz) / PACE);
    const move = [dx / frames * 2, 0, dz / frames * 2];
    for (let i = 0; i <= frames; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      performance.mark('bench:frame');
      const here = s.to.map((v, k) => v + ((s.from[k]! - v) * i) / frames);
      const part = (name: string, run: () => void) => {
        const start = performance.now();
        run();
        performance.measure(`part:${name}`, { start, end: performance.now() });
      };
      part('update', () => f.update(s, here, move));
      part('look', () => look(f, here));
      part('draw', () => draw(f, here));
    }
    performance.mark('bench:frame');
  });
  if (check) {
    const drawn = buffers;
    for (const field of [f, warm]) field.chunks.clear();
    checks.freed = `${renderer.info.memory.geometries} geometries and ${buffers} buffers left of ${drawn}`;
    console.info(checks.freed);
  }
  return { times, checks, builds: { load: before / 2, walk: f.stats.chunkBuilds - before }, stubs: [...new Set(f.stubs)] };
}

Object.assign(window, { bench: { ready: setup(), run } });
