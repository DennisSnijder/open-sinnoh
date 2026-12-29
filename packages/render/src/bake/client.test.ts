import type { AssetSource } from '@opensinnoh/contracts';
import { afterEach, expect, it, vi } from 'vitest';
import type { Answer, Ask } from './map-worker.ts';

afterEach(() => vi.unstubAllGlobals());

it('a closed field says nothing more to the worker: it has forgotten the field, and what fails there fails for every field', async () => {
  const asked: Ask[] = [];
  let answer!: (a: Answer) => void;
  vi.stubGlobal('Worker', class {
    onmessage!: (e: { data: Answer }) => void;
    constructor() {
      answer = (data) => this.onmessage({ data });
    }
    postMessage(ask: Ask) {
      asked.push(ask);
    }
  });
  const { MapWorker } = await import('./client.ts');
  let found!: (file: Blob) => void;
  const field = new MapWorker({ get: () => new Promise<Blob>((resolve) => (found = resolve)) } as AssetSource);
  const id = (asked[0] as { field: number }).field;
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
