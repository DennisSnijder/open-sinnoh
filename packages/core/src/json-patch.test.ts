import { describe, expect, it } from 'vitest';
import { applyPatch, PATCH_LIMITS, PatchError } from './json-patch.ts';

describe('applyPatch', () => {
  const doc = { name: 'A', stats: [1, 2, 3], nested: { x: 1 } };

  it('applies add/replace/remove/move/copy/test without mutating input', () => {
    const out = applyPatch(doc, [
      { op: 'replace', path: '/name', value: 'B' },
      { op: 'add', path: '/stats/1', value: 9 },
      { op: 'add', path: '/stats/-', value: 4 },
      { op: 'remove', path: '/stats/0' },
      { op: 'copy', from: '/nested/x', path: '/y' },
      { op: 'move', from: '/nested', path: '/moved' },
      { op: 'test', path: '/moved', value: { x: 1 } },
    ]);
    expect(out).toEqual({ name: 'B', stats: [9, 2, 3, 4], y: 1, moved: { x: 1 } });
    expect(doc).toEqual({ name: 'A', stats: [1, 2, 3], nested: { x: 1 } });
  });

  it('escapes ~0 and ~1', () => {
    expect(applyPatch({ 'a/b': 1, 'c~d': 2 }, [{ op: 'replace', path: '/a~1b', value: 3 }, { op: 'remove', path: '/c~0d' }])).toEqual({ 'a/b': 3 });
  });

  it('fails loudly on missing paths and failed tests', () => {
    expect(() => applyPatch(doc, [{ op: 'replace', path: '/nope', value: 1 }])).toThrow(PatchError);
    expect(() => applyPatch(doc, [{ op: 'remove', path: '/stats/5' }])).toThrow(/op #0/);
    expect(() => applyPatch(doc, [{ op: 'test', path: '/name', value: 'Z' }])).toThrow(/test failed/);
  });

  it('refuses a patch that copies a list into itself until it fills the memory, and one of endless operations', () => {
    // Under 2 kB of operations: each doubles the record (21 made 21 MB; 40 would be a terabyte).
    const doubling = Array.from({ length: 40 }, () => ({ op: 'copy' as const, from: '/list', path: '/list/-' }));
    expect(() => applyPatch({ list: [1, 2, 3] }, doubling)).toThrow(/^patch op #\d+ \(copy \/list\/-\): the record grows too large$/);
    // A record already large stays patchable, and one more patch does not start the count again.
    const large = { text: 'x'.repeat(PATCH_LIMITS.size - 100), n: 1 };
    expect(applyPatch(large, [{ op: 'replace', path: '/n', value: 2 }])).toMatchObject({ n: 2 });
    expect(() => applyPatch(large, [{ op: 'copy', from: '/text', path: '/again' }])).toThrow(/too large/);
    const adds = (count: number) => Array.from({ length: count }, () => ({ op: 'replace' as const, path: '/name', value: 'B' }));
    expect(applyPatch({ name: 'A' }, adds(PATCH_LIMITS.operations))).toEqual({ name: 'B' });
    expect(() => applyPatch({ name: 'A' }, adds(PATCH_LIMITS.operations + 1))).toThrow('10000 is the most');
  });

  it('refuses a path through __proto__', () => {
    for (const path of ['/__proto__', '/nested/__proto__/y']) expect(() => applyPatch(doc, [{ op: 'add', path, value: { y: 1 } }])).toThrow(/__proto__/);
  });
});
