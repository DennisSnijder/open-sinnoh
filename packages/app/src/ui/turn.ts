/**
 * An app's two DS screens shown one at a time, where a phone held sideways has no room for both at a legible size
 * (board.ts `pairTooSmall`): the trainer card and its badge case, the PC's boxes and its compare page, the Pokédex's cry
 * page and its machine. An arrow on the screen's edge turns to the other, and the pad does; each view is drawn anew
 * then (ui/index.ts).
 */
import type { AppView, InputFrame } from '@opensinnoh/contracts';
import type { Button } from '@opensinnoh/core';
import type { DrawContext } from './apps.ts';
import { at, pairTooSmall } from './board.ts';
import { el } from './core.ts';
import { S } from '../strings/index.ts';
import './turn.css';

type Pair = 'card' | 'compare' | 'cry';
type Side = 'first' | 'second';

const turn = { pair: null as Pair | null, alone: false, side: 'first' as Side };

/** The pair `v` is; the Modern menus have their own drawing of all but the card. */
function pairOf(v: AppView | null, modern: boolean): Pair | null {
  if (v?.app === 'trainer-card') return v.signing ? null : 'card';
  if (modern) return null;
  if (v?.app === 'storage') return v.compare ? 'compare' : null;
  return v?.app === 'pokedex' && v.screen === 'entry' && v.cry ? 'cry' : null;
}

/** For a drawing of a pair: the screen to show, or null where both have room. */
export function turnedTo(d: DrawContext): Side | null {
  turn.alone = pairTooSmall(d);
  return turn.alone ? turn.side : null;
}

/** What the drawing adds to the view (ui/index.ts redraws when it changes). */
export const turned = () => (turn.alone ? turn.side : '');

/**
 * One tick while a pair may be open. The card: right goes to the case and left back (an expansion's page of the case
 * comes after it, the model's own turn), and A on the case goes back. Elsewhere the d-pad moves a cursor: X turns to the
 * other screen, X or B back; on the compare page, which has no cursor, A shows its next page and left goes back too.
 */
export function turnInput(frame: InputFrame, v: AppView | null, modern: boolean, tap: (id: string) => void): InputFrame {
  const pair = pairOf(v, modern);
  if (pair !== turn.pair) {
    turn.pair = pair;
    turn.side = 'first';
  }
  if (!pair || !turn.alone) return frame;
  const has = (...b: Button[]) => b.some((x) => frame.pressed.includes(x));
  const without = (...taken: Button[]) => ({ ...frame, pressed: frame.pressed.filter((b) => !taken.includes(b)) });
  if (pair === 'card') {
    if (turn.side === 'first') {
      if (has('right')) turn.side = 'second';
      return without('left', 'right');
    }
    if (!has('a') && (!has('left') || (v as { extra?: { open: boolean } }).extra?.open)) return frame;
    turn.side = 'first';
    return without('a', 'left');
  }
  if (turn.side === 'first') {
    if (has('x')) turn.side = 'second';
    return without('x');
  }
  if (has('x', 'b') || (pair === 'compare' && has('left'))) turn.side = 'first';
  else if (pair === 'compare' && has('a')) tap('compare:page');
  return pair === 'compare' ? { ...frame, pressed: [], held: [] } : without('x', 'b');
}

/** The arrow to the other screen, at a DS rect of the board. */
export function turnButton(to: Side, rect: readonly [number, number, number, number]): HTMLElement {
  const b = el('button', `screen-turn ${to === 'second' ? 'next' : 'prev'}`);
  b.type = 'button';
  b.dataset.focus = 'screen-turn';
  b.setAttribute('aria-label', to === 'second' ? S.aria.next : S.aria.previous);
  b.addEventListener('click', () => { turn.side = to; });
  return at(b, ...rect);
}
