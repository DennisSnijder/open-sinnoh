import { describe, expect, it } from 'vitest';
import { computeLayout, easedPixelRatio, RENDER_DPR_CAP, renderPixelRatio, smallerStartMenu, startMenuScale } from './layout.ts';

describe('renderPixelRatio (the field 3D resolution cap)', () => {
  it('Auto caps coarse pointers at 2 device px per CSS px', () => {
    expect(RENDER_DPR_CAP).toBe(2);
    expect(renderPixelRatio(3, true, 'auto')).toBe(2);
    expect(renderPixelRatio(2.75, true, 'auto')).toBe(2);
    expect(renderPixelRatio(2, true, 'auto')).toBe(2);
    expect(renderPixelRatio(1.5, true, 'auto')).toBe(1.5);
  });

  it('leaves fine pointers (desktop, a laptop at DPR 3) and Full at the device ratio', () => {
    expect(renderPixelRatio(3, false, 'auto')).toBe(3);
    expect(renderPixelRatio(3, true, 'full')).toBe(3);
    expect(renderPixelRatio(1, true, 'full')).toBe(1);
  });

  it('eased: about half of it, in whole px per DS px, never sharper nor under one', () => {
    // [the ratio, CSS px per DS px] → buffer px per DS px.
    for (const [ratio, zoom, px] of [[1, 4, 2], [1, 5.625, 3], [2, 3, 3], [2, 1.5, 2], [1, 1, 1]] as const) expect(easedPixelRatio(ratio, zoom) * zoom).toBeCloseTo(px);
    expect(easedPixelRatio(1, 0.8)).toBe(1);
  });
});

describe('the start menu on a phone', () => {
  const free = (w: number, h: number) => {
    const { main, room } = computeLayout(w, h, { controls: true, dpr: 3 });
    return main.height - room.top - room.bottom - 12;
  };
  /** Rows and frame (24 and 16 dots). */
  const height = (m: { dot: number; row: number }, rows: number) => rows * m.row + 16 * m.dot;

  it('keeps its size where all its rows fit, and gets smaller where they would reach under the touch controls', () => {
    expect(startMenuScale(2, 7, free(390, 844), 3)).toEqual({ dot: 2, row: 48 });
    for (const [w, h] of [[375, 553], [320, 568], [375, 667], [390, 664]] as const) {
      const m = startMenuScale(2, 7, free(w, h), 3);
      expect(height(m, 7), `${w}×${h}`).toBeLessThanOrEqual(free(w, h));
      expect(m.row, `${w}×${h}`).toBeGreaterThanOrEqual(34);
      expect(m.dot * 3).toBeCloseTo(Math.round(m.dot * 3));
    }
  });

  it('gives way to the objective above it a step at a time, its rows still 40 px, and no further than it can be read', () => {
    expect(smallerStartMenu(2, 3)).toEqual({ dot: 5 / 3, row: 40 });
    expect(smallerStartMenu(5 / 3, 3)).toEqual({ dot: 4 / 3, row: 40 });
    expect(smallerStartMenu(4 / 3, 3)).toBeNull();
    expect(smallerStartMenu(2, 1)).toBeNull();
  });
});
