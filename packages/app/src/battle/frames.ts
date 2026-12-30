import type { Ui2dAnimation, Ui2dFrame } from '@opensinnoh/contracts';

/** A sheet animation's frame after `tick` ticks: a looping one goes round, a forward one stays on its last. */
export function frameAt(anim: Ui2dAnimation, tick: number): Ui2dFrame {
  const total = anim.frames.reduce((n, f) => n + f.ticks, 0);
  let left = anim.mode === 'loop' ? tick % total : tick;
  for (const f of anim.frames) {
    if (left < f.ticks) return f;
    left -= f.ticks;
  }
  return anim.frames[anim.frames.length - 1]!;
}

/** A trainer's picture runs two of its file's 60 Hz frames a tick (decomp Sprite.animSpeed). */
const SPEED = 2;

/**
 * An opposing trainer's front picture at the battle's `tick` (decomp Task_SetTrainerEncounter). Its sheet's animations:
 * 0 at rest, 1 the intro, and for some 2, the pose it slides in with (the others slide in at rest). From `introAt` on
 * the intro plays once and its last frame stays; without it (the trainer comes back to speak) it is at rest. `calm`
 * (reduce motion): at rest throughout. A sheet without animations has its first cell.
 */
export function trainerFrame(animations: Ui2dAnimation[] | undefined, introAt: number | undefined, tick: number, calm: boolean): Ui2dFrame {
  const [rest, intro, slideIn] = animations ?? [];
  if (!rest) return { cell: 0, ticks: 1 };
  if (calm) return rest.frames[0]!;
  if (introAt === undefined || !intro) return frameAt(rest, tick * SPEED);
  return tick < introAt ? frameAt(slideIn ?? rest, tick * SPEED) : frameAt(intro, (tick - introAt) * SPEED);
}

/** SysTask_ScreenFlashForThrow: the screen to white (of 16) in four ticks and back in four. */
const FLASH = [4, 8, 12, 16, 12, 8, 4, 0];

/** The white (0 to 16) of an opposing trainer's intro at the battle's `tick`: from the first of its frames marked `flash`. */
export function trainerFlash(animations: Ui2dAnimation[] | undefined, introAt: number | undefined, tick: number): number {
  const intro = animations?.[1]?.frames ?? [];
  const k = intro.findIndex((f) => f.flash);
  if (k < 0 || introAt === undefined) return 0;
  const start = introAt + Math.ceil(intro.slice(0, k).reduce((n, f) => n + f.ticks, 0) / SPEED);
  return FLASH[tick - start] ?? 0;
}

/**
 * How far below its place the message window still is at a battle's start, of `rows` it comes up over: it rises from under
 * the screen in the scene's first 17 frames, 3 px each (decomp SysTask_FlyInMessageBox), which are the 8 ticks of our fade
 * out of black (`fade` 1 to 0).
 */
export const windowBelow = (rows: number, fade: number): number => Math.round(rows * fade);
