/**
 * The automatic quality step. A device that cannot hold the visuals' cost eases them in stages: the enhanced styles drop
 * their costliest passes first (`easeSteps`, enhanced/config.ts), the DS look has one stage and draws the field at half
 * the sharpness (`easedPixelRatio`, layout.ts; not with RENDER SCALE on FULL). The stored style is never touched, so the
 * Options keep showing the player's choice and say that it is eased.
 *
 * Stages are a trial: frames that do not get faster go on to the next stage, and when the last does not help either,
 * something else limits them (a browser capped at 30 fps in low power mode, a busy main thread): the trial's stages are
 * taken back, nothing is said or stored, and the session stops watching. Stages that help are stored, announced once, and
 * watched on. Each style has its own answer. One picked by hand after it was eased, also the one shown now, is final: the
 * look is the player's, and that style is not watched again on this device.
 */
import { readStored, store } from './device-store.ts';
import { VISUAL_STYLES, type VisualStyle } from './visuals.ts';

export const AUTO_QUALITY_KEY = 'lantern-nds:auto-quality'; // the stored names keep the pre-rename prefix

/** A style's: how many stages helped and stay (`eased`: all of them); `off`, the player chose the full look after it. Absent: watching. */
export type StoredQuality = 'eased' | 'eased-1' | 'eased-2' | 'off' | null;

/** Display frames in one measure (about 2 s at 60 Hz, 4 s at 30). */
export const WINDOW_FRAMES = 120;
/** Slow windows in a row before the step. */
const SLOW_WINDOWS = 2;
/** A window's median interval over this is slow: under about 38 fps. */
export const SLOW_MS = 26;
/** The DS look's: under about 28 fps, so a browser capped at 30 fps, the DS's own rate, is not put to the trial. */
export const DS_SLOW_MS = 36;
/** Frames left out after the step (programs compile, the buffers resize). */
export const SETTLE_FRAMES = 30;
/** The step helped: the median fell to this share of what it was. */
const HELPED = 0.85;
/** A gap over this is no frame (a stall, a tab switch): the window starts again. */
const GAP_MS = 250;

export type QualityStep = 'ease' | 'keep' | 'revert';

export class AutoQuality {
  private readonly samples: number[] = [];
  private slow = 0;
  private settle = 0;
  /** The median before the first stage of the trial, while one runs. */
  private before: number | null = null;
  private watching: boolean;

  constructor(stored: StoredQuality) {
    this.watching = stored !== 'off' && stored !== 'eased';
  }

  /** One drawn display frame's interval, slow over `slowMs`, with `left` stages to go. Returns what to do, if anything. */
  frame(ms: number, left: number, slowMs = SLOW_MS): QualityStep | null {
    if (!this.watching) return null;
    if (ms > GAP_MS) {
      this.samples.length = 0;
      return null;
    }
    if (this.settle > 0) {
      this.settle--;
      return null;
    }
    this.samples.push(ms);
    if (this.samples.length < WINDOW_FRAMES) return null;
    const median = this.samples.sort((a, b) => a - b)[WINDOW_FRAMES >> 1]!;
    this.samples.length = 0;
    if (this.before !== null) {
      if (median <= this.before * HELPED) {
        this.before = null;
        this.slow = 0;
        return 'keep';
      }
      if (left <= 0) {
        this.watching = false;
        return 'revert';
      }
      this.settle = SETTLE_FRAMES;
      return 'ease';
    }
    this.slow = median > slowMs && left > 0 ? this.slow + 1 : 0;
    if (this.slow < SLOW_WINDOWS) return null;
    this.before = median;
    this.settle = SETTLE_FRAMES;
    return 'ease';
  }

  /** The window so far does not count (a frame that is not the field). */
  skip(): void {
    this.samples.length = 0;
  }

  /** The player picked a style: nothing more to watch this session. */
  stop(): void {
    this.watching = false;
  }
}

/** The stored answers by style. */
export type StyleQuality = Partial<Record<VisualStyle, Exclude<StoredQuality, null>>>;

const ANSWERS: readonly unknown[] = ['eased', 'eased-1', 'eased-2', 'off'] satisfies StoredQuality[];

/** Parses the stored answers (device data: what is unreadable is watched). One word, from before each style had its own, was about `style`, the one in use. */
export function parseQuality(raw: string | null, style: VisualStyle): StyleQuality {
  if (raw === null) return {};
  if (ANSWERS.includes(raw)) return { [style]: raw };
  try {
    const v = JSON.parse(raw) as Record<string, unknown> | null;
    return Object.fromEntries(VISUAL_STYLES.filter((s) => ANSWERS.includes(v?.[s])).map((s) => [s, v![s]]));
  } catch {
    return {};
  }
}

/** The stored answers. An older one is stored again by style at once: the style in use may change before the next answer. */
export function readQuality(style: VisualStyle): StyleQuality {
  const raw = readStored(AUTO_QUALITY_KEY);
  const quality = parseQuality(raw, style);
  if (ANSWERS.includes(raw)) storeQuality(quality);
  return quality;
}

/** The stages of `steps` a stored answer stands for. */
export function storedStage(v: StoredQuality, steps: number): number {
  if (v === 'eased') return steps;
  return v === 'eased-1' || v === 'eased-2' ? Math.min(steps, Number(v.slice(-1))) : 0;
}

/** What to store for `stage` of `steps`. */
export function qualityOf(stage: number, steps: number): Exclude<StoredQuality, null> {
  return stage >= steps ? 'eased' : stage === 1 ? 'eased-1' : 'eased-2';
}

/** Blocked storage keeps it for this visit. */
export function storeQuality(quality: StyleQuality): void {
  store(AUTO_QUALITY_KEY, JSON.stringify(quality));
}
