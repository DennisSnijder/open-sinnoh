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
