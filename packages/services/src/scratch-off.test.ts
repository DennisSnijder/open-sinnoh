/** The Scratch-Off Cards' rules (decomp scratch_off_cards/main.c) on original data: deals, wins, prizes and the flow. */
import { describe, expect, it } from 'vitest';
import { Lcrng, type Button, type Id } from '@opensinnoh/core';
import { SCRATCH_OFF, type ScratchOffTables } from '@opensinnoh/contracts';
import { dealScratchCard, SCRATCH_CELL_BOXES, ScratchOffGame, scratchPrize, scratchWin, type ScratchInput } from './scratch-off.ts';

const berries = Array.from({ length: 23 }, (_, i) => `test:BERRY_${i}` as Id);
const tables: ScratchOffTables = { berries, nugget: 'test:NUGGET' as Id };
const D = SCRATCH_OFF.ditto;

describe('a card (State_SetupScratchCard)', () => {
  it('holds two Dittos, three of one prize and two each of the next two; the Nugget once and three distinct berries', () => {
    const rng = new Lcrng(12345);
    for (let n = 0; n < 200; n++) {
      const card = dealScratchCard(rng, tables);
      expect(card.cells).toHaveLength(9);
      const counts = [0, 1, 2, 3, 4].map((v) => card.cells.filter((c) => c === v).length);
      expect(counts[D]).toBe(2);
      const first = counts.findIndex((c, v) => v < 4 && c === 3);
      expect(first).toBeGreaterThanOrEqual(0);
      expect(counts[(first + 1) % 4]).toBe(2);
      expect(counts[(first + 2) % 4]).toBe(2);
      expect(counts[(first + 3) % 4]).toBe(0);
      expect(card.items.filter((i) => i === tables.nugget)).toHaveLength(1);
      expect(new Set(card.items).size).toBe(4);
      expect(card.items.every((i) => i === tables.nugget || berries.includes(i))).toBe(true);
    }
  });

  it('draws in the DS order: the same seed deals the same cards', () => {
    const a = new Lcrng(7);
    const b = new Lcrng(7);
    expect([dealScratchCard(a, tables), dealScratchCard(a, tables)]).toEqual([dealScratchCard(b, tables), dealScratchCard(b, tables)]);
    // Each deal also makes the two leftover loop turns' 60 failed draws (PlaceRemainingValuesInCells): at least 2 Dittos,
    // the first value, 7 cells, 60, the Nugget's place and 3 berries.
    const inner = new Lcrng(7);
    let draws = 0;
    dealScratchCard({ state: 0, next: () => (draws++, inner.next()) } as Lcrng, tables);
    expect(draws).toBeGreaterThanOrEqual(74);
  });
});

describe('the match (CheckIfThreeOfAKindFound)', () => {
  it('wins on three of a kind, with Ditto standing in; the value is the first non-Ditto', () => {
    expect(scratchWin([1, 1, 1])).toBe(1);
    expect(scratchWin([D, 2, 2])).toBe(2);
    expect(scratchWin([2, D, 2])).toBe(2);
    expect(scratchWin([2, 2, D])).toBe(2);
    expect(scratchWin([D, D, 3])).toBe(3);
    expect(scratchWin([3, D, D])).toBe(3);
    expect(scratchWin([1, 2, 1])).toBeNull();
    expect(scratchWin([D, 1, 2])).toBeNull();
    expect(scratchWin([1, 1])).toBeNull();
  });

  it('pays a Nugget once and a berry three times', () => {
    const card = { cells: [], items: [berries[4]!, tables.nugget, berries[9]!, berries[0]!] };
    expect(scratchPrize(card, 1, tables)).toEqual({ item: tables.nugget, count: 1 });
    expect(scratchPrize(card, 2, tables)).toEqual({ item: berries[9], count: 3 });
  });
});

/** Steps the game with one input until `until` holds (at most `max` frames). */
function run(g: ScratchOffGame, input: Partial<ScratchInput>, until: () => boolean, max = 400): void {
  for (let i = 0; i < max && !until(); i++) g.step({ pressed: [], held: [], stylus: null, ...input });
  expect(until()).toBe(true);
}
const press = (g: ScratchOffGame, b: Button) => g.step({ pressed: [b], held: [], stylus: null });

/** Rubs the stylus across a cell's box, row by row, until it is revealed or the card ends. */
function rub(g: ScratchOffGame, cell: number): void {
  const b = SCRATCH_CELL_BOXES[cell]!;
  for (let y = b.top + 2; y <= b.bottom - 2 && g.phase === 'scratch' && !g.revealed.includes(cell); y += 4) {
    for (let x = b.left + 2; x <= b.right - 2 && g.phase === 'scratch'; x += 6) g.step({ pressed: [], held: [], stylus: { x, y } });
    g.step({ pressed: [], held: [], stylus: null });
  }
}

describe('a session (ScratchOffCardApp_Main)', () => {
  it('picks three cards, then plays three deals: a win pays, a loss and a stopped card pay nothing', () => {
    const g = new ScratchOffGame(tables, 99);
    for (const card of [2, 0, 2]) {
      run(g, {}, () => g.phase === 'pick');
      g.step({ pressed: [], held: [], stylus: null, tap: `card:${card}` });
      expect(g.phase).toBe('pull');
    }
    expect(g.picks).toEqual([2, 0, 2]);
    run(g, {}, () => g.phase === 'scratch');
    expect(g.card).toBe(0);

    // Card 1: rub a winning three (the three cells of one value, or two of it and a Ditto).
    const cells = g.deal.cells;
    const value = [0, 1, 2, 3].find((v) => cells.filter((c) => c === v).length === 3)!;
    const win = cells.flatMap((c, i) => (c === value ? [i] : [])).slice(0, 3);
    for (const c of win) rub(g, c);
    expect(g.phase).toBe('win');
    expect(g.revealed).toEqual(win);
    expect(g.won[0]).toEqual(scratchPrize(g.deal, value, tables));
    run(g, {}, () => g.phase === 'scratch');
    expect(g.card).toBe(1);

    // Card 2: three cells that cannot match (two values, no Ditto, then a third value).
    const c2 = g.deal.cells;
    const values = [...new Set(c2.filter((c) => c !== D))];
    const lose = [c2.indexOf(values[0]!), c2.indexOf(values[1]!), c2.indexOf(values[2]!)];
    for (const c of lose) rub(g, c);
    expect(g.phase).toBe('lose');
    expect(g.won[1]).toEqual({ item: null, count: 0 });
    run(g, {}, () => g.phase === 'scratch');

    // Card 3: CANCEL, NO goes on; CANCEL, YES ends the session.
    g.step({ pressed: [], held: [], stylus: null, tap: 'skip' });
    expect(g.phase).toBe('confirm');
    g.step({ pressed: [], held: [], stylus: null, tap: 'no' });
    expect(g.phase).toBe('scratch');
    press(g, 'b');
    expect(g.confirm).toEqual({ yes: true });
    press(g, 'a');
    expect(g.phase).toBe('fade-out');
    run(g, {}, () => g.done);
    expect(g.won[2]).toEqual({ item: null, count: 0 });
  });

  it('scratches only the first three cells touched; the keys sweep the cursor\'s cell while A is held', () => {
    const g = new ScratchOffGame(tables, 5);
    for (let i = 0; i < 3; i++) {
      run(g, {}, () => g.phase === 'pick');
      press(g, 'right');
      press(g, 'a');
    }
    expect(g.picks).toEqual([1, 2, 3]);
    run(g, {}, () => g.phase === 'scratch');
    for (const c of [0, 1, 2]) {
      const b = SCRATCH_CELL_BOXES[c]!;
      g.step({ pressed: [], held: [], stylus: { x: b.left + 5, y: b.top + 5 } });
      g.step({ pressed: [], held: [], stylus: null });
    }
    expect([...g.allowed]).toEqual([0, 1, 2]);
    // Cell 4 (the cursor's start) is not one of them: A held there scratches nothing.
    for (let i = 0; i < 80; i++) g.step({ pressed: [], held: ['a'], stylus: null });
    expect(g.erased).toHaveLength(6);
    // Up to cell 1: the sweep reveals it.
    press(g, 'up');
    run(g, { held: ['a'] }, () => g.revealed.includes(1), 200);
  });
});
