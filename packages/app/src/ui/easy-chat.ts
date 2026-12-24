/**
 * The Easy Chat word picker (`EasyChatView`; decomp applications/easy_chat) on the ROM's own screen: the panel with the
 * blanks (or the line of Mail around them), CONFIRM and CANCEL with the groups waiting in the dark under them, the open
 * groups or letters, and their words. The DS's touch screen, GROUP MODE's and ABC MODE's buttons, is on the same board:
 * beside the page, under it on an upright phone. Packs without the art get plain panels at the same places.
 */
import type { EasyChatView } from '@opensinnoh/contracts';
import { S } from '../strings/index.ts';
import { framed, messageBox, stop, type DrawContext } from './apps.ts';
import { at, atTiles, board, boardContext, DS_HEIGHT, DS_WIDTH } from './board.ts';
import { el } from './core.ts';
import type { Palette } from './pixel-font.ts';
import { animCell, bgPicture, sprite, tapButton } from './sprites.ts';
import './easy-chat.css';

const CURSORS = 'easy_chat/cursors';
/** The cursors' and the arrows' animations. */
const ANIM = { blank: 0, button: 2, group: 4, letter: 6, word: 8, down: 10, up: 11, right: 12, left: 13, sentence: 14, cancel: 16 } as const;
const MESSAGE = [0, 20, 32, 4] as const;
const YES_NO = [22, 14, 10, 6] as const;
/** The panel's text, and a blank on it: its size, and the word pickers' places by how many there are. */
const TOP = { x: 24, y: 8, line: 16, width: 216 };
const BLANK = { width: 96, height: 16, x: { 1: [80], 2: [24, 136] } as Record<number, readonly number[]>, y: 16 };
/** CONFIRM and CANCEL. */
const BUTTONS = [16, 144].map((x) => [x, 48, 96, 16] as const);
/** The lists: where they are open and as they wait, and down to where they are seen (WND0). */
const LISTS = { open: 38, waiting: 62, end: 160 };
/** A group's middle, a letter's and CANCEL's, from the lists' top. */
const GROUP = { x: 48, y: 16, dx: 80, dy: 24, columns: 3, height: 24 };
const LETTER = { x: 54, y: 36, step: 16, columns: 10, last: [9, 2] };
const LIST_CANCEL = { x: 132, y: 112, width: 232, height: 20 };
/** The words: the first one's text, the way to the next, and the arrows. */
const WORDS = { x: 32, y: 48, dx: 112, dy: 24, pad: 8, width: [104, 88] };
const SCROLL = { x: 240, up: 64, down: 144 };
/** The touch screen's part: beside or under the page, with its two buttons. */
const TOUCH = { side: 112, under: 72, button: { width: 88, height: 56 }, beside: [[12, 28], [12, 108]], below: [[28, 8], [140, 8]] } as const;

const ink = (d: DrawContext, name: 'text' | 'word' | 'closed' | 'button'): Palette => {
  const sheet = d.art.sheet('easy_chat/ink');
  const c = sheet?.textColors![sheet.names!.indexOf(name)];
  return c ? [c.fg, c.shadow] : name === 'closed' ? 'muted' : 'ink';
};

/** A cursor (or arrow) with its middle at DS (x, y); without the art the stop shows its own (easy-chat.css). */
function mark(d: DrawContext, anim: number, x: number, y: number, className = 'ec-cursor'): HTMLElement[] {
  const cell = animCell(d, CURSORS, anim);
  return cell === null ? [] : [sprite(d, CURSORS, cell, x, y, className)!];
}

/** The panel: the word pickers' blanks, or the sentence's lines with theirs. */
function topPanel(d: DrawContext, v: EasyChatView): HTMLElement[] {
  const art = `easy_chat/top_${v.sentence ? 1 + v.sentence.kind : 0}`;
  const picking = v.mode === 'slots' && v.buttons.cursor === null;
  const blank = (i: number) => {
    const on = picking && v.cursor === i;
    const word = v.slots[i]!;
    if (v.mode !== 'slots') return el('span', 'ec-blank', d.text(word, ink(d, 'word')));
    const b = stop(d, `slot:${i}`, [d.text(word, ink(d, 'word')), ...(on ? mark(d, ANIM.blank, BLANK.width / 2, BLANK.height / 2) : [])], 'ec-blank', on);
    b.setAttribute('aria-label', word || S.aria.emptyBlank(i + 1));
    return b;
  };
  const out = [bgPicture(d, art, 0, 0) ?? at(el('span', 'ec-plain-top'), 0, 0, DS_WIDTH, 46)];
  if (!v.sentence) return [...out, ...v.slots.map((_, i) => at(blank(i), BLANK.x[v.slots.length]![i]!, BLANK.y, BLANK.width, BLANK.height))];
  const { lines } = v.sentence;
  out.push(at(el('div', 'ec-sentence', ...lines.map((l) => el('div', 'ec-line', ...l.map((p) => (typeof p === 'number' ? blank(p) : d.text(p, ink(d, 'text'))))))), TOP.x, TOP.y, TOP.width, lines.length * TOP.line));
  if (v.mode !== 'slots') return out;
  if (picking && !v.slots.length) out.push(...mark(d, ANIM.sentence, 128, 24));
  for (const next of [false, true]) out.push(at(tapButton(d, next ? 'sentence:next' : 'sentence:prev', `ec-arrow ${next ? 'right' : 'left'}`, mark(d, next ? ANIM.right : ANIM.left, next ? 14 : 6, 16, ''), S.aria.sentence(next)), next ? DS_WIDTH - 20 : 0, 8, 20, 32));
  return out;
}

/** The groups or the letters; while the cursor is on the blanks they wait in the dark. */
function lists(d: DrawContext, v: EasyChatView): HTMLElement {
  const open = v.mode === 'groups';
  const top = open ? LISTS.open : LISTS.waiting;
  const cancel = v.groups.length - 1;
  const box = at(el('div', `ec-lists ${v.by}${open ? '' : ' waiting'}`), 0, top, DS_WIDTH, LISTS.end - top);
  const art = bgPicture(d, v.by === 'group' ? 'easy_chat/groups' : 'easy_chat/letters', 0, 0);
  if (art) box.append(art);
  v.groups.forEach((g, i) => {
    const [anim, x, y, w, h] = (() => {
      if (i === cancel) return [ANIM.cancel, LIST_CANCEL.x, LIST_CANCEL.y, LIST_CANCEL.width, LIST_CANCEL.height];
      if (v.by === 'group') return [ANIM.group, GROUP.x + (i % GROUP.columns) * GROUP.dx, GROUP.y + Math.floor(i / GROUP.columns) * GROUP.dy, GROUP.dx, GROUP.height];
      // "!" ends the last row.
      const [column, row] = i === cancel - 1 ? LETTER.last : [i % LETTER.columns, Math.floor(i / LETTER.columns)];
      return [ANIM.letter, LETTER.x + column! * LETTER.step, LETTER.y + row! * LETTER.step, LETTER.step, LETTER.step];
    })() as [number, number, number, number, number];
    const on = open && v.cursor === i;
    const text = d.text(g.label, ink(d, g.empty ? 'closed' : 'text'));
    if (!open) return box.append(at(el('span', 'ec-entry', text), x - w / 2, y - h / 2, w, h));
    const b = stop(d, `group:${i}`, [text], 'ec-entry', on);
    if (g.empty) b.setAttribute('aria-disabled', 'true');
    box.append(at(b, x - w / 2, y - h / 2, w, h));
    if (on) box.append(...mark(d, anim, x, y));
  });
  if (!open) box.setAttribute('aria-hidden', 'true');
  return box;
}

function words(d: DrawContext, v: EasyChatView): HTMLElement[] {
  const out: HTMLElement[] = [];
  v.words.slice(v.top * 2, (v.top + v.rows) * 2).forEach((w, n) => {
    const i = v.top * 2 + n;
    const column = n % 2;
    const [x, y] = [WORDS.x + column * WORDS.dx, WORDS.y + Math.floor(n / 2) * WORDS.dy];
    out.push(at(stop(d, `word:${i}`, [d.text(w, ink(d, 'text'))], 'ec-word', v.cursor === i), x - WORDS.pad, y - 4, WORDS.width[column]!, WORDS.dy));
    if (v.cursor === i) out.push(...mark(d, ANIM.word, x + 40, y + 8));
  });
  const arrow = (up: boolean) => {
    const y = up ? SCROLL.up : SCROLL.down;
    out.push(at(tapButton(d, up ? 'up' : 'down', `ec-arrow ${up ? 'up' : 'down'}`, mark(d, up ? ANIM.up : ANIM.down, 12, 20, ''), S.aria.scroll(up)), SCROLL.x - 12, y - 20, 28, 40));
  };
  if (v.top > 0) arrow(true);
  if ((v.top + v.rows) * 2 < v.words.length) arrow(false);
  return out;
}

/** GROUP MODE and ABC MODE on the DS's touch screen. */
function modes(d: DrawContext, v: EasyChatView, side: boolean): HTMLElement[] {
  const [x0, y0] = side ? [DS_WIDTH, 0] : [0, DS_HEIGHT];
  const ground = bgPicture(d, 'easy_chat/touch', x0, y0) ?? at(el('span', 'ec-plain-touch'), x0, y0, DS_WIDTH, DS_HEIGHT);
  if (!side) ground.dataset.backdropSplit = '';
  const { width, height } = TOUCH.button;
  return [
    ground,
    ...(['group', 'letter'] as const).map((by, i) => {
      const on = v.by === by;
      const lines = v.modes[i]!.trim().split('\n').map((l) => d.text(l.trim(), ink(d, 'button')));
      const art = sprite(d, 'easy_chat/mode_button', on ? 1 : 0, 0, 0);
      const b = tapButton(d, `by:${by}`, `ec-mode${art ? '' : ' plain'}`, [...(art ? [art] : []), el('span', 'ec-mode-label', ...lines)]);
      b.setAttribute('aria-pressed', String(on));
      const [x, y] = (side ? TOUCH.beside : TOUCH.below)[i]!;
      return at(b, x0 + x, y0 + y, width, height);
    }),
  ];
}

export function easyChat(wide: DrawContext, v: EasyChatView): HTMLElement {
  const d = boardContext(wide);
  const room = wide.size ?? { width: innerWidth, height: innerHeight };
  const scale = (w: number, h: number) => Math.min(room.width / w, room.height / h);
  const side = scale(DS_WIDTH + TOUCH.side, DS_HEIGHT) >= scale(DS_WIDTH, DS_HEIGHT + TOUCH.under);
  const root = side ? board('ds-screen easy-chat-screen', DS_WIDTH + TOUCH.side, DS_HEIGHT) : board('ds-screen easy-chat-screen', DS_WIDTH, DS_HEIGHT + TOUCH.under);
  const slots = v.mode === 'slots';
  const page = bgPicture(d, slots ? 'easy_chat/page' : 'easy_chat/page_open', 0, 0);
  if (page) {
    root.dataset.backdrop = `easy_chat/page easy_chat/top_${v.sentence ? 1 + v.sentence.kind : 0}@0`;
    if (!side) root.dataset.backdropBottom = 'easy_chat/touch';
  } else root.classList.add('plain');
  root.append(page ?? at(el('span', 'ec-plain-page'), 0, 0, DS_WIDTH, DS_HEIGHT));
  if (slots) {
    BUTTONS.forEach((rect, i) => {
      const on = v.buttons.cursor === i;
      root.append(at(stop(d, i ? 'cancel' : 'confirm', [d.text(v.buttons.labels[i]!, ink(d, 'text'))], 'ec-button', on), ...rect));
      if (on) root.append(...mark(d, ANIM.button, rect[0] + 48, rect[1] + 8));
    });
  }
  if (v.mode === 'words') root.append(...words(d, v));
  else root.append(lists(d, v));
  root.append(...topPanel(d, v), ...modes(d, v, side));
  const said = v.message ?? { text: v.prompt, waiting: false };
  root.append(atTiles(messageBox(d, said.text, said.waiting), ...MESSAGE));
  if (v.yesNo) root.append(atTiles(framed(d, 'yes-no', stop(d, 'yes', [d.text(v.yesNo.yes)], 'choice', v.yesNo.cursor === 0), stop(d, 'no', [d.text(v.yesNo.no)], 'choice', v.yesNo.cursor === 1)), ...YES_NO));
  root.setAttribute('aria-label', said.text);
  return root;
}
