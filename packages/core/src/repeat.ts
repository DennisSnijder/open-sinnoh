import type { Button } from './replay.ts';

/** Held d-pad auto-repeat, in 30 Hz ticks: the first repeat, then every (decomp SetAutorepeat(4, 8), counted by ReadKeypadAndTouchpad once a tick). */
export const REPEAT_DELAY = 8;
export const REPEAT_EVERY = 4;
const DIRS: readonly Button[] = ['up', 'down', 'left', 'right'];

/** Counts how long a direction is held; `step` once a tick. */
export class DpadRepeat {
  private held: Button | null = null;
  private ticks = 0;

  constructor(private readonly dirs: readonly Button[] = DIRS) {}

  /** The direction that repeats this tick (its first press is the frame's own), or null. */
  step(frame: { held: readonly Button[]; pressed: readonly Button[] }, every = REPEAT_EVERY): Button | null {
    const dir = this.dirs.find((d) => frame.held.includes(d)) ?? null;
    // Let go and pressed again between two ticks is a new press: its count starts over.
    if (dir !== this.held || (dir && frame.pressed.includes(dir))) {
      this.held = dir;
      this.ticks = 0;
      return null;
    }
    return dir && ++this.ticks >= REPEAT_DELAY && (this.ticks - REPEAT_DELAY) % every === 0 ? dir : null;
  }
}
