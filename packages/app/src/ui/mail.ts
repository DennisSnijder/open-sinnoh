/**
 * Mail, game-drawn (contracts `MailView`, `MailboxView`): the mail viewer on one 256×192 board (decomp
 * applications/mail_viewer.c): the ROM's stationery, the three sentences in its own ink, and when writing the panels (the
 * selected one glows), when reading the writer's name and Pokémon. The PC's MAILBOX is DS windows over the field at their
 * decomp tiles (unk_020722AC.c). Packs without the art get plain paper and shapes in the same places.
 */
import type { MailboxView, MailView } from '@opensinnoh/contracts';
import { spokenText } from '@opensinnoh/text';
import { framed, messageBox, stop, type DrawContext } from './apps.ts';
import { ICON_ANIM } from './art.ts';
import { at, atTiles, board, boardContext } from './board.ts';
import { el } from './core.ts';
import { bgPicture, sprite, tapButton } from './sprites.ts';
import './mail.css';
import { S } from '../strings/index.ts';

const MESSAGE = [0, 18, 32, 6] as const;
const YES_NO = [24, 12, 8, 6] as const;
/** The panels (DS px): the three lines, CONFIRM, CANCEL. The lines' text starts at the panel's corner, two rows of 16. */
const LINES = [24, 64, 104] as const;
const LINE = { x: 24, width: 208, height: 32 } as const;
const CONFIRM = { x: 168, y: 156, width: 64, height: 24 } as const;
const CANCEL = { x: 24, y: 156, width: 64, height: 24 } as const;
/** Reading: the writer's name; icon i is centred at (128 − 40·i, 160). */
const WRITER = { x: 168, y: 162 } as const;
const ICON = { x: 128, step: 40, y: 160 } as const;
const row = (n: number) => String(n).padStart(2, '0');

function yesNo(d: DrawContext, v: { yes: string; no: string; cursor: 0 | 1 }): HTMLElement {
  return atTiles(framed(d, 'yes-no', stop(d, 'yes', [d.text(v.yes)], 'choice', v.cursor === 0), stop(d, 'no', [d.text(v.no)], 'choice', v.cursor === 1)), ...YES_NO);
}

export function mail(wide: DrawContext, v: MailView): HTMLElement {
  const d = boardContext(wide);
  const root = board('mail-screen');
  root.append(bgPicture(d, `mail/${v.write ? 'write' : 'paper'}_${row(v.paper)}`, 0, 0) ?? at(el('span', 'mail-paper'), 0, 0, 256, 192));
  if (v.write && v.cursor >= 0) {
    const glow = sprite(d, 'mail/fields', v.cursor, 0, 0, 'mail-glow');
    if (glow) root.append(glow);
  }
  v.sentences.forEach((s, i) => {
    const text = el('span', 'mail-text', ...(s ? [d.flow(s, true, v.ink)] : []));
    const line = v.write ? stop(d, `field:${i}`, [text], 'mail-field', v.cursor === i) : el('div', 'mail-line', text);
    if (v.write && !s) line.setAttribute('aria-label', S.aria.mailLine(i + 1));
    root.append(at(line, LINE.x, LINES[i]!, LINE.width, LINE.height));
  });
  if (v.write) {
    const button = (id: 'confirm' | 'cancel', label: string, index: number, r: { x: number; y: number; width: number; height: number }) => at(stop(d, id, [d.text(label, v.ink)], 'mail-button', v.cursor === index), r.x, r.y, r.width, r.height);
    root.append(button('confirm', v.confirm, 3, CONFIRM), button('cancel', v.cancel, 4, CANCEL));
  } else {
    root.append(at(el('div', 'mail-writer', d.text(v.writer, v.ink)), WRITER.x, WRITER.y, 80, 16));
    v.icons.forEach((m, i) => root.append(at(el('span', 'mail-icon', d.art.pokemonIcon(m.species, m.form, ICON_ANIM.hpMax, m.egg ?? false)), ICON.x - ICON.step * i - 16, ICON.y - 16, 32, 32)));
    // The whole letter closes it on a tap.
    root.append(at(tapButton(d, 'back', 'mail-close', [], S.aria.mailClose), 0, 0, 256, 192));
  }
  if (v.message) root.append(atTiles(messageBox(d, v.message), ...MESSAGE));
  if (v.yesNo) root.append(yesNo(d, v.yesNo));
  root.dataset.paper = String(v.paper);
  root.setAttribute('aria-label', v.message ? spokenText(v.message.text) : [...v.sentences, v.writer].filter(Boolean).join(' '));
  return root;
}

/** The list (19, 1, 12 × 16) with its arrows, the title (1, 1, 9 × 2); then the actions (1, 1, 14 × 8) and the message. */
export function mailbox(wide: DrawContext, v: MailboxView): HTMLElement {
  const d = boardContext(wide);
  const root = board('mart mart-board ug-board mailbox-board');
  if (!v.menu && !v.message) {
    root.append(atTiles(framed(d, 'mailbox-title', d.text(v.title)), 0, 0, 11, 4));
    const rows = el('div', 'item-list ug-list');
    const all = [...v.rows.map((m, i) => ({ id: `row:${i}`, text: d.text(m.name, m.gender === 'male' ? 'male' : 'female') })), { id: 'cancel', text: d.text(v.cancel) }];
    all.slice(v.top, v.top + v.visible).forEach((r, i) => rows.append(stop(d, r.id, [el('span', 'item-name', r.text)], 'item-row', v.cursor === v.top + i)));
    root.append(atTiles(framed(d, 'ug-list-window mailbox-list', rows), 18, 0, 14, 18));
    if (v.top > 0) root.append(at(tapButton(d, 'up', 'mailbox-arrow up', [], S.aria.scroll(true)), 184, 0, 32, 16));
    if (v.top + v.visible < all.length) root.append(at(tapButton(d, 'down', 'mailbox-arrow down', [], S.aria.scroll(false)), 184, 130, 32, 16));
  }
  if (v.menu) root.append(atTiles(framed(d, 'mart-menu mailbox-menu', ...v.menu.entries.map((e, i) => stop(d, `menu:${i}`, [d.text(e.label)], 'menu-entry', v.menu!.cursor === i))), 0, 0, 16, 10));
  if (v.message) root.append(atTiles(messageBox(d, v.message), ...MESSAGE));
  if (v.yesNo) root.append(yesNo(d, v.yesNo));
  root.setAttribute('aria-label', v.message ? spokenText(v.message.text) : v.title);
  return root;
}
