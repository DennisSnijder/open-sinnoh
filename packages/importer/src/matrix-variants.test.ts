import { expect, it } from 'vitest';
import type { Matrix } from '@opensinnoh/contracts';
import { editedMatrices } from './matrix-variants.ts';

it('a matrix loads with the first set of edits whose vars all hold (map_matrix.c)', () => {
  const base = { id: 't:matrix/0', sourceIndex: 0, width: 2, height: 1, chunks: ['t:chunk/1', 't:chunk/2'] } as unknown as Matrix;
  const tree = { cells: [{ x: 0, z: 0, land: 7 }], var: 't:TREE' as const, value: 5, whenFound: true };
  const lake = { cells: [{ x: 1, z: 0, land: 8, altitude: 2 }], var: 't:LAKE' as const, value: 6, whenFound: true };
  const [both, low] = editedMatrices(base, (n) => `t:chunk/${n}`, [['both', [tree, lake]], ['low', [lake]]]);
  expect([both!.chunks, both!.altitudes]).toEqual([['t:chunk/7', 't:chunk/8'], [0, 2]]);
  expect([low!.id, low!.chunks, low!.sourceIndex]).toEqual(['t:matrix/0/low', ['t:chunk/1', 't:chunk/8'], undefined]);
  expect(base.variants).toEqual([
    { matrix: 't:matrix/0/both', when: [{ var: 't:TREE', value: 5, equals: true }, { var: 't:LAKE', value: 6, equals: true }] },
    { matrix: 't:matrix/0/low', when: [{ var: 't:LAKE', value: 6, equals: true }] },
  ]);
  expect(base.chunks).toEqual(['t:chunk/1', 't:chunk/2']);
  expect(() => editedMatrices(base, (n) => `t:chunk/${n}`, [['off', [{ ...tree, cells: [{ x: 5, z: 0, land: 1 }] }]]])).toThrow(/empty/);
});
