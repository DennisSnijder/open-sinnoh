/** Browser focus follows menu redraws without changing the headless game's input model. */
const CONTROLS = 'button:not(:disabled):not([tabindex="-1"]), input, select, textarea, [tabindex="0"]';

/** A set of tabs or radios has one Tab stop, the chosen one; the arrows reach the others (`menuKey`). */
const ROVING = '[role="tab"]:not(:disabled), [role="radio"]:not(:disabled)';

/** Answers that wait for their question to print (`.to-come`) have their room, but take no focus yet. */
const usable = (e: HTMLElement) => e.getClientRects().length > 0 && !e.closest('[inert]') && getComputedStyle(e).visibility !== 'hidden';
const controls = (root: HTMLElement, which = CONTROLS) => [...root.querySelectorAll<HTMLElement>(which)].filter(usable);

/** Brings the cursor row into view: a list region scrolls itself only (scrollIntoView would also scroll the sheet's clipping ancestors). */
export function scrollToCursor(root: HTMLElement): void {
  // A list drawn again as a new element says where the last one stood (Options).
  for (const l of root.querySelectorAll<HTMLElement>('[data-scroll-top]')) l.scrollTop = Number(l.dataset.scrollTop);
  const cursor = root.querySelector<HTMLElement>('.is-cursor');
  let list = cursor?.closest<HTMLElement>('[data-scrolls]');
  if (!list) cursor?.scrollIntoView({ block: 'nearest' });
  // A region can stand in another (the Modern summary's ribbons in its sheet): from the inside out.
  for (; cursor && list; list = list.parentElement!.closest<HTMLElement>('[data-scrolls]')) {
    const l = list.getBoundingClientRect();
    const c = cursor.getBoundingClientRect();
    if (list.dataset.scrolls === 'center') {
      // A list that keeps its cursor in the middle (the Modern Pokédex, as the DS's wheel).
      list.scrollTop += c.top + cursor.offsetHeight / 2 - (l.top + list.clientHeight / 2);
      continue;
    }
    const pad = parseFloat(getComputedStyle(list).scrollPaddingTop) || 0;
    if (c.top < l.top + pad) list.scrollTop -= l.top + pad - c.top;
    else if (c.bottom > l.bottom - pad) list.scrollTop += c.bottom - (l.bottom - pad);
  }
}

/** What `isolatePrompt` has covered. */
let covered: HTMLElement[] = [];

/** The question, action menu, message or count (the mart's) that waits in a screen. */
export const promptIn = (root: HTMLElement): HTMLElement | null => root.querySelector<HTMLElement>('.yes-no, .app-menu, .party-menu, .msg-box.waiting, .os-layer, .mm-prompt') ?? root.querySelector<HTMLElement>('.qty-count');

/** What `isolatePrompt` covered is free again: a list that stays on the page shows the next drawing. */
export function uncover(): void {
  for (const e of covered) e.inert = false;
  covered = [];
}

/** Covered menu rows cannot receive browser focus while a `prompt` waits. */
export function isolatePrompt(root: HTMLElement, prompt: HTMLElement | null): void {
  if (!prompt) return;
  // A count (the mart's): only its controls, so focus goes to the count and Space/Enter confirm it (focus left on
  // the picked row re-picked the row).
  const keep = prompt.matches('.qty-count') ? (e: HTMLElement) => e.matches('.qty-step, .qty-count, [data-tap="back"]') : (e: HTMLElement) => prompt.contains(e);
  covered = [...root.querySelectorAll<HTMLElement>(CONTROLS)].filter((e) => !e.inert && !keep(e));
  for (const e of covered) e.inert = true;
}

export function focusKey(e: Element | null): string | null {
  if (!(e instanceof HTMLElement)) return null;
  return e.dataset.focus ?? e.dataset.tap ?? null;
}

export function focusTarget(root: HTMLElement): HTMLElement {
  const cursor = [...root.querySelectorAll<HTMLElement>('.is-cursor')].filter(usable).at(-1);
  if (cursor?.matches(CONTROLS)) return cursor;
  // One at a time: whether a stop can be used is a question to the layout, and a long list has hundreds.
  // The naming screen's text field is for `wireTyping` alone: on a phone it would open the soft keyboard.
  const first = (within: HTMLElement) => [...within.querySelectorAll<HTMLElement>(CONTROLS)].find((e) => e.dataset.typing === undefined && usable(e));
  return (cursor && first(cursor)) ?? first(root) ?? root;
}

/**
 * The stop the app last focused off the cursor (its `focusKey`), as a screen with no cursor on a button opens or redraws.
 * It is marked `data-placed` and gets no ring, which would look like a second cursor; the player's own Tab or arrow shows one.
 */
let placed: string | null = null;

/** `roving`: a tab the arrows have just reached keeps focus through a draw that does not show it chosen yet (two arrows within a frame). */
export function restoreMenuFocus(root: HTMLElement, key: string | null, followCursor = false, roving = false): void {
  const which = roving ? `${CONTROLS}, ${ROVING}` : CONTROLS;
  const within = key === null ? [] : followCursor ? [...root.querySelectorAll<HTMLElement>('.is-cursor')] : [root];
  const same = within.flatMap(e => [e, ...e.querySelectorAll<HTMLElement>(which)]).find(e => focusKey(e) === key && e.matches(which) && usable(e));
  const target = same ?? focusTarget(root);
  if (!same) placed = focusKey(target);
  if (placed !== null && focusKey(target) === placed) target.dataset.placed = '';
  target.focus({ preventScroll: true });
}

/**
 * The cursor steps to `stop` in place (steps.ts): the focus goes where `restoreMenuFocus` puts it in a new drawing. A stop
 * under the cursor has no ring, so `data-placed`, which costs a step a round of styles, comes when the cursor leaves without the focus.
 */
export function stepFocus(root: HTMLElement, stop: HTMLElement, followCursor: boolean): void {
  const old = document.activeElement as HTMLElement | null;
  if (!followCursor && old && root.contains(old) && focusKey(old) !== null) {
    if (focusKey(old) === placed) old.dataset.placed = '';
    return;
  }
  if (old?.dataset.placed !== undefined) delete old.dataset.placed;
  placed = focusKey(stop);
  stop.focus({ preventScroll: true });
}

/** Focuses the stop the player's key moved to. */
function reach(stop: HTMLElement | undefined): void {
  placed = null;
  if (stop) delete stop.dataset.placed;
  stop?.focus();
}

/** Tab stays in the modal; tabs/radios use their native composite navigation pattern. */
export function menuKey(event: KeyboardEvent, root: HTMLElement): void {
  if (event.key === 'Tab') {
    event.preventDefault();
    const stops = controls(root);
    const i = stops.indexOf(document.activeElement as HTMLElement);
    reach(stops[(i + (event.shiftKey ? stops.length - 1 : 1)) % stops.length]);
    return;
  }
  const focused = document.activeElement as HTMLElement;
  const role = focused.getAttribute('role');
  if ((role !== 'tab' && role !== 'radio') || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  event.stopPropagation();
  const siblings = [...focused.parentElement!.querySelectorAll<HTMLButtonElement>(`[role="${role}"]:not(:disabled)`)];
  const i = siblings.indexOf(focused as HTMLButtonElement);
  const at = event.key === 'Home' ? 0 : event.key === 'End' ? siblings.length - 1 : (i + (event.key === 'ArrowLeft' ? siblings.length - 1 : 1)) % siblings.length;
  reach(siblings[at]);
  siblings[at]!.click();
}
