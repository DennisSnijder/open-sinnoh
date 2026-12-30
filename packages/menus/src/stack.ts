/**
 * The app stack: one `AppModel` holding a stack of screens (the start menu pushes the bag, party, …).
 * Input is the field's `InputFrame`: pressed buttons, the d-pad held with auto-repeat, and taps by id.
 * A tick's presses (plus one repeat), then its tap, reach the top screen in BUTTONS order until one of them changes what it
 * shows: the rest are dropped, as a DS menu's task takes one of a frame's keys (A and B in one tick is A alone). The
 * d-pad's presses go together: they move the cursor (the Modern party sends the two that reach its next row).
 * While the top screen's dialog prints, the tick's input is the printer's (dialog.ts).
 */
import { DpadRepeat, type Button } from '@opensinnoh/core';
import type { AppModel, AppResult, AppView, InputFrame } from '@opensinnoh/contracts';
import type { Dialog } from './dialog.ts';

/** What a screen asks of the stack after an input. */
export type Step = { push: Screen } | 'pop' | { close: AppResult } | undefined;

export interface Screen {
  view(): AppView;
  /** One button press (auto-repeated d-pad included) or a tap on an element of the view. */
  input(i: { button: Button } | { tap: string }): Step;
  /**
   * Once per tick, before the input, with the tick's frame: screens that run on their own (the hatch and
   * evolution scenes). The evolution scene reads its presses and taps here and ignores `input`.
   */
  tick?(f: InputFrame): Step;
  /** Ticks between a held direction's repeats, where they are not REPEAT_EVERY (decomp SetAutorepeat's rate). */
  readonly repeatEvery?: number;
  /** The screen's messages: the stack prints them. `input` gets what a printed one takes (`dialog.active`). */
  readonly dialog?: Dialog | undefined;
  /** `AppModel.settled`, of the app's one screen. */
  settled?(): AppResult | null;
  /** Called when the screen above it has popped: what to do now (the party closes after an evolution). */
  resume?(): Step;
}

/** Gives a tick's inputs to `take` in turn until one of them changes what `shown` tells (the last one needs no look). */
export function takeOne<I>(inputs: readonly I[], take: (i: I) => void, shown: () => unknown): void {
  const last = inputs.length - 1;
  const before = last > 0 ? JSON.stringify(shown()) : '';
  for (const [n, i] of inputs.entries()) {
    take(i);
    if (n < last && JSON.stringify(shown()) !== before) return;
  }
}

export class AppStack implements AppModel {
  private readonly screens: Screen[];
  private readonly repeat = new DpadRepeat();

  constructor(
    root: Screen,
    private readonly result: AppResult,
  ) {
    this.screens = [root];
  }

  view(): AppView {
    return this.screens.at(-1)!.view();
  }

  settled(): AppResult | null {
    return this.screens.at(-1)!.settled?.() ?? null;
  }

  step(frame: InputFrame): AppResult | null {
    const ticked = this.apply(this.screens.at(-1)!.tick?.(frame));
    if (ticked) return ticked.result;
    const dialog = this.screens.at(-1)!.dialog;
    if (dialog?.printing) {
      const printed = this.apply(dialog.print(frame));
      return printed ? printed.result : null;
    }
    const dpad = (b: Button) => b === 'up' || b === 'down' || b === 'left' || b === 'right';
    const moves = frame.pressed.filter(dpad);
    const inputs: ({ button: Button } | { tap: string })[][] = [moves, ...frame.pressed.filter((b) => !dpad(b)).map((b) => [b])].filter((g) => g.length).map((g) => g.map((button) => ({ button })));
    const again = this.repeat.step(frame, this.screens.at(-1)!.repeatEvery);
    if (again) inputs.push([{ button: again }]);
    if (frame.tap !== undefined) inputs.push([{ tap: frame.tap }]);
    let done: { result: AppResult } | null = null;
    takeOne(
      inputs,
      (group) => {
        for (const i of group) if (!done && !this.screens.at(-1)!.dialog?.printing) done = this.apply(this.screens.at(-1)!.input(i));
      },
      () => done ?? [this.screens.length, this.view()],
    );
    return (done as { result: AppResult } | null)?.result ?? null;
  }

  /** Applies a screen's step; `{ result }` when the app closes. */
  private apply(step: Step): { result: AppResult } | null {
    if (step === undefined) return null;
    if (step === 'pop') {
      this.screens.pop();
      if (!this.screens.length) return { result: this.result };
      return this.apply(this.screens.at(-1)!.resume?.());
    }
    if ('push' in step) {
      this.screens.push(step.push);
      return null;
    }
    return { result: step.close };
  }
}

/** Moves a cursor in a grid of `count` stops with `columns` columns (lists wrap, grids stop at edges). */
export function moveCursor(cursor: number, count: number, columns: number, dir: Button): number {
  if (count === 0) return 0;
  if (columns <= 1) {
    if (dir === 'up') return (cursor - 1 + count) % count;
    if (dir === 'down') return (cursor + 1) % count;
    return cursor;
  }
  const col = cursor % columns;
  if (dir === 'left') return col > 0 ? cursor - 1 : cursor;
  if (dir === 'right') return col < columns - 1 && cursor + 1 < count ? cursor + 1 : cursor;
  if (dir === 'up') return cursor - columns >= 0 ? cursor - columns : cursor;
  if (dir === 'down') {
    if (cursor + columns < count) return cursor + columns;
    // From the row above a short last row, drop onto its last stop (e.g. a lone CANCEL).
    const lastRowStart = count - 1 - ((count - 1) % columns);
    return cursor < lastRowStart ? count - 1 : cursor;
  }
  return cursor;
}

/** `name:<n>` → n (a tap id with an index), or null. */
export function tapIndex(tap: string, name: string): number | null {
  const m = new RegExp(`^${name}:(-?\\d+)$`).exec(tap);
  return m ? Number(m[1]) : null;
}

/** Decomp sub_0208C15C: up +1 and down −1 wrap between 1 and max; right +10 and left −10 stop at the ends. */
export function stepCount(count: number, max: number, b: Button): number {
  if (b === 'up') return count + 1 > max ? 1 : count + 1;
  if (b === 'down') return count - 1 < 1 ? max : count - 1;
  if (b === 'right') return Math.min(max, count + 10);
  if (b === 'left') return Math.max(1, count - 10);
  return count;
}
