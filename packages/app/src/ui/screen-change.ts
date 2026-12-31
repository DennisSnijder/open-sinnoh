/**
 * How one menu screen takes another's place. The model changes at once and the new screen takes input at once; what is
 * here is only seen, over it, and never waited for:
 * - a full screen (any menu app in the map's place) comes and goes through black, `HALF` each way: the screen before stays
 *   until the black is whole, then the new one shows. The DS fades its screens the same way, in 6 steps where this has 3;
 * - a window over the field (the start menu, SAVE, a mart's menu and, at a desk, its list) comes and goes with its dimming in `STEPS` steps
 *   (`--ui-shown`, ui.css).
 * A change during another starts from what is on screen, so there is one black and at most one screen under it, however
 * fast the presses come. Reduced motion has none of it: the screen before stays until the new one can be drawn whole.
 */
import { reducedMotion } from '@opensinnoh/render/motion';
import { el } from './core.ts';
import { TICK } from './transition.ts';

/** The way to black, and the way back from it, in ms. */
export const HALF = 3 * TICK;
const STEPS = 4;

const calm = () => reducedMotion().matches;

/** How far in a window stands now, 0 (gone) to 1. */
const shownOf = (node: HTMLElement): number => Number(getComputedStyle(node).getPropertyValue('--ui-shown'));

/** Moves a window (`node`: its host, or the Pokétch) in or out, from where it stands. */
export function moveWindow(node: HTMLElement, from: number, to: 0 | 1, done?: () => void): void {
  for (const a of node.getAnimations()) a.cancel();
  const steps = Math.round(Math.abs(to - from) * STEPS);
  if (!steps || calm()) return done?.();
  // Its first step shows at once: neither an empty frame before it comes nor a press without an answer.
  const a = node.animate({ '--ui-shown': [String(from), String(to)] } as PropertyIndexedKeyframes, { duration: steps * TICK, easing: `steps(${steps}, start)`, fill: to ? 'none' : 'forwards' });
  if (done) a.onfinish = done;
}

export const windowShown = (node: HTMLElement): number => (node.hidden ? 0 : shownOf(node));

export class Screens {
  /** What the open screen is drawn in; a new one for each screen, so the one before stays as it is while it leaves. */
  host: HTMLElement;
  private readonly curtain = el('div', 'ui-curtain');
  private open: { app: string | null; full: boolean } = { app: null, full: false };
  /** The screen before, while it shows; `shown`: how far in it stood when it was taken off the page to come back. */
  private was: { host: HTMLElement; app: string | null; shown: number } | null = null;
  private black: Animation | null = null;
  /** Hides the new screen on the way to black. */
  private hiding: Animation | null = null;
  /** What the new screen still needs (its backdrop's colours): the black is held for it. */
  private pending: Promise<unknown> | null = null;

  /** `listen` wires a new host. */
  constructor(private readonly listen: (host: HTMLElement) => void) {
    this.host = this.fresh();
    this.host.hidden = true;
    this.curtain.hidden = true;
  }

  /** The nodes for the layer. */
  get nodes(): HTMLElement[] {
    return [this.host, this.curtain];
  }

  private fresh(): HTMLElement {
    const host = el('div', 'ui-host');
    this.listen(host);
    return host;
  }

  get app(): string | null {
    return this.open.app;
  }

  /** True when no menu screen is open and no leaving screen or fade curtain remains in the DOM. */
  get idle(): boolean {
    return this.open.app === null && this.was === null && this.black === null;
  }

  is(app: string | null, full: boolean): boolean {
    return this.open.app === app && this.open.full === full;
  }

  /** Before `app` is drawn: a scene that redraws itself in place must not find itself on the page in the screen that leaves. */
  comesBack(app: string): void {
    if (this.was?.app !== app) return;
    this.was.shown = shownOf(this.was.host);
    this.was.host.remove();
  }

  /**
   * Puts a new empty host in the last one's place, for `app` (null: the field). `ready`: what it cannot be shown without.
   * `dark`: the view is black already. `cut`: the two screens have a move of their own.
   */
  change(app: string | null, full: boolean, o: { ready?: Promise<unknown> | null; dark?: boolean; cut?: boolean } = {}): void {
    const old = this.host;
    const before = this.open;
    this.open = { app, full };
    this.host = this.fresh();
    this.host.hidden = app === null;
    old.before(this.host);
    // Only a picture from here on.
    old.className = 'ui-was';
    old.inert = true;
    old.setAttribute('aria-hidden', 'true');
    old.querySelector('[data-screen]')?.removeAttribute('data-screen');
    const back = this.was?.app === app ? this.was : null;
    back?.host.remove();
    if (back) this.was = null;
    if (o.cut) return old.remove();
    this.waitFor(o.ready ?? null);
    if (calm()) return this.replace(old, before.app);
    const at = this.black && Number(this.black.currentTime);
    if (at !== null && at < HALF) {
      // The screen this one replaces had not shown yet.
      this.hiding!.cancel();
      old.remove();
      return back ? this.darken(2 * HALF - at) : this.darken(at);
    }
    if (full || before.full) {
      this.was = { host: old, app: before.app, shown: 1 };
      return this.darken(at !== null ? 2 * HALF - at : o.dark ? HALF : 0);
    }
    if (app !== null) moveWindow(this.host, back?.shown ?? 0, 1);
    if (before.app === null) return old.remove();
    this.was = { host: old, app: before.app, shown: 1 };
    old.classList.add('is-leaving');
    moveWindow(old, shownOf(old), 0, () => this.gone(old));
  }

  /** The view has another size: what leaves was laid out for the last one. */
  resized(): void {
    this.gone(this.was?.host);
    if (this.black && Number(this.black.currentTime) < HALF) this.darken(HALF);
  }

  private gone(host: HTMLElement | undefined): void {
    host?.remove();
    if (this.was?.host === host) this.was = null;
  }

  /** The black from `at` ms on: before `HALF` it closes over the last screen, after it opens on the new one. */
  private darken(at: number): void {
    if (!this.black) {
      this.curtain.hidden = false;
      this.black = this.curtain.animate({ opacity: [0, 1, 0] }, 2 * HALF);
      this.black.onfinish = () => {
        this.black = null;
        this.curtain.hidden = true;
      };
    }
    this.black.playbackRate = 1;
    this.black.currentTime = at;
    this.hiding?.cancel();
    // The way back from it is already half done: what comes back was here a moment ago, and lacks nothing.
    if (at > HALF) this.pending = null;
    if (at >= HALF) return this.closed();
    // Not `visibility`: the new screen has the focus already.
    this.hiding = this.host.animate({ opacity: [0, 0] }, HALF);
    this.hiding.currentTime = at;
    this.hiding.onfinish = () => this.closed();
  }

  /** The black is whole: the last screen goes. */
  private closed(): void {
    this.gone(this.was?.host);
    if (!this.pending || !this.black) return;
    // At rate 0 rather than paused: it is still running, for who waits for the page to come to rest.
    this.black.playbackRate = 0;
    this.black.currentTime = HALF;
  }

  private waitFor(ready: Promise<unknown> | null): void {
    this.pending = ready;
    void ready?.finally(() => {
      if (this.pending !== ready) return;
      this.pending = null;
      if (this.black) this.black.playbackRate = 1;
      this.host.classList.remove('is-unseen');
      if (calm()) this.gone(this.was?.host);
    });
  }

  /** Reduced motion: from one screen to the next in one frame. */
  private replace(old: HTMLElement, app: string | null): void {
    if (this.was) old.remove();
    else this.was = { host: old, app, shown: 1 };
    if (this.pending) this.host.classList.add('is-unseen');
    else this.gone(this.was.host);
  }
}
