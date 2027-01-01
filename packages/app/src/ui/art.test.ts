/** A picture that does not load: it leaves the cache, so the next screen asks again, and is told once. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AssetSource, Registries } from '@opensinnoh/contracts';
import { Art } from './art.ts';

let decodes: boolean;
beforeEach(() => {
  decodes = true;
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal(
    'Image',
    class {
      onload = () => {};
      onerror = () => {};
      set src(_: string) {
        queueMicrotask(() => (decodes ? this.onload() : this.onerror()));
      }
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function art(answers: boolean[]) {
  let asked = 0;
  const source = { get: () => (answers[asked++] ? Promise.resolve(new Blob()) : Promise.reject(new Error('storage lost'))) } as unknown as AssetSource;
  const told: string[] = [];
  return { art: new Art(() => source, () => ({}) as Registries, (e) => told.push(e.message)), told, asked: () => asked };
}

it('is asked for again after a read that failed', async () => {
  const { art: a, told, asked } = art([false, false, true]);
  await expect(a.image('p:card.png')).rejects.toThrow('storage lost');
  await expect(a.url('p:card.png')).rejects.toThrow('storage lost');
  await expect(a.image('p:card.png')).resolves.toBeDefined();
  await a.image('p:card.png');
  expect(asked()).toBe(3);
  expect(told).toEqual(['storage lost']);
});

it('is decoded again after a decode that failed', async () => {
  const { art: a, told } = art([true]);
  decodes = false;
  await expect(a.image('p:card.png')).rejects.toThrow('cannot decode');
  decodes = true;
  await expect(a.image('p:card.png')).resolves.toBeDefined();
  expect(told).toEqual(['ui: cannot decode p:card.png']);
});

it('asks for a canvas it can read back when the cells take an ink, with its first context: later the browser no longer listens', async () => {
  const contexts: [string, CanvasRenderingContext2DSettings | undefined][] = [];
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('document', {
    createElement: (tag: string) => ({
      style: {},
      setAttribute() {},
      getContext: (_: string, settings?: CanvasRenderingContext2DSettings) => {
        contexts.push([tag, settings]);
        return { drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(4) }), putImageData() {} };
      },
    }),
  });
  const ui2d = new Map([['p:ui2d/n', { id: 'p:ui2d/n', atlas: 'p:n.png', cells: [{ x: 0, y: 0, w: 1, h: 1 }] }]]);
  const a = new Art(() => ({ get: () => Promise.resolve(new Blob()) }) as unknown as AssetSource, () => ({ ui2d, newGame: new Map([['p:g', { id: 'p:g' }]]) }) as unknown as Registries, () => {});
  for (const ink of ['muted', undefined] as const) {
    contexts.length = 0;
    a.cells('n', [0], 1, ink);
    await vi.waitFor(() => expect(contexts.length).toBeGreaterThan(0));
    expect(contexts[0]![1]!.willReadFrequently).toBe(ink !== undefined);
  }
});

it('prunes least-recently-used images and blob URLs, keeps URLs backing retained or in-flight images, and re-fetches evicted refs', async () => {
  let seq = 0;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++seq}`);
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  let loads = 0;
  const source = { get: () => { loads++; return Promise.resolve(new Blob()); } } as unknown as AssetSource;
  const a = new Art(() => source, () => ({}) as Registries, () => {});

  // Pure URL entries + two decoded images (`p:3.png` older, `p:4.png` newer).
  const u1 = await a.url('p:1.png');
  const u2 = await a.url('p:2.png');
  await a.image('p:3.png'); // blob:3
  await a.image('p:4.png'); // blob:4
  // Touch p:1.png so p:2.png is oldest URL-only entry.
  await a.url('p:1.png');

  // Prune to 1 image and 2 URLs: p:3.png is evicted from `ready` and blob:3 + u2 are revoked,
  // while blob:4 stays alive (pinned by retained p:4.png) along with touched u1.
  a.prune(2, 1);
  expect(revoke).toHaveBeenCalledWith(u2);
  expect(revoke).toHaveBeenCalledWith('blob:3');
  expect(revoke).not.toHaveBeenCalledWith('blob:4');
  expect(revoke).not.toHaveBeenCalledWith(u1);

  // An in-flight `image()` decode also pins its blob URL against revocation.
  let finishDecode!: () => void;
  vi.stubGlobal(
    'Image',
    class {
      onload = () => {};
      onerror = () => {};
      set src(_: string) {
        finishDecode = () => this.onload();
      }
    },
  );
  const inflight = a.image('p:5.png'); // blob:5
  await vi.waitFor(() => expect(finishDecode).toBeDefined());
  a.prune(0, 0);
  expect(revoke).toHaveBeenCalledWith(u1);
  expect(revoke).toHaveBeenCalledWith('blob:4');
  expect(revoke).not.toHaveBeenCalledWith('blob:5');
  finishDecode();
  await inflight;

  // Evicted ref re-fetches a fresh blob URL.
  const before = loads;
  const u2Again = await a.url('p:2.png');
  expect(loads).toBe(before + 1);
  expect(u2Again).not.toBe(u2);
});
