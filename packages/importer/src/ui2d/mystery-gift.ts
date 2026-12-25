/**
 * Mystery Gift's pictures (decomp main_menu/mystery_gift_app.c and wonder_cards_app.c, /graphic/mystery.narc).
 * - `mystery_gift/background`: the two-colour checks behind its menu and the cards (BG3), one repeat of them.
 * - `mystery_gift/card`: the Wonder Card, clear around its rounded edge: `front` and `back`.
 * The rest of the archive is for the wireless and Wi-Fi reception, which a gift code stands in for.
 */
import { readNarc } from '@opensinnoh/nds';
import { crop, type CellImage } from './compose.ts';
import { screenImage } from './menus.ts';
import type { Sheets } from './sheets.ts';

export const MYSTERY_GIFT_PATH = '/graphic/mystery.narc';
const MEMBERS = 46;
const BACKGROUND = { nscr: 2, ncgr: 1, nclr: 0 };
const REPEAT = 16;
const CARD = { nclr: 3, ncgr: 6, faces: { front: 4, back: 5 } };
const [WIDTH, CARD_HEIGHT] = [256, 162];

export function importMysteryGiftArt(file: Uint8Array, sheets: Sheets): void {
  const narc = readNarc(file);
  if (narc.length !== MEMBERS) throw new Error(`${MYSTERY_GIFT_PATH}: ${narc.length} members, expected ${MEMBERS}`);
  sheets.image('mystery_gift/background', crop(screenImage(narc, BACKGROUND.nscr, BACKGROUND.ncgr, BACKGROUND.nclr, true), 0, 0, REPEAT, REPEAT));
  const faces = Object.values(CARD.faces).map((nscr): CellImage => ({ ...crop(screenImage(narc, nscr, CARD.ncgr, CARD.nclr, false), 0, 0, WIDTH, CARD_HEIGHT), originX: 0, originY: 0 }));
  sheets.add('mystery_gift/card', faces, { names: Object.keys(CARD.faces) });
}
