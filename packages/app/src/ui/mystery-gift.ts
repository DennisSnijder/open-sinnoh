/**
 * Mystery Gift (`MysteryGiftView`; decomp mystery_gift_app.c), a game-drawn screen: one 256×192 board on the DS blue, with
 * the ROM font, the ROM's standard window frame and the message box frame: the list window, the message box with YES/NO,
 * and the Wonder Card (its title, the gift's Pokémon icon and text; turned over, the date received and the gift's state)
 * with arrows between cards. The Wonder Card's own art is not imported: framed windows stand in for it.
 */
import type { MysteryGiftView } from '@opensinnoh/contracts';
import { framed, messageBox, stop, type DrawContext } from './apps.ts';
import { ICON_ANIM } from './art.ts';
import { at, atTiles, board, boardContext } from './board.ts';
import { el } from './core.ts';
import './mystery-gift.css';
import { S } from '../strings/index.ts';

const MESSAGE = [0, 18, 32, 6] as const;
/** Two 16-px rows inside the ROM frame. */
const YES_NO = [24, 12, 7, 6] as const;

function yesNo(d: DrawContext, v: { yes: string; no: string; cursor: 0 | 1 }): HTMLElement {
  return atTiles(framed(d, 'yes-no', stop(d, 'yes', [d.text(v.yes)], 'choice', v.cursor === 0), stop(d, 'no', [d.text(v.no)], 'choice', v.cursor === 1)), ...YES_NO);
}

function arrow(d: DrawContext, id: string, dir: 'left' | 'right', label: string): HTMLButtonElement {
  const b = el('button', `mg-arrow ${dir}`);
  b.type = 'button';
  b.dataset.tap = id;
  b.setAttribute('aria-label', label);
  b.addEventListener('click', () => d.tap(id));
  return b;
}

export function mysteryGift(wide: DrawContext, v: MysteryGiftView): HTMLElement {
  const d = boardContext(wide);
  const root = board('mystery-gift-screen');
  root.append(at(el('span', 'mg-bg'), 0, 0, 256, 192));
  if (v.card) {
    const c = v.card;
    const body = c.back
      ? [el('div', 'mg-card-date', d.text(c.back.date)), el('div', 'mg-card-status', d.flow(c.back.status, true))]
      : [el('div', 'mg-card-text', d.flow(c.description, false))];
    // The title in the label's blue beside the gift's icon, then three lines of text (or the back's date and state).
    const card = framed(d, 'mg-card', el('div', 'mg-card-head', el('span', 'mg-card-title', d.text(c.title, 'male')), el('span', 'mg-card-icon', d.art.pokemonIcon(c.species, 0, ICON_ANIM.hpMax, false))), ...body);
    card.setAttribute('aria-label', `${c.label}: ${c.title}`);
    card.dataset.card = c.title;
    root.append(atTiles(card, 1, 1, 30, 11));
    if (c.count > 1 && v.menu) {
      root.append(at(arrow(d, 'card:prev', 'left', S.aria.previousCard), 0, 40, 8, 16), at(arrow(d, 'card:next', 'right', S.aria.nextCard), 248, 40, 8, 16));
    }
  }
  if (v.menu) {
    const list = el('div', 'mg-list', ...v.menu.entries.map((e, i) => stop(d, `menu:${i}`, [d.text(e.label)], 'mg-entry', i === v.menu!.cursor)));
    // With a card (CHECK CARD) the list sits where the message box goes; no message shows with it.
    const rect: [number, number, number, number] = v.card ? [20, 15, 11, 2 * v.menu.entries.length + 2] : [1, 1, 18, 2 * v.menu.entries.length + 2];
    root.append(atTiles(framed(d, 'mg-menu', list), ...rect));
  }
  if (v.message) root.append(atTiles(messageBox(d, v.message.text, v.message.waiting), ...MESSAGE));
  if (v.yesNo) root.append(yesNo(d, v.yesNo));
  root.toggleAttribute('data-busy', v.busy);
  root.setAttribute('aria-label', v.message?.text ?? S.aria.mysteryGift);
  return root;
}
