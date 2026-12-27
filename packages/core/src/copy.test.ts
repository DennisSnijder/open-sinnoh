import { expect, it } from 'vitest';
import { copyPlain } from './copy.ts';

it('copies nested plain data, sharing nothing', () => {
  const value = { a: [1, { b: null as null | string, c: undefined }], d: { e: 'x' } };
  const copy = copyPlain(value);
  expect(copy).toStrictEqual(value);
  expect(JSON.stringify(copy)).toBe(JSON.stringify(value));
  copy.d.e = 'y';
  (copy.a[1] as { b: string | null }).b = 'z';
  expect(value).toStrictEqual({ a: [1, { b: null, c: undefined }], d: { e: 'x' } });
});

it('refuses what is not plain data', () => {
  expect(() => copyPlain({ a: new Map() })).toThrow('not plain data');
});

it('refuses a __proto__ key instead of making it the prototype of the copy', () => {
  expect(() => copyPlain(JSON.parse('{"a":{"__proto__":{"b":1}}}'))).toThrow('__proto__');
});
