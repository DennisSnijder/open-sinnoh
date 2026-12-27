/** How far (CSS px) a finger goes sideways for a swipe, and how much further than it goes up or down. */
const SWIPE = { px: 40, over: 2 } as const;

/** The step of a finger that has moved (`dx`, `dy`): 1 on (to the left, as a page is turned), -1 back, 0 none (yet). */
export function swipeStep(dx: number, dy: number): 1 | -1 | 0 {
  if (Math.abs(dx) < SWIPE.px || Math.abs(dx) < SWIPE.over * Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}

/**
 * A finger's sideways swipe over `root` picks the tab beside the chosen one, round the ends (the bag's pockets). A list in
 * it needs `touch-action: pan-y`: the browser scrolls it up and down, which ends the gesture here (`pointercancel`).
 */
export function swipeTabs(root: HTMLElement): void {
  let from: { id: number; x: number; y: number } | null = null;
  root.addEventListener('pointerdown', (e) => {
    from = e.pointerType === 'touch' && e.isPrimary ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
  });
  root.addEventListener('pointermove', (e) => {
    const step = from?.id === e.pointerId ? swipeStep(e.clientX - from.x, e.clientY - from.y) : 0;
    if (!step) return;
    from = null;
    // None while they are covered: an item's actions, a question, an item being moved.
    const tabs = [...root.querySelectorAll<HTMLElement>('[role="tab"]')].filter((t) => !t.closest('[inert]'));
    const at = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
    if (at >= 0) tabs[(at + step + tabs.length) % tabs.length]!.click();
  });
  root.addEventListener('pointercancel', () => (from = null));
}
