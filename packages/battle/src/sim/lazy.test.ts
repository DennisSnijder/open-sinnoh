import { describe, expect, it } from 'vitest';
import { lazyTable, patchedTable } from './lazy.ts';

describe('lazyTable', () => {
  it('makes an entry once, when it is asked for', () => {
    const made: string[] = [];
    const table = lazyTable((id) => id === 'a' || id === 'b', () => ['a', 'b'], (id) => {
      made.push(id);
      return { id };
    });
    expect('a' in table).toBe(true);
    expect('c' in table || Object.hasOwn(table, 'toString')).toBe(false);
    expect(Reflect.ownKeys(table)).toEqual(['a', 'b']);
    expect(made).toEqual([]);
    expect(table.a).toBe(table.a);
    expect(table.c).toBeUndefined();
    expect(made).toEqual(['a']);
    expect({ ...table }).toEqual({ a: { id: 'a' }, b: { id: 'b' } });
    expect(made).toEqual(['a', 'b']);
  });
});

describe('patchedTable', () => {
  const parent = { kept: { num: 1 }, changed: { num: 2, pp: 5, condition: { duration: 3, onStart: 'old' } }, replaced: { num: 3, pp: 5 } };
  const patches: Record<string, object> = { own: { num: 9 }, changed: { inherit: true, pp: 10, condition: { inherit: true, onStart: 'new' } }, replaced: { num: 4 } };
  const table = patchedTable(parent, () => Object.keys(patches), (id) => patches[id]);

  it('joins a patch with the entry it inherits from, down to its condition', () => {
    expect(table.changed).toEqual({ num: 2, pp: 10, condition: { duration: 3, onStart: 'new' } });
    expect(table.replaced).toEqual({ num: 4 });
    expect(table.kept).toBe(parent.kept);
  });

  it('lists the patched entries first', () => {
    expect(Object.keys(table)).toEqual(['own', 'changed', 'replaced', 'kept']);
  });
});
