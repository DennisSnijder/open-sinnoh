/**
 * 0.84.0. The pointing hand that presses buttons in the catching lesson (decomp battle/indicator.c): it hops over the
 * button, two hops and more in a second, then drops on it. The battle and the battle bag time their presses by it; the
 * app draws it (`ui2d/choose_starter/cursor`, the starter choice's hand).
 */
export interface PointingHand {
  /** The button under it. `BattleView`: `fight`, `move` (the first) or `bag` on the command card; `BagView`: a tap id. */
  on: string;
  /** When it came: the `BattleView.tick` or, in the bag, the `GameState.tick` before its first tick. */
  from: number;
}

/** Ticks from the hand's coming to its press, and to its leaving (the button's screen goes then). */
export const HAND_TICKS = { press: 38, gone: 41 } as const;

/** Where the hand is `age` ticks after it came, in DS px under its place (Task_AnimateIndicator, two frames a tick). */
export function handDy(age: number): number {
  const frame = 2 * age;
  if (frame >= 79) return 2;
  if (frame >= 76) return 8;
  // The last hop ends with the hold before the drop.
  const angle = frame < 72 ? (frame * 10) % 180 : 170;
  return 0 - Math.trunc(Math.sin((angle * Math.PI) / 180) * 14);
}
