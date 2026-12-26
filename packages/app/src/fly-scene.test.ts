import { describe, expect, it } from 'vitest';
import { monX } from './fly-scene.ts';

/** The cut-in's Pokémon as world fly.ts moves it: it waits, slides in, stops at the middle, slides out. */
const WAY = [296, 232, 168, 192, 160, 144, 136, 132, 130, 129, 127, 123, 115, 99, 67, 3, -61];

describe("the field move cut-in's Pokémon in a wide view", () => {
  it('moves as on the DS in a view no wider than its screen', () => {
    for (const width of [180, 256]) expect(WAY.map((x) => monX(x, width))).toEqual(WAY);
  });

  it.each([320, 480, 640, 1100])('waits and leaves wholly past the edges of a view %i DS px wide, and stands where the DS has it', (width) => {
    const [left, right] = [128 - width / 2, 128 + width / 2];
    expect(monX(296, width) - 40).toBeGreaterThanOrEqual(right);
    expect(monX(-40, width) + 40).toBeLessThanOrEqual(left);
    for (const x of [192, 160, 130, 128]) expect(monX(x, width)).toBe(x);
    const out = WAY.slice(8).map((x) => monX(x, width));
    for (let i = 1; i < out.length; i++) expect(out[i]).toBeLessThan(out[i - 1]!);
  });
});
