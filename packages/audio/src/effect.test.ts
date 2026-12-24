/** The capture effects (effect.ts) on plain numbers. */
import { describe, expect, it } from 'vitest';
import { EffectUnit } from './effect.ts';

const RATE = 22000;
/** 64 ms at `RATE`. */
const DELAY = 1408;

describe('output effects', () => {
  it('the reverb brings a click back every 64 ms, softer each time, over any buffer size', () => {
    const unit = new EffectUnit(RATE);
    unit.set({ kind: 'reverb', volume: 63 });
    const out: number[] = [];
    for (let i = 0; i < 40; i++) {
      const left = new Float32Array(128);
      if (i === 0) left[5] = 0.8;
      unit.process(left, new Float32Array(128));
      out.push(...left);
    }
    const heard = out.flatMap((v, i) => (v ? [[i, v]] : []));
    expect(heard.map(([i]) => i)).toEqual([5, 5 + DELAY, 5 + 2 * DELAY, 5 + 3 * DELAY]);
    heard.forEach(([, v], n) => expect(v).toBeCloseTo(0.8 * (63 / 127) ** n, 5));
  });

  it('the filter averages the last samples of each side; none leaves the output alone', () => {
    const unit = new EffectUnit(RATE);
    const click = () => Float32Array.from([1, 0, 0, 0, 0, 0]);
    const plain = click();
    unit.process(plain, new Float32Array(6));
    expect([...plain]).toEqual([1, 0, 0, 0, 0, 0]);
    unit.set({ kind: 'filter', size: 4 });
    const [left, right] = [click(), new Float32Array(6)];
    unit.process(left, right);
    expect([...left]).toEqual([0.25, 0.25, 0.25, 0.25, 0, 0]);
    expect([...right]).toEqual([0, 0, 0, 0, 0, 0]);
  });
});
