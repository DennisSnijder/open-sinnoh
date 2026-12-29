/**
 * Long lists (the bag's pockets, what a shop sells or buys, the Modern Pokédex): hundreds of rows, each with its own drawn
 * text. A screen is drawn again whenever its view changes, a cursor step included; with every row made again, one step in a
 * full bag took a phone 100 ms. So these lists hand over their rows unmade, and the UI layer (index.ts `build`), which puts
 * every screen on the page, keeps the list that is there and makes only the rows that changed, and the parts beside it that
 * look different.
 */

/**
 * `key`: everything the row shows; a row with the same key at the same place stays. `mark`: what only the attributes of the
 * row itself tell (the cursor, where the style sheet draws it): a row with another mark keeps what is in it.
 */
export interface LongRow {
  key: string;
  mark?: string;
  make(): HTMLElement;
}

interface Kept {
  rows: readonly LongRow[];
  nodes: HTMLElement[];
}
const lists = new WeakMap<HTMLElement, Kept>();

/** Makes `list` a long list of `rows`, which are its only children but for its cursor's drawing (cursor-layer.ts). A screen has one at most. */
export function longList<T extends HTMLElement>(list: T, rows: readonly LongRow[]): T {
  list.dataset.longList = '';
  lists.set(list, { rows, nodes: [] });
  return list;
}

const listOf = (root: HTMLElement): HTMLElement | null => root.querySelector<HTMLElement>('[data-long-list]');

/** What a part beside a long list shows, by element: one that looks the same as the new one stays too. */
const looks = new WeakMap<Element, string>();
/** Makes the elements a `still` stands for. */
const makers = new WeakMap<Element, () => HTMLElement[]>();
/** The elements of one that are made inert (the tabs while an item moves), whatever the screen covers. */
const off = new WeakSet<Element>();

/** A part beside a long list (the bag's pockets) that is drawn only when its `key`, everything it shows, is another. */
export function still(key: string, make: () => HTMLElement[]): HTMLElement {
  const e = document.createElement('i');
  e.dataset.still = '';
  looks.set(e, key);
  makers.set(e, make);
  return e;
}

/** A part beside a long list whose HTML is all it shows (words and icons, no picture). */
export function plain<T extends HTMLElement>(e: T): T {
  looks.set(e, e.outerHTML);
  return e;
}

/** The elements a `still` stands for. */
function made(e: HTMLElement): HTMLElement[] {
  const nodes = makers.get(e)!();
  for (const n of nodes) {
    looks.set(n, looks.get(e)!);
    if (n.inert) off.add(n);
    n.inert ||= e.inert;
  }
  return nodes;
}

/** Brings the list on the page to `rows`; answers with the rows that changed. */
function update(list: HTMLElement, rows: readonly LongRow[]): HTMLElement[] {
  const kept = lists.get(list)!;
  const changed: HTMLElement[] = [];
  const redrawn: [HTMLElement, HTMLElement][] = [];
  rows.forEach((row, i) => {
    const old = kept.nodes[i];
    const same = old && kept.rows[i]!.key === row.key;
    if (same && kept.rows[i]!.mark === row.mark) return;
    const node = row.make();
    if (same) {
      sameAttributes(old, node);
      return;
    }
    if (!old) list.append(node);
    else if (old.dataset.tap === node.dataset.tap) {
      // The same stop, drawn otherwise: it stays, since a row taken out has the browser style all rows after it again.
      redrawn.push([old, node]);
      changed.push(old);
      return;
    } else old.replaceWith(node);
    kept.nodes[i] = node;
    changed.push(node);
  });
  // The attributes first: the focused row's have the browser lay out what has changed by then.
  for (const [row, node] of redrawn) sameAttributes(row, node);
  for (const [row, node] of redrawn) row.replaceChildren(...node.childNodes);
  for (const gone of kept.nodes.splice(rows.length)) gone.remove();
  kept.rows = rows;
  return changed;
}

/** The cursor has gone from one row to another in place (steps.ts), and with it its mark. */
export function moveMark(list: HTMLElement, from: number, to: number): void {
  const kept = lists.get(list);
  if (!kept) return;
  const rows = [...kept.rows];
  const [a, b] = [rows[from]!, rows[to]!];
  rows[from] = { ...a, mark: b.mark };
  rows[to] = { ...b, mark: a.mark };
  kept.rows = rows;
}

/** Makes all rows and parts of a screen that is drawn anew. */
export function fillLongList(root: HTMLElement): void {
  for (const e of root.querySelectorAll<HTMLElement>('[data-still]')) e.replaceWith(...made(e));
  const list = listOf(root);
  if (list) update(list, lists.get(list)!.rows);
}

/** `to` gets `from`'s attributes. */
function sameAttributes(to: HTMLElement, from: HTMLElement): void {
  for (const name of to.getAttributeNames()) if (!from.hasAttribute(name)) to.removeAttribute(name);
  for (const { name, value } of [...from.attributes]) if (to.getAttribute(name) !== value) to.setAttribute(name, value);
}

/**
 * Turns the screen on the page (`shown`) into `drawn`, the same screen drawn at the same sizes, without taking its long list
 * off the page: what is beside the list, and beside the elements it stands in, is replaced, but for the parts that look the
 * same (`still`, `plain`). Answers with the elements that are new and the rows that changed, or null when a screen has no such list or it stands elsewhere (then nothing has).
 * The list is at its top, as a new one is.
 */
export function keepLongList(shown: HTMLElement, drawn: HTMLElement): HTMLElement[] | null {
  const list = listOf(shown);
  const next = listOf(drawn);
  if (!list || !next) return null;
  const path = (root: HTMLElement, e: HTMLElement): HTMLElement[] => (e === root ? [] : [e, ...path(root, e.parentElement!)]);
  const from = path(drawn, next);
  const to = path(shown, list);
  if (from.length !== to.length || from.some((e, i) => i > 0 && e.tagName !== to[i]!.tagName)) return null;
  const parts = update(list, lists.get(next)!.rows);
  to.forEach((keep, i) => {
    const parent = keep.parentElement!;
    const old = [...parent.children] as HTMLElement[];
    const now = ([...from[i]!.parentElement!.children] as HTMLElement[]).flatMap((e) => {
      if (e === from[i]) return [keep];
      const look = looks.get(e);
      const same = look === undefined ? [] : old.filter((o) => looks.get(o) === look);
      if (same.length) {
        for (const o of same) o.inert = e.inert || off.has(o);
        return same;
      }
      const fresh = makers.has(e) ? made(e) : [e];
      parts.push(...fresh);
      return fresh;
    });
    for (const e of old) if (!now.includes(e)) e.remove();
    let next = parent.firstElementChild;
    for (const e of now) {
      if (e === next) next = next.nextElementSibling;
      else parent.insertBefore(e, next);
    }
    if (i > 0) sameAttributes(keep, from[i]!);
  });
  sameAttributes(shown, drawn);
  // A screen can turn its list off (the bag's while an item is asked about); its other attributes are the same each time.
  list.inert = next.inert;
  list.scrollTop = 0;
  return parts;
}

/** What the new `parts` of a kept screen, and the elements around its list, have of `selector`: a row that stays is not looked at. */
export function inParts(root: HTMLElement, parts: readonly HTMLElement[], selector: string): HTMLElement[] {
  if (!parts.length) return [];
  const around: HTMLElement[] = [];
  for (let e = listOf(root)!; e !== root; e = e.parentElement!) around.unshift(e);
  return [...[root, ...around].filter((e) => e.matches(selector)), ...parts.flatMap((e) => [...(e.matches(selector) ? [e] : []), ...e.querySelectorAll<HTMLElement>(selector)])];
}

/** The list has its rows and stands where it should: what follows its scrolling (`scrolls`: its faded edges) looks again. */
export function longListPlaced(root: HTMLElement): void {
  listOf(root)?.dispatchEvent(new Event('scroll'));
}
