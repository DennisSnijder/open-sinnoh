/**
 * "Reduce flashing": one presentation setting (`setReduceFlashing`, the app's Options › Device) that dampens the
 * screen flashes and white fades drawn over the field, the battle and the story scenes. It changes only what is
 * painted: the world, the battle, the scripts and their timing never read it, so replays and saves are the
 * same. A white overlay is capped at `FLASH_CAP` of full white and, where it is drawn every display frame
 * (`FlashLimiter`), eased at no more than `FLASH_SLEW` per second, so a strobe becomes a soft swell. A single
 * black fade is no flash and stays as it is. In a battle, where a move blends the backdrop and the Pokémon toward any
 * colour (`FadeLimiter`), saturated red is capped as white is, and so is what goes light and dark again and again.
 */

/** The most a white overlay may show while flashing is reduced (0 clear, 1 full white). */
export const FLASH_CAP = 0.25;
/** The fastest a white overlay may change while flashing is reduced, in alpha per second (0 to the cap in about 150 ms). */
export const FLASH_SLEW = 1.6;

let reduce = false;

export const setReduceFlashing = (on: boolean): void => {
  reduce = on;
};

export const reduceFlashing = (): boolean => reduce;

/** A white overlay's alpha, capped when flashing is reduced (for draws that are not made every display frame). */
export const capFlash = (alpha: number): number => (reduce ? Math.min(alpha, FLASH_CAP) : alpha);

/** Eases one white overlay frame by frame: the cap, then the slew. Off, it passes the alpha through. */
export class FlashLimiter {
  private level = 0;
  private at = 0;

  /** The alpha to draw for the wanted `alpha` at time `now` (ms). */
  apply(alpha: number, now = performance.now()): number {
    const dt = Math.min(Math.max(0, now - this.at) / 1000, 0.1);
    this.at = now;
    if (!reduce) return (this.level = alpha);
    const goal = Math.min(alpha, FLASH_CAP);
    const step = FLASH_SLEW * dt;
    this.level += Math.max(-step, Math.min(step, goal - this.level));
    return this.level;
  }

  /** A fade of `color`: white is limited, black passes (and lets the white level settle). */
  fade(color: 'white' | 'black', alpha: number, now = performance.now()): number {
    if (color === 'white') return this.apply(alpha, now);
    this.apply(0, now);
    return alpha;
  }
}

/** A blend toward a colour (BGR555), `amount` 0–16 (a move animation's palette fade). */
interface PaletteFade {
  color: number;
  amount: number;
}

/** What a turn between lighter and darker must span to count, in luminance (0–1) over a middling picture: a capped flash is under it. */
const SWING = 0.15;
/** Turns that come within this long of each other (ms) go on with the same flicker. */
const FLICKER_MS = 1000;
/** Down and up is one flash; the next turn makes it a flicker. */
const FLICKER_TURNS = 3;

const rgb555 = (c: number) => [(c & 31) / 31, ((c >> 5) & 31) / 31, ((c >> 10) & 31) / 31] as const;

/** Fading toward this colour is a flash by itself: it is near white, or a saturated red (WCAG 2.3.1: red at least 80 % of it). */
function flashes(color: number): boolean {
  const [r, g, b] = rgb555(color);
  return (r + g + b) / 3 > 0.7 || (r > 0.3 && r / (r + g + b) >= 0.8);
}

/** A fade toward a colour that flashes by itself, capped when flashing is reduced (for a picture that is there for a moment). */
export const capFade = <F extends PaletteFade>(fade: F | null): F | null => (reduce && fade && flashes(fade.color) ? { ...fade, amount: Math.min(fade.amount, 16 * FLASH_CAP) } : fade);

/** Limits one picture's palette fades (one per backdrop or Pokémon), asked every display frame. Off, they pass as they are. */
export class FadeLimiter {
  /** The luminance it last turned at or has reached since, and which way it goes (0: at rest). */
  private extreme = 0.5;
  private way: -1 | 0 | 1 = 0;
  private turned = -Infinity;
  private turns = 0;
  /** What is drawn while a flicker is held down, and after it until it meets the fade again; null: the fade itself. */
  private held: number | null = null;
  private at = 0;

  apply<F extends PaletteFade>(fade: F | null, now = performance.now()): F | null {
    if (!reduce) {
      this.turns = this.way = 0;
      this.held = null;
      this.extreme = 0.5;
      return fade;
    }
    const wanted = (capFade(fade)?.amount ?? 0) / 16;
    this.watch(fade ? 0.5 + (luminance(fade.color) - 0.5) * wanted : 0.5, now);
    const step = FLASH_SLEW * Math.min(Math.max(0, now - this.at) / 1000, 0.1);
    this.at = now;
    if (this.turns >= FLICKER_TURNS && now - this.turned < FLICKER_MS) this.held = Math.min(wanted, FLASH_CAP);
    else if (this.held !== null) this.held = wanted - this.held > step ? this.held + step : null;
    return fade && { ...fade, amount: 16 * (this.held ?? wanted) };
  }

  /** Counts the turns of the luminance `light`. */
  private watch(light: number, now: number): void {
    const moved = light - this.extreme;
    if (this.way !== 0 && moved * this.way >= 0) this.extreme = light;
    else if (Math.abs(moved) >= SWING) {
      this.turns = now - this.turned < FLICKER_MS ? this.turns + 1 : 1;
      this.turned = now;
      this.way = moved > 0 ? 1 : -1;
      this.extreme = light;
    }
  }
}

function luminance(color: number): number {
  const [r, g, b] = rgb555(color);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
