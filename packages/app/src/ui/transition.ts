/**
 * A screen's moves between two of its views, played over the new one. The model changes at once and the new view takes
 * input at once, so a transition never holds a press back; the next change ends it. What leaves the screen is drawn
 * again from the old view as a ghost. With reduced motion there are none.
 */
import { reducedMotion } from '@opensinnoh/render/motion';

/** The DS's vertical blank and main loop, in ms. */
export const VBLANK = 1000 / 60;
export const TICK = 1000 / 30;

/** Keyframes that show a node only from `from` to `to` (0–1) of its animation. */
export const during = (from: number, to: number): Keyframe[] => [
  { opacity: from ? 0 : 1, offset: 0, easing: 'steps(1, end)' },
  ...(from ? [{ opacity: 1, offset: from, easing: 'steps(1, end)' }] : []),
  ...(to < 1 ? [{ opacity: 0, offset: to, easing: 'steps(1, end)' }] : []),
  { opacity: to < 1 ? 0 : 1, offset: 1 },
];

/** The running `endless` animations, and what ends them. */
const running = new Set<Animation>();
let watch: MutationObserver | null = null;

/**
 * Plays `frames` on `node` over and over, `ms` a round, while it is on the page. Every endless animation of a script goes
 * through here: the browser keeps a running one, and with it its node, after a redraw has replaced the node.
 */
export function endless(node: HTMLElement, frames: Keyframe[], ms: number): Animation {
  return again(node.animate(frames, { duration: ms, iterations: Infinity }));
}

/** Plays an `endless` animation that was ended (`finish`) from its start: much less than a new one. */
export function again(a: Animation): Animation {
  a.play();
  running.add(a);
  watch ??= new MutationObserver(() => {
    for (const a of running) {
      if ((a.effect as KeyframeEffect).target!.isConnected) continue;
      a.cancel();
      running.delete(a);
    }
    if (!running.size) watch!.disconnect();
  });
  watch.observe(document, { childList: true, subtree: true });
  return a;
}

/** Ends an `endless` animation whose node stays on the page. */
export function finish(a: Animation): void {
  a.cancel();
  running.delete(a);
}

export interface Move<V, K> {
  kind: K;
  from: V;
  start: number;
  end: number;
}

export class Moves<V, K> {
  private shown: { root: HTMLElement; view: V; move: Move<V, K> | null } | null = null;

  /** `between`: the move from one view to the next and its length in ms, or null when nothing moves. */
  constructor(private readonly between: (from: V, to: V) => [K, number] | null) {}

  /**
   * The move `view` is drawn in: a new one after a change, or the running one (the screen is drawn again for the cursor,
   * and once more to fit the room). `root` is the screen's new element.
   */
  next(root: HTMLElement, view: V): Move<V, K> | null {
    const now = performance.now();
    const old = this.shown?.root.isConnected ? this.shown : null;
    let move = old?.move && old.move.end > now ? old.move : null;
    const change = old && !reducedMotion().matches ? this.between(old.view, view) : null;
    if (change) move = { kind: change[0], from: old!.view, start: now, end: now + change[1] };
    this.shown = { root, view, move };
    return move;
  }
}

/** Plays `frames` on `node` from `delay` ms into the move, for `duration` ms; before that it stands at the first frame, a ghost after it at the last. */
export function play(move: { start: number }, node: HTMLElement, frames: Keyframe[], delay: number, duration: number): Animation {
  const a = node.animate(frames, { delay, duration, fill: node.inert ? 'both' : 'backwards' });
  a.currentTime = performance.now() - move.start;
  return a;
}

/** Hides `node` until `ms` into the move. */
export const appear = (move: { start: number }, node: HTMLElement, ms: number): Animation => play(move, node, [{ visibility: 'hidden' }, { visibility: 'hidden' }], 0, ms);

/** Shows `picture` over the new view from `from` to `to` ms into the move only. */
export function flash<E extends HTMLElement>(move: { start: number }, picture: E, from: number, to: number): E {
  // The last keyframe is past `to`, where it is gone.
  play(move, picture, during(from / (to + TICK), to / (to + TICK)), 0, to + TICK);
  return ghost(move, picture, to);
}

/** Makes a drawing of the old view a picture only, gone `ms` into the move. */
export function ghost<E extends HTMLElement>(move: { start: number }, node: E, ms: number): E {
  for (const e of [node, ...node.querySelectorAll<HTMLElement>('*')]) {
    e.classList.remove('is-cursor');
    for (const k of ['tap', 'nav', 'focus']) delete e.dataset[k];
  }
  node.inert = true;
  node.setAttribute('aria-hidden', 'true');
  setTimeout(() => node.remove(), move.start + ms - performance.now());
  return node;
}
