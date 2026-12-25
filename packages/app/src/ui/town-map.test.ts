import { describe, expect, it } from 'vitest';
import { mapLayout } from './town-map.ts';

describe("the Town Map's layout: the map and its panel in one board", () => {
  it('beside the map on a wide view, below it on an upright phone', () => {
    expect(mapLayout(1248, 688, 1, 3)).toMatchObject({ k: 3, c: 2, beside: true, panel: { w: 238 } });
    expect(mapLayout(844, 390, 3)).toMatchObject({ beside: true });
    const phone = mapLayout(390, 632, 3);
    expect(phone.beside).toBe(false);
    expect(256 * phone.k).toBeGreaterThan(0.85 * 390);
  });

  it('fits every view at whole device pixels, the panel legible next to the map', () => {
    for (const [w, h, dpr] of [[1248, 688, 1], [1920, 1080, 1], [1024, 768, 1], [768, 1024, 2], [844, 390, 3], [524, 390, 3], [430, 369, 3], [387, 375, 2], [390, 632, 3], [360, 480, 3], [320, 400, 2], [1536, 700, 1.25]] as const) {
      const { k, c, beside, panel } = mapLayout(w, h, dpr);
      const [mw, mh, pw, ph] = [256 * k, 192 * k, panel.w * c, panel.h * c];
      expect(beside ? mw + pw : Math.max(mw, pw)).toBeLessThanOrEqual(w + 0.01);
      expect(beside ? Math.max(mh, ph) : mh + ph).toBeLessThanOrEqual(h + 0.01);
      for (const n of [k * dpr, c * dpr]) expect(n).toBeCloseTo(Math.round(n), 6);
      expect(c / k).toBeGreaterThanOrEqual(0.6);
      expect(c).toBeLessThanOrEqual(k);
    }
  });

  it('between the controls of a phone held sideways its lines wrap anew, so neither the text nor the map shrinks', () => {
    // The rooms of layout.ts: a wide phone, the same with a notch, an iPhone SE.
    expect(mapLayout(524, 390, 3)).toMatchObject({ k: 4 / 3, c: 1, beside: true });
    expect(mapLayout(430, 369, 3)).toMatchObject({ k: 1, c: 1, beside: true });
    expect(mapLayout(387, 375, 2)).toMatchObject({ k: 1, c: 1, beside: false });
  });
});
