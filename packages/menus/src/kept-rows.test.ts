import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { keptRows } from './kept-rows.ts';

const stack = (item: string, count: number) => ({ item: `test:${item}` as Id, count });

describe('keptRows', () => {
  const view = keptRows<{ text: string }>();
  let made = 0;
  let marked = '';
  const rows = (how: string, ...stacks: { item: Id; count: number }[]) =>
    view(how, stacks, (item) => item === marked, ({ item, count }, flag) => ({ text: `${how} ${item} ${count}${flag ? ' *' : ''} (${++made})` }));

  it('answers with the same rows while nothing changes, and makes only those that do', () => {
    const first = rows('a', stack('A', 1), stack('B', 2), stack('C', 3));
    expect(made).toBe(3);
    expect(rows('a', stack('A', 1), stack('B', 2), stack('C', 3))).toBe(first);
    const less = rows('a', stack('A', 1), stack('B', 1), stack('C', 3));
    expect(less).not.toBe(first);
    expect([less[0], less[2]]).toEqual([first[0], first[2]]);
    expect(less[1]!.text).toBe('a test:B 1 (4)');
    expect(first[1]!.text).toBe('a test:B 2 (2)');
    marked = 'test:C';
    expect(rows('a', stack('A', 1), stack('B', 1), stack('C', 3)).map((r) => r.text)).toEqual(['a test:A 1 (1)', 'a test:B 1 (4)', 'a test:C 3 * (5)']);
  });

  it('follows a row that goes or comes', () => {
    expect(rows('a', stack('A', 1), stack('C', 3)).map((r) => r.text)).toEqual(['a test:A 1 (1)', 'a test:C 3 * (6)']);
    expect(rows('a', stack('A', 1), stack('C', 3), stack('D', 4)).map((r) => r.text)).toEqual(['a test:A 1 (1)', 'a test:C 3 * (6)', 'a test:D 4 (7)']);
    expect(rows('a')).toEqual([]);
  });

  it('makes all rows again when what they are made from is another', () => {
    rows('a', stack('A', 1));
    expect(rows('b', stack('A', 1)).map((r) => r.text)).toEqual(['b test:A 1 (9)']);
  });
});
