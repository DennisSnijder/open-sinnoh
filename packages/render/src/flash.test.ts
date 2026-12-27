import { afterEach, describe, expect, it } from 'vitest';
import { capFade, capFlash, FadeLimiter, FLASH_CAP, FLASH_SLEW, FlashLimiter, reduceFlashing, setReduceFlashing } from './flash.ts';
import { Lightning } from '@opensinnoh/world';

afterEach(() => setReduceFlashing(false));

describe('reduce flashing', () => {
  it('off, every alpha passes through untouched', () => {
    const l = new FlashLimiter();
    expect([0, 0.3, 1, 0.5, 0].map((a, i) => l.apply(a, i * 16))).toEqual([0, 0.3, 1, 0.5, 0]);
    expect(capFlash(1)).toBe(1);
    expect(reduceFlashing()).toBe(false);
  });

  it('on, a white overlay never shows more than the cap', () => {
    setReduceFlashing(true);
    expect(capFlash(1)).toBe(FLASH_CAP);
    expect(capFlash(0.1)).toBe(0.1);
    const l = new FlashLimiter();
    let top = 0;
    for (let t = 0; t < 2000; t += 16) top = Math.max(top, l.apply(1, t));
    expect(top).toBe(FLASH_CAP);
  });

  it('on, it eases: no faster than the slew, up and down', () => {
    setReduceFlashing(true);
    const l = new FlashLimiter();
    l.apply(0, 0);
    const up = [l.apply(1, 16), l.apply(1, 32), l.apply(1, 48)];
    expect(up[0]).toBeCloseTo((FLASH_SLEW * 16) / 1000, 6);
    for (let i = 1; i < up.length; i++) expect(up[i]! - up[i - 1]!).toBeCloseTo((FLASH_SLEW * 16) / 1000, 6);
    // From the cap back to clear takes as long as it took to rise.
    for (let t = 64; t < 400; t += 16) l.apply(1, t);
    const level = l.apply(1, 400);
    expect(level).toBe(FLASH_CAP);
    expect(l.apply(0, 416)).toBeCloseTo(FLASH_CAP - (FLASH_SLEW * 16) / 1000, 6);
  });

  it('a long gap (a hidden tab) steps at most 100 ms of slew', () => {
    setReduceFlashing(true);
    const l = new FlashLimiter();
    l.apply(0, 0);
    expect(l.apply(1, 60_000)).toBeCloseTo(FLASH_SLEW * 0.1, 6);
  });

  it('black fades are not flashes and pass at any setting', () => {
    setReduceFlashing(true);
    const l = new FlashLimiter();
    expect([l.fade('black', 1, 0), l.fade('black', 0.6, 16)]).toEqual([1, 0.6]);
    expect(l.fade('white', 1, 32)).toBeLessThan(FLASH_CAP + 1e-9);
  });

  it('a lightning strobe becomes a soft, capped swell', () => {
    // The game's own lightning: the weather's brightness steps; with the setting on, the drawn flash is slower and dimmer.
    const bolt = new Lightning();
    const l = new FlashLimiter();
    setReduceFlashing(true);
    let raw = 0;
    let drawn = 0;
    let prev = 0;
    let steepest = 0;
    for (let tick = 0; tick < 900; tick++) {
      bolt.step();
      raw = Math.max(raw, bolt.alpha);
      // A display frame at 60 Hz: two per 30 Hz tick.
      for (let f = 0; f < 2; f++) {
        const a = l.apply(bolt.alpha, tick * (1000 / 30) + f * (1000 / 60));
        drawn = Math.max(drawn, a);
        steepest = Math.max(steepest, Math.abs(a - prev));
        prev = a;
      }
    }
    expect(raw).toBeGreaterThan(FLASH_CAP);
    expect(drawn).toBeLessThanOrEqual(FLASH_CAP);
    expect(steepest).toBeLessThanOrEqual((FLASH_SLEW * 1000) / 60 / 1000 + 1e-9);
  });
});

describe("reduce flashing in a battle: a move's fades", () => {
  const [BLACK, WHITE, RED, BLUE, ROSE] = [0, 0x7fff, 31, 31 << 10, 31 | (12 << 5) | (12 << 10)];
  /** The amounts drawn for these, a 30 Hz tick apart, each on two display frames. */
  const drawn = (fades: ({ color: number; amount: number } | null)[], l = new FadeLimiter()) => fades.map((f, i) => (l.apply(f, 5000 + (i * 1000) / 30), l.apply(f, 5000 + ((i + 0.5) * 1000) / 30)?.amount ?? 0));
  const ramp = (color: number, ...amounts: number[]) => amounts.map((amount) => ({ color, amount }));
  const UP = [0, 2, 4, 6, 8, 10, 12, 14, 16];
  const DOWN = [...UP].reverse();
  const cap = 16 * FLASH_CAP;

  it('off, all pass', () => {
    const fades = [...ramp(RED, 0, 16, 0, 16), ...ramp(BLACK, 0, 16, 0, 16, 0, 16)];
    expect(drawn(fades)).toEqual(fades.map((f) => f.amount));
    expect(capFade(fades[1]!)).toBe(fades[1]);
  });

  it('caps saturated red as it caps white, and no other colour', () => {
    setReduceFlashing(true);
    for (const color of [WHITE, RED]) {
      expect(Math.max(...drawn(ramp(color, ...UP)))).toBe(cap);
      expect(capFade({ color, amount: 16 })!.amount).toBe(cap);
    }
    for (const color of [BLUE, ROSE, BLACK]) {
      expect(drawn(ramp(color, ...UP))).toEqual(UP);
      expect(capFade({ color, amount: 16 })!.amount).toBe(16);
    }
  });

  it('keeps a fade to black and back as it is, however long it stays, and the next one a while later', () => {
    setReduceFlashing(true);
    const once = [...UP, ...Array.from({ length: 40 }, () => 16), ...DOWN];
    expect(drawn(ramp(BLACK, ...once))).toEqual(once);
    const apart = [...UP, ...DOWN, ...Array.from({ length: 40 }, () => 0), ...UP, ...DOWN];
    expect(drawn(ramp(BLACK, ...apart))).toEqual(apart);
  });

  it('holds down what goes dark and light again and again, and eases into the fade that ends it', () => {
    setReduceFlashing(true);
    const strobe = Array.from({ length: 40 }, (_, i) => (i % 4 < 2 ? 16 : 0));
    const out = drawn(ramp(BLACK, ...strobe, ...Array.from({ length: 60 }, () => 16)));
    // The first goes as it is; from the second on it is held.
    expect(out.slice(0, 4)).toEqual([16, 16, 0, 0]);
    expect(Math.max(...out.slice(4, 40))).toBe(cap);
    const end = out.slice(40);
    expect(end.at(-1)).toBe(16);
    end.forEach((a, i) => i && expect(a - end[i - 1]!).toBeLessThanOrEqual((16 * FLASH_SLEW) / 30 + 1e-9));
  });

  it('a flash of white and black in turn is held down too', () => {
    setReduceFlashing(true);
    const out = drawn(Array.from({ length: 24 }, (_, i) => ({ color: i % 2 ? WHITE : BLACK, amount: 16 })));
    expect(Math.max(...out.slice(4))).toBe(cap);
  });
});
