import { describe, expect, it } from 'vitest';
import { flyShift, monX } from './fly-scene.ts';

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

describe("Fly's bird in a tall view", () => {
  /** The heights of its ways out and in as world fly.ts moves it, the last or first one where the DS hides or shows it. */
  const UP = [88, 81, 65, 39, 6, -14, -34, -56];
  const DOWN = [104, 118, 135, 161, 181, 205, 230, 242];

  it('flies as on the DS in a view no taller than its screen', () => {
    for (const height of [180, 192]) for (const y of [...UP, ...DOWN]) expect(flyShift(y, height)).toBeCloseTo(0);
  });

  it.each([240, 422, 600])('leaves and comes back past the edges of a view %i DS px high, without turning back', (height) => {
    const [top, bottom] = [96 - height / 2, 96 + height / 2];
    const at = (y: number) => y + flyShift(y, height);
    // Hidden after the ascent and after the landing, back for its ball; its picture is 32 px high (twice that when it carries the player off).
    expect(at(-56) + 16).toBeLessThan(top);
    expect(at(-27) + 16).toBeLessThan(top);
    expect(at(-10)).toBeCloseTo(top - 10);
    expect(at(242) - 32).toBeGreaterThan(bottom);
    for (const y of [56, 88, 104, 136]) expect(at(y)).toBe(y);
    for (const [way, sign] of [[UP, -1], [DOWN, 1]] as const) for (let i = 1; i < way.length; i++) expect((at(way[i]!) - at(way[i - 1]!)) * sign).toBeGreaterThan(0);
  });

  it('goes past the same edges when the player stands above or below the middle (a view stopped at the map\'s end)', () => {
    for (const player of [-90, 90]) {
      const at = (y: number) => player + y + flyShift(y, 422, player);
      expect(at(-56) + 16).toBeLessThan(96 - 211);
      expect(at(242) - 32).toBeGreaterThan(96 + 211);
    }
  });
});
