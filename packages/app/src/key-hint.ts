/**
 * A key named to a new player who waits without it: one sentence in the toasts' place, shown only while the keyboard is
 * in use (never by touch or on a pad) once the player has waited `after` ticks, and gone as soon as the key is used.
 * The intro's first message names A (title/new-game-flow.ts), the first minutes in the field say how to walk
 * (ui/index.ts); every other key is in Options › Controls.
 */
import { toast } from '@opensinnoh/ui';
import { controls } from './input.ts';

/** The toast's four frames out (os.css). */
const OUT_MS = 4 * (1000 / 30);

export class KeyHint {
  private shown: HTMLElement | null = null;
  private waited = 0;

  constructor(
    private readonly slot: HTMLElement,
    private readonly after: number,
  ) {}

  /** One tick: the sentence while the player waits without the key, or null (it was used, or is not asked for now). */
  tick(text: string | null): void {
    if (text === null || controls.device !== 'keys') {
      this.waited = 0;
      const old = this.shown;
      this.shown = null;
      old?.classList.replace('in', 'out');
      if (old) setTimeout(() => old.remove(), OUT_MS);
      return;
    }
    // Another toast in the slot goes first; one that took this one's place gives it back.
    if (++this.waited < this.after || this.slot.firstElementChild) return;
    this.slot.append((this.shown = toast(text, false)));
  }
}
