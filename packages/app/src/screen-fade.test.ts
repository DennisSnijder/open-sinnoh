import { describe, expect, it } from 'vitest';
import type { FadeShape } from '@opensinnoh/contracts';
import { openRow } from './screen-fade.ts';

const shapes: FadeShape[] = ['top', 'bottom', 'left', 'right', 'middle', 'circle', 'wedge'];
/** Open DS px of a whole view. */
const opened = (shape: FadeShape, open: number, width: number, height: number): number => {
  let n = 0;
  for (let y = -height / 2 + 0.5; y < height / 2; y++) {
    const [from, to] = openRow(shape, open, width, height, y);
    n += to - from;
  }
  return n;
};

describe('the shaped fades', () => {
  it.each(shapes)('%s: closed at 0, the whole view open at 1, wider or taller than the DS screen too, and only opening between', (shape) => {
    for (const [w, h] of [[256, 192], [480, 270], [240, 520]] as const) {
      expect(opened(shape, 0, w, h)).toBe(0);
      expect(opened(shape, 1, w, h)).toBe(w * h);
      const steps = [0, 1, 2, 3, 4, 5, 6].map((i) => opened(shape, i / 6, w, h));
      for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThanOrEqual(steps[i - 1]!);
    }
  });

  it('opens from the side it is named after, half way at 0.5', () => {
    expect(openRow('left', 0.5, 256, 192, 0.5)).toEqual([-128, 0]);
    expect(openRow('right', 0.5, 256, 192, 0.5)).toEqual([0, 128]);
    expect(openRow('top', 0.5, 256, 192, -0.5)).toEqual([-128, 128]);
    expect(openRow('top', 0.5, 256, 192, 0.5)).toEqual([0, 0]);
    expect(openRow('bottom', 0.5, 256, 192, -0.5)).toEqual([0, 0]);
    expect(openRow('middle', 0.5, 256, 192, 47.5)).toEqual([-128, 128]);
    expect(openRow('middle', 0.5, 256, 192, 48.5)).toEqual([0, 0]);
  });
});
