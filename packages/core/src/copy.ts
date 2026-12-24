/** A deep copy of plain data (what JSON holds, and undefined): several times faster than `structuredClone`. */
export function copyPlain<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) return value.map(copyPlain) as T;
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) throw new Error('copyPlain: not plain data');
  const out = {} as T;
  for (const key in value) out[key] = copyPlain(value[key]);
  return out;
}
