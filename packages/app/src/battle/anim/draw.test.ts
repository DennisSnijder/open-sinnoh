import { afterEach, expect, it, vi } from 'vitest';
import type { AnimParticle, Ui2dSheet } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { ParticleTextures } from './draw.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('evicts particle textures in LRU order, zeroes evicted canvas backing stores, and clears on battle end', () => {
  const made: { width: number; height: number }[] = [];
  vi.stubGlobal('document', {
    createElement: () => {
      const c = {
        width: 0,
        height: 0,
        getContext: () => ({
          imageSmoothingEnabled: true,
          globalCompositeOperation: 'source-over',
          fillStyle: '',
          save() {},
          restore() {},
          translate() {},
          scale() {},
          drawImage() {},
          clearRect() {},
          fillRect() {},
        }),
      };
      made.push(c);
      return c;
    },
  });
  const sheet: Ui2dSheet = { id: 'p:ptcl' as Id, atlas: 'p:ptcl.png', cells: [{ x: 0, y: 0, w: 16, h: 16, ox: 0, oy: 0 }] };
  const cache = new ParticleTextures(() => ({ sheet, img: { width: 16, height: 16 } as CanvasImageSource & { width: number; height: number } }), 2);
  const p = (color: number, tile: [number, number] = [1, 1]): AnimParticle => ({ textures: 'p:ptcl' as Id, cell: 0, tile, mirror: [false, false], color, alpha: 31, m: [1, 0, 0, 1, 0, 0] });

  const c1 = cache.texture(p(0x7fff))!;
  const c2 = cache.texture(p(0x7ffe, [-1, 1]))!; // exercises both mirror temp canvas `m` and tint temp canvas `shape`
  // Temporary scratch canvases created during mirroring/tinting are zeroed immediately.
  const temps = made.filter((c) => c !== c1 && c !== c2);
  expect(temps).toHaveLength(2);
  for (const t of temps) expect([t.width, t.height]).toEqual([0, 0]);
  // Touch c1 so c2 is evicted when c3 is inserted.
  expect(cache.texture(p(0x7fff))).toBe(c1);
  const c3 = cache.texture(p(0x7ffd))!;
  expect(c2.width).toBe(0);
  expect(c2.height).toBe(0);
  expect(c1.width).toBe(16);
  expect(c3.width).toBe(16);

  cache.clear();
  expect(c1.width).toBe(0);
  expect(c3.width).toBe(0);
});
