import { describe, expect, it } from 'vitest';
import { compressLz10, decompressLz10, decompressLz11, isLz10 } from './lz.ts';

describe('LZ10', () => {
  it('round-trips literals and back-references, including overlapping runs', () => {
    const data = Uint8Array.from([...'abcabcabcabcXYZ'].map((c) => c.charCodeAt(0)).concat(Array<number>(40).fill(7), [1, 2, 3]));
    const packed = compressLz10(data);
    expect(isLz10(packed)).toBe(true);
    expect(packed.length).toBeLessThan(data.length);
    expect([...decompressLz10(packed)]).toEqual([...data]);
  });

  it('decodes a hand-written stream', () => {
    // size 6; flags 0b01000000: literal 'a', then a reference (length 5, distance 1) → "aaaaaa".
    const packed = Uint8Array.from([0x10, 6, 0, 0, 0x40, 0x61, 0x20, 0x00]);
    expect(String.fromCharCode(...decompressLz10(packed))).toBe('aaaaaa');
  });

  it('fails loudly on bad input', () => {
    expect(() => decompressLz10(Uint8Array.from([0x11, 1, 0, 0, 0, 0]))).toThrow(/expected 0x10/);
    expect(() => decompressLz10(Uint8Array.from([0x10, 9, 0, 0, 0x00, 1]))).toThrow(/input ends/);
    expect(() => decompressLz10(Uint8Array.from([0x10, 4, 0, 0, 0x80, 0x10, 0x05]))).toThrow(/before the start/);
  });
});

describe('LZ11', () => {
  it("decodes a hand-written stream with each of the reference's three lengths", () => {
    // size 1 + 5 + 0x12 + 0x112; flags 0b01110000: 'a', then runs of it at distance 1.
    const size = 1 + 5 + 0x12 + 0x112;
    const packed = Uint8Array.from([0x11, size & 0xff, size >> 8, 0, 0x70, 0x61, 0x40, 0x00, 0x00, 0x10, 0x00, 0x10, 0x00, 0x10, 0x00]);
    expect([...decompressLz11(packed)]).toEqual(Array(size).fill(0x61));
  });

  it('fails loudly on bad input', () => {
    expect(() => decompressLz11(Uint8Array.from([0x10, 1, 0, 0, 0, 0]))).toThrow(/expected 0x11/);
    expect(() => decompressLz11(Uint8Array.from([0x11, 9, 0, 0, 0x00, 1]))).toThrow(/input ends/);
  });
});
