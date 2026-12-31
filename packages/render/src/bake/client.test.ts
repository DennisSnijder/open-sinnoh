import type { AssetSource } from '@opensinnoh/contracts';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Answer, Ask } from './map-worker.ts';

class FakeWorker {
  static readonly all: FakeWorker[] = [];
  readonly asked: Ask[] = [];
  onmessage!: (e: { data: Answer }) => void;
  onerror!: (e: { message?: string }) => void;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(ask: Ask) {
    this.asked.push(ask);
  }
  terminate() {}
}
beforeEach(() => {
  FakeWorker.all.length = 0;
  vi.resetModules();
  vi.stubGlobal('Worker', FakeWorker);
});
afterEach(() => vi.unstubAllGlobals());

it('a closed field says nothing more to the worker: it has forgotten the field, and what fails there fails for every field', async () => {
  const { MapWorker } = await import('./client.ts');
  let found!: (file: Blob) => void;
  const field = new MapWorker({ get: () => new Promise<Blob>((resolve) => (found = resolve)) } as AssetSource);
  const [{ asked, onmessage: answered }] = FakeWorker.all as [FakeWorker];
  const answer = (data: Answer) => answered({ data });
  const id = asked[0]!.field;
  // A material: the names in its texture set, then one of them.
  const set = field.set('x:set');
  const texture = vi.fn();
  void set.then(() => field.texture('x:set/a.png')).then(texture, texture);
  // A file the worker wants, which the page is still looking for.
  answer({ field: id, read: 'x:a.gltf' });
  field.close();
  expect(asked.some((a) => 'close' in a)).toBe(false);
  answer({ field: id, ref: 'x:set/index.json', piece: { names: ['a'] } });
  await expect(set).resolves.toEqual(['a']);
  found(new Blob());
  await new Promise((done) => setTimeout(done));
  expect(asked.slice(1)).toEqual([{ field: id, set: 'x:set' }, { field: id, close: true }]);
  expect(texture).not.toHaveBeenCalled();
});

it('a closing field asks for nothing more, so it closes: a texture that came before anyone asked for it is not answered twice', async () => {
  const { MapWorker } = await import('./client.ts');
  const field = new MapWorker({ get: () => Promise.reject(new Error('no file')) } as AssetSource);
  const [{ asked, onmessage: answered }] = FakeWorker.all as [FakeWorker];
  const answer = (data: Answer) => answered({ data });
  const id = asked[0]!.field;
  void field.set('x:first');
  void field.set('x:second');
  answer({ field: id, ref: 'x:early.png', piece: { names: [] } });
  field.close();
  answer({ field: id, ref: 'x:first/index.json', piece: { names: [] } });
  void field.texture('x:early.png');
  answer({ field: id, ref: 'x:second/index.json', piece: { names: [] } });
  expect(asked.at(-1)).toEqual({ field: id, close: true });
});

it('a worker that does not start gets a second try with all it was asked; after that its fields are lost, and the next field has a new one', async () => {
  const { MapWorker } = await import('./client.ts');
  const source = { get: () => Promise.reject(new Error('no file')) } as AssetSource;
  const field = new MapWorker(source);
  const set = field.set('x:set');
  FakeWorker.all[0]!.onerror({});
  expect(FakeWorker.all).toHaveLength(2);
  expect(FakeWorker.all[1]!.asked).toEqual(FakeWorker.all[0]!.asked);
  const lost = expect(set).rejects.toThrow('the map worker failed: it did not start');
  FakeWorker.all[1]!.onerror({});
  await lost;
  await expect(field.set('x:other')).rejects.toThrow('it did not start');
  const next = new MapWorker(source);
  field.close();
  expect(FakeWorker.all).toHaveLength(3);
  const { asked, onmessage: answered } = FakeWorker.all[2]!;
  expect(asked).toHaveLength(1);
  // It runs: what fails in it now is no start to try again.
  answered({ data: { field: asked[0]!.field, ref: 'x:set/index.json', piece: { names: [] } } });
  const other = expect(next.set('x:other')).rejects.toThrow('the map worker failed: boom');
  FakeWorker.all[2]!.onerror({ message: 'boom' });
  await other;
  expect(FakeWorker.all).toHaveLength(3);
});

it('closes unconsumed early ImageBitmaps on pruneEarly() and close(), and tells the worker to forget them', async () => {
  const { MapWorker } = await import('./client.ts');
  const field = new MapWorker({ get: () => Promise.reject(new Error('no file')) } as AssetSource);
  const [{ asked, onmessage: answered }] = FakeWorker.all as [FakeWorker];
  const answer = (data: Answer) => answered({ data });
  const id = asked[0]!.field;
  const alphas = { opaque: true, partial: false, clear: false };
  const closeA = vi.fn();
  const closeB = vi.fn();
  const closeLate = vi.fn();

  // Proactive textures/rigs arrive before anyone asks; pruneEarly closes all unconsumed bitmaps,
  // but only sends `forget` for refs not already held by the page's cache (preventing re-decode churn).
  const closeDup = vi.fn();
  answer({ field: id, ref: 'x:a.png', piece: { image: { close: closeA } as unknown as ImageBitmap, alphas } });
  answer({ field: id, ref: 'x:dup.png', piece: { image: { close: closeDup } as unknown as ImageBitmap, alphas } });
  answer({ field: id, ref: 'x:r.gltf', piece: { rig: null } });
  field.pruneEarly({ texture: (ref) => ref === 'x:dup.png', rig: () => false });
  expect(closeA).toHaveBeenCalledTimes(1);
  expect(closeDup).toHaveBeenCalledTimes(1);
  expect(asked.at(-1)).toEqual({ field: id, forget: { textures: ['x:a.png'], rigs: ['x:r.gltf'] } });

  // An early bitmap still waiting at close() is closed, and any bitmap arriving while closing is closed immediately.
  void field.set('x:wait');
  answer({ field: id, ref: 'x:b.png', piece: { image: { close: closeB } as unknown as ImageBitmap, alphas } });
  field.close();
  expect(closeB).toHaveBeenCalledTimes(1);
  answer({ field: id, ref: 'x:late.png', piece: { image: { close: closeLate } as unknown as ImageBitmap, alphas } });
  expect(closeLate).toHaveBeenCalledTimes(1);
  answer({ field: id, ref: 'x:wait/index.json', piece: { names: [] } });
  expect(asked.at(-1)).toEqual({ field: id, close: true });
});
