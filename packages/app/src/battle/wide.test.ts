import { describe, expect, it } from 'vitest';
import { type ArtRows, carry, type RowRun, wrap } from './wide.ts';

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
});
