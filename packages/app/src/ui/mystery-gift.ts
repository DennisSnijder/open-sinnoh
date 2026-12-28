/**
 * Mystery Gift (`MysteryGiftView`; decomp mystery_gift_app.c, wonder_cards_app.c), a game-drawn screen: one 256×192 board
 * with the ROM font and window frames at their DS rects, on the ROM's checks, which run on past the board to the edges
 * of the view: the list window, the message box with YES/NO, the offered gift's title, and the Wonder Card's front or
 * back. Ours: the arrows and the count under a card when there are more (the DS has the +Control Pad's up and down only).
 * Packs without the art (the fixture, HeartGold) get plain colours.
 */
import type { MysteryGiftView, WonderCardView } from '@opensinnoh/contracts';
import { spokenText } from '@opensinnoh/text';
import { framed, messageBox, stop, type DrawContext } from './apps.ts';
import { ICON_ANIM } from './art.ts';
import { at, atTiles, board, boardContext } from './board.ts';
import { el } from './core.ts';
import './mystery-gift.css';
import { S } from '../strings/index.ts';

const MESSAGE = [0, 18, 32, 6] as const;
/** Two 16-px rows inside the ROM frame. */
const YES_NO = [23, 12, 8, 6] as const;
/** The card's white text on its violet bands (TEXT_COLOR(15, 2)). */
const LIGHT = ['#f8f8f8', '#a8a8b0'] as const;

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

/** A Wonder Card at the DS's text rects (sWonderCardsAppWindows), turning over about its middle. */
function wonderCard(d: DrawContext, c: WonderCardView): HTMLElement {
  const card = at(el('div', 'mg-card'), 0, 0, 256, 162);
  const art = d.art.cells('mystery_gift/card', [c.face], d.unit);
  if (art) card.append(at(art, 0, 0, 256, 162));
  else card.classList.add('plain');
  if (c.face === 'front')
    card.append(
      atTiles(el('span', 'mg-text', d.text(c.label)), 2, 2, 12, 2),
      at(d.art.pokemonIcon(c.species, 0, ICON_ANIM.hpMax, false), 162, 0, 32, 32),
      atTiles(el('span', 'mg-text', d.text(c.title, LIGHT)), 2, 6, 28, 2),
      atTiles(el('div', 'mg-text', d.flow(c.status, true)), 2, 9, 28, 4),
      atTiles(el('span', 'mg-text', d.text(c.date[0], LIGHT)), 6, 17, 11, 2),
      atTiles(el('span', 'mg-text', d.text(c.date[1])), 18, 17, 11, 2),
    );
  else card.append(atTiles(el('div', 'mg-text', d.flow(c.description, false)), 2, 3, 28, 10));
  if (c.height < 1) card.style.transform = `scaleY(${c.height})`;
  card.dataset.card = c.title;
  card.dataset.face = c.face;
  card.setAttribute('aria-label', `${c.label}: ${c.title}`);
  // A tap is A: it opens the card's list, turns the back over, or leaves the card just received.
  card.dataset.tap = 'card';
  card.addEventListener('click', () => d.tap('card'));
  return card;
}

export function mysteryGift(wide: DrawContext, v: MysteryGiftView): HTMLElement {
  const d = boardContext(wide);
  const root = board('mystery-gift-screen');
  // Whole repeats past every edge, so the checks go on over the view.
  const ground = at(el('span', 'mg-bg'), -2048, -2048, 4352, 4288);
  d.art.picture(ground, 'mystery_gift/background');
  root.append(ground);
  if (v.offer !== null) {
    const title = framed(d, 'mg-offer', d.text(v.offer));
    title.dataset.card = v.offer;
    root.append(atTiles(title, 2, 1, 28, 6));
  }
  if (v.card) {
    root.append(wonderCard(d, v.card));
    if (v.card.alone && v.card.count > 1)
      root.append(
        at(arrow(d, 'card:prev', 'left', S.aria.previousCard), 88, 166, 24, 24),
        at(el('span', 'mg-count', d.text(`${v.card.index + 1}/${v.card.count}`)), 112, 170, 32, 16),
        at(arrow(d, 'card:next', 'right', S.aria.nextCard), 144, 166, 24, 24),
      );
  }
  if (v.menu) {
    const list = el('div', 'mg-list', ...v.menu.entries.map((e, i) => stop(d, `menu:${i}`, [d.text(e.label)], 'mg-entry', i === v.menu!.cursor)));
    const rows = 2 * v.menu.entries.length + 2;
    const rect: [number, number, number, number] = v.card ? [17, 10, 14, rows] : [7, 6, 18, rows];
    root.append(atTiles(framed(d, 'mg-menu', list), ...rect));
  }
  if (v.message) root.append(atTiles(messageBox(d, v.message), ...MESSAGE));
  if (v.yesNo) root.append(yesNo(d, v.yesNo));
  root.setAttribute('aria-label', v.message ? spokenText(v.message.text) : S.aria.mysteryGift);
  return root;
}
