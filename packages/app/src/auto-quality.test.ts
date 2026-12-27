import { describe, expect, it } from 'vitest';
import { AutoQuality, DS_SLOW_MS, parseQuality, qualityOf, SETTLE_FRAMES, SLOW_MS, storedStage, WINDOW_FRAMES } from './auto-quality.ts';

/** Stages taken by a watch so far, as the game counts them. */
const taken = new WeakMap<AutoQuality, number>();
const run = (q: AutoQuality, ms: number, frames: number, slowMs = SLOW_MS, stages = 1) => {
  const out: string[] = [];
  for (let i = 0; i < frames; i++) {
    const step = q.frame(ms, stages - (taken.get(q) ?? 0), slowMs);
    if (step === 'ease') taken.set(q, (taken.get(q) ?? 0) + 1);
    if (step) out.push(step);
  }
  return out;
};

describe('AutoQuality', () => {
  it('leaves a device at speed alone', () => {
    expect(run(new AutoQuality(null), 16.7, WINDOW_FRAMES * 20)).toEqual([]);
  });

  it('eases after two slow windows in a row, not one', () => {
    const q = new AutoQuality(null);
    expect(run(q, 40, WINDOW_FRAMES)).toEqual([]);
    expect(run(q, 16.7, WINDOW_FRAMES)).toEqual([]);
    expect(run(q, 40, WINDOW_FRAMES)).toEqual([]);
    expect(run(q, 40, WINDOW_FRAMES)).toEqual(['ease']);
  });

  it('the DS look is slow only under the DS’s own 30 fps', () => {
    expect(run(new AutoQuality(null), 33.4, WINDOW_FRAMES * 4, DS_SLOW_MS)).toEqual([]);
    expect(run(new AutoQuality(null), 45, WINDOW_FRAMES * 2, DS_SLOW_MS)).toEqual(['ease']);
  });

  it('keeps a step that helped and stops watching', () => {
    const q = new AutoQuality(null);
    expect(run(q, 40, WINDOW_FRAMES * 2)).toEqual(['ease']);
    expect(run(q, 30, SETTLE_FRAMES + WINDOW_FRAMES)).toEqual(['keep']);
    expect(run(q, 40, WINDOW_FRAMES * 4)).toEqual([]);
  });

  it('takes back a step that did not help (a browser capped at 30 fps) and does not try again', () => {
    const q = new AutoQuality(null);
    expect(run(q, 33.3, WINDOW_FRAMES * 2)).toEqual(['ease']);
    expect(run(q, 33.3, SETTLE_FRAMES + WINDOW_FRAMES)).toEqual(['revert']);
    expect(run(q, 33.3, WINDOW_FRAMES * 4)).toEqual([]);
  });

  it('goes on through the stages until one helps, then watches on', () => {
    const q = new AutoQuality(null);
    const trial = SETTLE_FRAMES + WINDOW_FRAMES;
    expect(run(q, 60, WINDOW_FRAMES * 2, SLOW_MS, 3)).toEqual(['ease']);
    // The first stage gives too little: the next follows at once.
    expect(run(q, 58, trial, SLOW_MS, 3)).toEqual(['ease']);
    expect(run(q, 40, trial, SLOW_MS, 3)).toEqual(['keep']);
    // Better, but still slow: the last stage.
    expect(run(q, 40, WINDOW_FRAMES * 2, SLOW_MS, 3)).toEqual(['ease']);
    expect(run(q, 20, trial, SLOW_MS, 3)).toEqual(['keep']);
    expect(run(q, 40, WINDOW_FRAMES * 4, SLOW_MS, 3)).toEqual([]);
  });

  it('stores the stages, and reads an old store as all of them', () => {
    expect([1, 2, 3].map((n) => qualityOf(n, 3))).toEqual(['eased-1', 'eased-2', 'eased']);
    expect(qualityOf(1, 1)).toBe('eased');
    expect([null, 'off', 'eased-1', 'eased-2', 'eased'].map((v) => storedStage(v as never, 3))).toEqual([0, 0, 1, 2, 3]);
    expect(run(new AutoQuality('eased-1'), 40, WINDOW_FRAMES * 2)).toEqual(['ease']);
  });

  it('keeps an answer for each style; one from before that was about the style in use', () => {
    expect(parseQuality(null, 'ds')).toEqual({});
    for (const word of ['eased', 'eased-1', 'eased-2', 'off'] as const) expect(parseQuality(word, 'cinematic')).toEqual({ cinematic: word });
    const both = { ds: 'eased', cinematic: 'off' } as const;
    expect(parseQuality(JSON.stringify(both), 'subtle')).toEqual(both);
    // Device data: what cannot be read is watched.
    for (const bad of ['', '{', 'null', '[]', '3', '{"ds":"slow","other":"off"}']) expect(parseQuality(bad, 'ds')).toEqual({});
  });

  it('does not count stalls, skipped windows or the frames after the step', () => {
    const q = new AutoQuality(null);
    run(q, 40, WINDOW_FRAMES - 1);
    expect(q.frame(2000, 0)).toBeNull();
    expect(run(q, 40, WINDOW_FRAMES - 1)).toEqual([]);
    q.skip();
    expect(run(q, 40, WINDOW_FRAMES * 2)).toEqual(['ease']);
    // Frames still slow from the step itself are left out: only those after them count.
    expect(run(q, 100, SETTLE_FRAMES)).toEqual([]);
    expect(run(q, 30, WINDOW_FRAMES)).toEqual(['keep']);
  });

  it('watches nothing once a stored answer exists or the player picks a style', () => {
    expect(run(new AutoQuality('eased'), 40, WINDOW_FRAMES * 4)).toEqual([]);
    expect(run(new AutoQuality('off'), 40, WINDOW_FRAMES * 4)).toEqual([]);
    const q = new AutoQuality(null);
    q.stop();
    expect(run(q, 40, WINDOW_FRAMES * 4)).toEqual([]);
  });
});
