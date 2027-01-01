/**
 * Keeps the page at its own top left corner. Nothing in OpenSinnoh scrolls the page itself (`body` has no overflow; lists
 * scroll inside their screens), but an iPhone can leave it moved: as a Home Screen app on iOS 27, turned sideways and back,
 * the page is drawn from under the status bar and the document stays moved up by that bar's height (59 to 62 px). What is
 * `position: fixed` is still painted in its place while touches go by the moved boxes, so every button has to be pressed
 * that much above where it is drawn. `scrollY` may say 0 then; the body's box tells. Going back to the origin sets it right.
 */

/** iOS still moves things after the turn's last event: look again then (ms). */
const AGAIN_MS = [300, 1000];

/** The page is somewhere else than where it is drawn. Not while a text field has the keyboard up, or the page is zoomed: those move it on purpose. */
export function pageMoved(w: Window): boolean {
  // The style gallery (dev builds) is one long page that does scroll.
  if (w.document.body.classList.contains('os-gallery')) return false;
  if ((w.visualViewport?.scale ?? 1) > 1.01 || w.document.activeElement?.matches('input, textarea')) return false;
  return Math.abs(w.scrollY) >= 1 || Math.abs(w.document.body.getBoundingClientRect().top) >= 1;
}

export function keepPageAtOrigin(w: Window = window): void {
  const look = () => {
    if (pageMoved(w)) w.scrollTo(0, 0);
  };
  let timers: number[] = [];
  const settle = () => {
    look();
    for (const t of timers) w.clearTimeout(t);
    timers = AGAIN_MS.map((ms) => w.setTimeout(look, ms));
  };
  for (const type of ['resize', 'orientationchange', 'pageshow', 'scroll']) w.addEventListener(type, settle);
  w.visualViewport?.addEventListener('resize', settle);
  w.visualViewport?.addEventListener('scroll', settle);
  // Whatever moved it without a word: one press misses at most.
  w.addEventListener('touchend', look, { capture: true, passive: true });
}
