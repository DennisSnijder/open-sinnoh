/**
 * Picking up several Pokémon of the PC's box with a finger or a mouse: a drag from a Pokémon's slot stretches the
 * rectangle to the slot under the pointer (contracts `StorageView`: `select:<from>:<to>`, then `select-end`). The
 * listeners are the document's, as the box is drawn anew while the rectangle grows.
 */
import type { StorageView } from '@opensinnoh/contracts';

let drag: { pointer: number; from: number; to: number; moved: boolean; tap(id: string): void } | null = null;

const slotAt = (e: PointerEvent): number | null => {
  const id = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-tap^="slot:"]')?.dataset.tap;
  return id === undefined ? null : Number(id.slice(5));
};

function onMove(e: PointerEvent): void {
  if (e.pointerId !== drag?.pointer) return;
  const to = slotAt(e);
  if (to === null || to === drag.to) return;
  drag.to = to;
  drag.moved = true;
  drag.tap(`select:${drag.from}:${to}`);
}

function onUp(e: PointerEvent): void {
  if (e.pointerId !== drag?.pointer) return;
  // Without a move it was a tap: the slot's own click follows.
  if (drag.moved) {
    drag.tap('select-end');
    // The click of a drag that came back over one element is not a tap on it.
    addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', swallow, { capture: true }));
  }
  drag = null;
  document.removeEventListener('pointermove', onMove);
  document.removeEventListener('pointerup', onUp);
  document.removeEventListener('pointercancel', onUp);
}

const swallow = (e: Event) => {
  e.preventDefault();
  e.stopPropagation();
};

/** Lets a drag start on `slot`'s element while MOVE POKéMON has nothing in hand. */
export function dragFrom(slot: HTMLElement, i: number, v: StorageView, tap: (id: string) => void): void {
  if (v.mode !== 'move' || v.held || v.group || !v.slots[i]) return;
  slot.classList.add('can-drag');
  slot.addEventListener('pointerdown', (e) => {
    if (drag || e.button !== 0) return;
    drag = { pointer: e.pointerId, from: i, to: i, moved: false, tap };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
  });
}
