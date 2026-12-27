/**
 * Reduce motion on this device (`lantern-nds:reduce-motion`, never in the save): the system's setting, or on whatever the
 * system says. It counts everywhere the system's does: what the app and the renderer draw read `reducedMotion`
 * (packages/render/src/motion.ts), the style sheets `:root[data-motion="reduce"]` beside the media query. Presentation only.
 */
import { setReduceMotion } from '@opensinnoh/render/motion';
import { readStored, store } from './device-store.ts';
import { followMotion } from './flashing.ts';

export const MOTION_KEY = 'lantern-nds:reduce-motion'; // a new key with the stored names' pre-rename prefix

export const MOTION_MODES = ['system', 'on'] as const;
export type MotionMode = (typeof MOTION_MODES)[number];

let mode: MotionMode = 'system';

export const motionMode = (): MotionMode => mode;

function apply(next: MotionMode): void {
  mode = next;
  setReduceMotion(next === 'on');
  if (next === 'on') document.documentElement.dataset.motion = 'reduce';
  else delete document.documentElement.dataset.motion;
  // Reduce flashing follows it until the player has chosen that one.
  followMotion();
}

/** Reads the choice and applies it. Call once at boot. */
export function startMotion(): void {
  apply(readStored(MOTION_KEY) === 'on' ? 'on' : 'system');
}

/** The player's choice: applied at once and stored; returns the error message when storage refuses. */
export function chooseMotion(next: MotionMode): string | null {
  apply(next);
  return store(MOTION_KEY, next);
}
