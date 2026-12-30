import { describe, expect, it } from 'vitest';
import { snap } from './canvas-reads.ts';

describe('snap', () => {
  const steps = Array.from({ length: 32 }, (_, v) => Math.round((v * 255) / 31));

  it('leaves every DS colour as it is, and takes a noise of one back', () => {
    for (const off of [-1, 0, 1]) {
      const px = Uint8ClampedArray.from(steps.flatMap((v) => [v + off, v + off, v + off, 255]));
      snap(px);
      expect([...px]).toEqual(steps.flatMap((v) => [v, v, v, 255]));
    }
  });

  it('makes an alpha beside clear or opaque clear or opaque, and leaves the ones between', () => {
    const px = Uint8ClampedArray.from([0, 1, 8, 123, 247, 254, 255].flatMap((a) => [0, 0, 0, a]));
    snap(px);
    expect([...px].filter((_, i) => i % 4 === 3)).toEqual([0, 0, 8, 123, 247, 255, 255]);
  });
});
