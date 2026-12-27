import { describe, expect, it } from 'vitest';
import { DpadRepeat } from './repeat.ts';
import type { Button } from './replay.ts';

/** The ticks (the press is tick 0) on which a direction held for `ticks` repeats. */
const repeats = (ticks: number, every?: number) => {
  const r = new DpadRepeat();
  return Array.from({ length: ticks }, (_, t) => t).filter((t) => r.step({ held: ['down'], pressed: t ? [] : ['down'] }, every) !== null);
};

describe('the held d-pad repeat (SetAutorepeat)', () => {
  it('starts after 8 ticks, then every 4, or as often as a screen asks', () => {
    expect(repeats(21)).toEqual([8, 12, 16, 20]);
    expect(repeats(18, 3)).toEqual([8, 11, 14, 17]);
  });

  it('counts afresh from another direction and from a new press between two ticks', () => {
    const r = new DpadRepeat();
    const step = (held: Button[], pressed: Button[] = []) => r.step({ held, pressed });
    for (let t = 0; t < 8; t++) step(['down'], t ? [] : ['down']);
    expect(step(['down'], ['down'])).toBeNull();
    for (let t = 1; t < 8; t++) expect(step(['down'])).toBeNull();
    expect(step(['up'], ['up'])).toBeNull();
    for (let t = 1; t < 8; t++) expect(step(['up'])).toBeNull();
    expect(step(['up'])).toBe('up');
  });
});
