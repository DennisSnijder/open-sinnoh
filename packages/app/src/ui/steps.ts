/**
 * Cursor steps in place. A screen is drawn anew whenever its view changes (index.ts), which is simple, but a step of the
 * cursor is by far the most frequent change and the one a player waits for with a finger on the key. So a list says how
 * a step looks: by the places in its view that change with it (`cursor`, `menu.cursor`, `description`), what each does to
 * the elements on the page. A change anywhere else, or one a place refuses, draws the screen anew as ever.
 *
 * What a step may cost: the browser lays out, paints and layers the page again for almost any change to an element, and
 * with a full bag on it that is most of the work. A picture drawn again on its canvas needs none of the three. So a step
 * draws on canvases that are there already (cursor-layer.ts, `PixelFont.write`, `Art.paint`) and changes no element but the
 * two rows' marks for the style sheet and the screen reader (docs/decisions.md "A cursor step changes only what moved").
 */
import type { AppView } from '@opensinnoh/contracts';

/** One place's part of a step. */
export interface Change {
  /** The stop the cursor is on now: the focus goes there. */
  stop?: HTMLElement;
  /** Scrolls it into view; before anything has changed, while the layout is known. */
  reveal?(): void;
  apply(): void;
}

/** What a place does when it goes `from` one value `to` another; null: draw the screen anew. */
export type Place = (to: never, from: never) => Change | null;
export type Places = Readonly<Record<string, Place>>;

interface Steps {
  make(page: HTMLElement): Places;
  drawn?: ((page: HTMLElement) => void) | undefined;
  /** Made at the first step, for the elements that are on the page then. */
  places: Places | null;
}
const steps = new WeakMap<HTMLElement, Steps>();

/**
 * The screen `root` takes steps. `make`: the places of its view that a step may change, for the screen on the page (a long
 * list outlives the screen it was drawn with, long-list.ts); `drawn`: what is to be done there once it has been drawn anew.
 */
export function takesSteps<T extends HTMLElement>(root: T, make: (page: HTMLElement) => Places, drawn?: (page: HTMLElement) => void): T {
  steps.set(root, { make, drawn, places: null });
  return root;
}

/** The screen on the page, `shown`, was brought to the drawing `from` (long-list.ts): its steps are that one's. */
export function keepSteps(shown: HTMLElement, from: HTMLElement): void {
  const s = steps.get(from);
  if (s) steps.set(shown, { ...s, places: null });
  else steps.delete(shown);
}

/** The screen on the page has been drawn anew. */
export const stepsDrawn = (page: HTMLElement): void => steps.get(page)?.drawn?.(page);

type Plain = Record<string, unknown>;
const isPlain = (v: unknown): v is Plain => typeof v === 'object' && v !== null && !Array.isArray(v);

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === (b as unknown[]).length && a.every((v, i) => same(v, (b as unknown[])[i]));
  for (const key in a) if (!same((a as Plain)[key], (b as Plain)[key])) return false;
  for (const key in b) if (!(key in a) && (b as Plain)[key] !== undefined) return false;
  return true;
}

/** The places where two views differ, a field of a field at most (`menu.cursor`), with both values. A missing field is an undefined one. */
export function changes(from: Plain, to: Plain, depth = 1, at = ''): [place: string, to: unknown, from: unknown][] {
  const out: [string, unknown, unknown][] = [];
  const look = (key: string) => {
    const [a, b] = [from[key], to[key]];
    if (a === b) return;
    if (depth > 0 && isPlain(a) && isPlain(b)) out.push(...changes(a, b, depth - 1, `${at}${key}.`));
    else if (!same(a, b)) out.push([at + key, b, a]);
  };
  for (const key in to) look(key);
  for (const key in from) if (!(key in to)) look(key);
  return out;
}

/** The step from the drawn view to the next on the screen `root`: its changes (none: nothing moved), or null when it must be drawn anew. */
export function stepOf(root: HTMLElement, from: AppView, to: AppView): Change[] | null {
  const s = steps.get(root);
  if (!s || from.app !== to.app) return null;
  const out: Change[] = [];
  for (const [place, now, was] of changes(from as unknown as Plain, to as unknown as Plain)) {
    s.places ??= s.make(root);
    const change = s.places[place]?.(now as never, was as never);
    if (!change) return null;
    out.push(change);
  }
  return out;
}

/** The cursor's marks on its row, but for how it looks: as `stop` (apps.ts) writes them, with the one Tab stop of a list that has one. */
export function markStop(row: HTMLElement, cursor: boolean): void {
  row.classList.toggle('is-cursor', cursor);
  if (cursor) row.setAttribute('aria-current', 'true');
  else row.removeAttribute('aria-current');
  if (row.hasAttribute('tabindex')) row.tabIndex = cursor ? 0 : -1;
}
