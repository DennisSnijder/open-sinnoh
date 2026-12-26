import { afterEach, describe, expect, it } from 'vitest';
import type { AnimParticle } from '@opensinnoh/contracts';
import { FLASH_CAP, setReduceFlashing } from '@opensinnoh/render/flash';
import { type ArtRows, carry, limitFlash, type RowRun, veil, wrap } from './wide.ts';

/** The art's row on every row of the layer from `from`. */
const rowsOf = (runs: RowRun[]) => runs.flatMap((r) => Array.from({ length: r.h }, (_, i) => r.from + (r.flip ? r.h - 1 - i : i)));

describe('the battle picture past the DS screen', () => {
  const art: ArtRows = { top: 0, bottom: 10, up: 3, down: 4 };

  it('keeps the art where it is and carries its edge rows on, to and fro', () => {
    const runs = carry(-7, 19, art);
    expect(runs[0]!.y).toBe(-7);
    expect(rowsOf(runs)).toEqual([0, 0, 1, 2, 2, 1, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 8, 7, 6, 6, 7, 8, 9, 9]);
  });

  it('gives the same rows whatever part of the layer is asked for', () => {
    const all = rowsOf(carry(-20, 40, art));
    for (let from = -20; from < 40; from++) for (let to = from + 1; to <= 40; to++) expect(rowsOf(carry(from, to, art))).toEqual(all.slice(from + 20, to + 20));
  });

  it('leaves out what art without more rows does not have', () => {
    expect(carry(-5, 15, { ...art, up: 0, down: 0 })).toEqual([{ y: 0, h: 10, from: 0, flip: false }]);
  });

  it('wraps a map whose rows are all painted', () => {
    expect(rowsOf(wrap(-2, 12, 5))).toEqual([3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1]);
  });

  it('carries a veil on to every side with its middle in place, mirrored beside it, and leaves other particles', () => {
    const p = { textures: 'platinum:ui2d/battle/particles/140', tile: [1, 1], m: [600, 20, -10, 240, -170, -30] } as unknown as AnimParticle;
    const v = veil(p);
    // The veil's middle ninth is the particle's own quad.
    const at = (m: readonly number[], x: number, y: number) => [m[0]! * x + m[2]! * y + m[4]!, m[1]! * x + m[3]! * y + m[5]!];
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) at(v.m, (1 + x) / 3, (1 + y) / 3).forEach((n, i) => expect(n).toBeCloseTo(at(p.m, x, y)[i]!));
    expect(v.tile).toEqual([-3, 3]);
    expect(v.mirror).toEqual([true, false]);
    const small = { ...p, m: [64, 0, 0, 64, 0, 0] } as AnimParticle;
    expect(veil(small)).toBe(small);
  });
});

describe("Defog's flash", () => {
  const white = (cell: number, m: number[], alpha: number) => ({ textures: 'platinum:ui2d/battle/particles/449', cell, tile: cell ? [2, 2] : [1, 1], m, alpha }) as unknown as AnimParticle;
  // Its square, one curtain and a streak of wind, as the move has them.
  const flash = [white(0, [739, 0, 0, 529, -242, -168], 17), white(1, [307, 0, 0, 543, -25, -275], 17), white(1, [683, 0, 0, 53, -153, 27], 16)];
  /** Where the picture's white begins and ends (its texels `a` to `b` of `n`). */
  const whiteOf = ({ m }: AnimParticle, i: 0 | 1, a: number, b: number, n: number) => [m[4 + i]! + (m[3 * i]! * a) / n, m[4 + i]! + (m[3 * i]! * b) / n] as const;
  afterEach(() => setReduceFlashing(false));

  it('covers any view sideways, its square up and down too, about the same middle', () => {
    const [square, curtain, streak] = flash.map(veil) as [AnimParticle, AnimParticle, AnimParticle];
    for (const [from, to] of [whiteOf(square, 0, 5, 11, 16), whiteOf(curtain, 0, 2, 62, 64), whiteOf(streak, 0, 2, 62, 64)]) {
      expect(from).toBeLessThan(-250);
      expect(to).toBeGreaterThan(506);
    }
    const [top, bottom] = whiteOf(square, 1, 5, 11, 16);
    expect(top).toBeLessThan(-250);
    expect(bottom).toBeGreaterThan(442);
    [square, curtain, streak].forEach((p, i) => {
      expect(p.tile).toEqual(flash[i]!.tile);
      expect(p.m[4] + p.m[0] / 2).toBeCloseTo(flash[i]!.m[4] + flash[i]!.m[0] / 2);
    });
    // The curtain opens up and down as on the DS.
    for (const [a, b] of [[curtain, flash[1]!], [streak, flash[2]!]] as const) expect([a.m[3], a.m[5]]).toEqual([b.m[3], b.m[5]]);
  });

  it('is as white as the DS has it, and no whiter than the cap while flashing is reduced', () => {
    expect(limitFlash(flash)).toBe(flash);
    setReduceFlashing(true);
    const [square, curtain, streak] = limitFlash(flash) as [AnimParticle, AnimParticle, AnimParticle];
    expect(1 - (1 - square.alpha / 31) * (1 - curtain.alpha / 31)).toBeCloseTo(FLASH_CAP);
    expect(streak).toBe(flash[2]);
    const faint = [white(0, [739, 0, 0, 529, -242, -168], 4)];
    expect(limitFlash(faint)).toBe(faint);
  });
});
