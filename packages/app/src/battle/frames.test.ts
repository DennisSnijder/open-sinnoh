import { describe, expect, it } from 'vitest';
import type { Ui2dAnimation } from '@opensinnoh/contracts';
import { capFlash, setReduceFlashing } from '@opensinnoh/render/flash';
import { frameAt, trainerFlash, trainerFrame, windowBelow } from './frames.ts';

/** Frames as [cell, 60 Hz frames]. */
const anim = (mode: Ui2dAnimation['mode'], ...frames: [number, number][]): Ui2dAnimation => ({ mode, loopStart: 0, frames: frames.map(([cell, ticks]) => ({ cell, ticks })) });

describe('frameAt', () => {
  it('a forward animation stays on its last frame, a looping one goes round', () => {
    const cells = (mode: Ui2dAnimation['mode']) => [0, 1, 2, 4, 5, 6, 8].map((t) => frameAt(anim(mode, [3, 2], [7, 3]), t).cell);
    expect(cells('forward')).toEqual([3, 3, 7, 7, 7, 7, 7]);
    expect(cells('loop')).toEqual([3, 3, 7, 7, 3, 3, 7]);
  });
});

describe('trainerFrame', () => {
  const rest = anim('loop', [8, 4]);
  const intro = anim('forward', [0, 4], [1, 6], [8, 40]);
  const slideIn = anim('loop', [9, 4]);
  const cells = (animations: Ui2dAnimation[], introAt: number | undefined, ticks: number[], calm = false) => ticks.map((t) => trainerFrame(animations, introAt, t, calm).cell);

  it('slides in with its slide-in pose, then plays the intro at two frames a tick and keeps its last', () => {
    expect(cells([rest, intro, slideIn], 62, [0, 61, 62, 63, 64, 66, 67, 86, 87, 1000])).toEqual([9, 9, 0, 0, 1, 1, 8, 8, 8, 8]);
  });
  it('slides in at rest without a slide-in pose', () => {
    expect(cells([rest, intro], 62, [0, 61, 62])).toEqual([8, 8, 0]);
  });
  it('is at rest when it comes back to speak, and throughout with reduce motion', () => {
    expect(cells([rest, intro, slideIn], undefined, [0, 62, 500])).toEqual([8, 8, 8]);
    expect(cells([rest, intro, slideIn], 62, [0, 62, 66, 500], true)).toEqual([8, 8, 8, 8]);
  });
  it('a picture at rest may move (Palmer), but not with reduce motion', () => {
    const cape = anim('loop', [0, 12], [1, 12]);
    expect(cells([cape, intro], undefined, [0, 5, 6, 11, 12])).toEqual([0, 0, 1, 1, 0]);
    expect(cells([cape, intro], undefined, [0, 6], true)).toEqual([0, 0]);
  });
  it('an ordinary trainer has only its rest, a plain picture only its first cell', () => {
    expect(cells([anim('loop', [0, 4])], 62, [0, 62, 90])).toEqual([0, 0, 0]);
    expect(trainerFrame(undefined, 62, 70, false).cell).toBe(0);
  });
});

describe('trainerFlash', () => {
  const intro: Ui2dAnimation = { mode: 'forward', loopStart: 0, frames: [{ cell: 0, ticks: 4 }, { cell: 1, ticks: 5 }, { cell: 2, ticks: 60, flash: true }] };
  const levels = (animations: Ui2dAnimation[] | undefined, introAt?: number) => Array.from({ length: 12 }, (_, i) => trainerFlash(animations, introAt, 65 + i));

  it('goes to white and back in eight ticks as the marked frame comes up', () => {
    expect(levels([intro, intro], 62)).toEqual([0, 0, 4, 8, 12, 16, 12, 8, 4, 0, 0, 0]);
  });
  it('is none without a marked frame or an intro', () => {
    expect(new Set([...levels([intro, anim('forward', [0, 4])], 62), ...levels([intro, intro]), ...levels(undefined, 62)])).toEqual(new Set([0]));
  });
  it('is capped with Reduce flashing', () => {
    const top = Math.max(...levels([intro, intro], 62)) / 16;
    expect(capFlash(top)).toBe(1);
    setReduceFlashing(true);
    expect(capFlash(top)).toBeLessThan(0.5);
    setReduceFlashing(false);
  });
});

describe('windowBelow', () => {
  it('the message window comes up from under the screen as the battle fades in, and then stands', () => {
    expect([1, 0.875, 0.5, 0.125, 0].map((fade) => windowBelow(48, fade))).toEqual([48, 42, 24, 6, 0]);
  });
});
