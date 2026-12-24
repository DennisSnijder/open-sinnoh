/**
 * The Easy Chat word picker (`EasyChatView`; decomp applications/easy_chat) on the ROM's own screen: the panel with the
 * blanks (or the line of Mail around them), CONFIRM and CANCEL with the groups waiting in the dark under them, the open
 * groups or letters, and their words. The DS's touch screen, GROUP MODE's and ABC MODE's buttons, is on the same board:
 * beside the page, under it on an upright phone. Packs without the art get plain panels at the same places. The slides
 * and fades between them are the DS's (`playMove`).
 */
import type { EasyChatView } from '@opensinnoh/contracts';
import { S } from '../strings/index.ts';
import { framed, messageBox, stop, type DrawContext } from './apps.ts';
import { at, atTiles, board, boardContext, DS_HEIGHT, DS_WIDTH } from './board.ts';
import { el } from './core.ts';
import type { Palette } from './pixel-font.ts';
import { animCell, bgPicture, sprite, tapButton } from './sprites.ts';
import { appear, flash, ghost, type Move, Moves, play, VBLANK } from './transition.ts';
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
/** The lists: where they are open and as they wait, and their end as they are open (the message's top, WND0: easy-chat.css). */
const LISTS = { open: 38, waiting: 62, end: 160 };
/** A group's middle, a letter's and CANCEL's, from the lists' top. */
const GROUP = { x: 48, y: 16, dx: 80, dy: 24, columns: 3, height: 24 };
const LETTER = { x: 54, y: 36, step: 16, columns: 10, last: [9, 2] };
const LIST_CANCEL = { x: 132, y: 112, width: 232, height: 20 };
/** The words: the first one's text, the way to the next, and the arrows. */
const WORDS = { top: 46, x: 32, y: 48, dx: 112, dy: 24, pad: 8, width: [104, 88] };
const SCROLL = { x: 240, up: 64, down: 144 };
/** The touch screen's part: beside or under the page, with its two buttons. */
const TOUCH = { side: 112, under: 72, button: { width: 88, height: 56 }, beside: [[12, 28], [12, 108]], below: [[28, 8], [140, 8]] } as const;
/** A mode button's pictures (up, going in twice, in): its label's first line in each, and how long the middle two show, in vertical blanks. */
const PRESS = { label: [14, 13, 12, 13], up: 0, going: [[1, 2], [2, 4]], in: 3 } as const;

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
  for (const next of [false, true]) out.push(at(tapButton(d, next ? 'sentence:next' : 'sentence:prev', `ec-arrow ec-sentence-arrow ${next ? 'right' : 'left'}`, mark(d, next ? ANIM.right : ANIM.left, next ? 14 : 6, 16, ''), S.aria.sentence(next)), next ? DS_WIDTH - 20 : 0, 8, 20, 32));
  return out;
}

/** The groups or the letters, in the window they are seen through; while the cursor is on the blanks they wait in the dark. */
function lists(d: DrawContext, v: EasyChatView): HTMLElement {
  const open = v.mode === 'groups';
  const top = open ? LISTS.open : LISTS.waiting;
  const cancel = v.groups.length - 1;
  const box = at(el('div', `ec-lists ${v.by}${open ? '' : ' waiting'}`), 0, top, DS_WIDTH, LISTS.end - LISTS.open);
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
  return at(el('div', 'ec-window', box), 0, 0, DS_WIDTH, DS_HEIGHT);
}

/** The words, in the window they scroll through (WND1), with the cursor and the arrows. */
function words(d: DrawContext, v: EasyChatView): HTMLElement {
  const rows = el('div', 'ec-rows');
  const out: HTMLElement[] = [];
  v.words.slice(v.top * 2, (v.top + v.rows) * 2).forEach((w, n) => {
    const i = v.top * 2 + n;
    const column = n % 2;
    const [x, y] = [WORDS.x + column * WORDS.dx, WORDS.y + Math.floor(n / 2) * WORDS.dy];
    rows.append(at(stop(d, `word:${i}`, [d.text(w, ink(d, 'text'))], 'ec-word', v.cursor === i), x - WORDS.pad, y - 4 - WORDS.top, WORDS.width[column]!, WORDS.dy));
    if (v.cursor === i) out.push(...mark(d, ANIM.word, x + 40, y + 8));
  });
  const arrow = (up: boolean) => {
    const y = up ? SCROLL.up : SCROLL.down;
    out.push(at(tapButton(d, up ? 'up' : 'down', `ec-arrow ${up ? 'up' : 'down'}`, mark(d, up ? ANIM.up : ANIM.down, 12, 20, ''), S.aria.scroll(up)), SCROLL.x - 12, y - 20, 28, 40));
  };
  if (v.top > 0) arrow(true);
  if ((v.top + v.rows) * 2 < v.words.length) arrow(false);
  return el('div', 'ec-words', at(el('div', 'ec-window', rows), 0, WORDS.top, DS_WIDTH, DS_HEIGHT - WORDS.top), ...out);
}

/** The page under the lists with CONFIRM and CANCEL, or without them while the lists are open. */
function ground(d: DrawContext, v: EasyChatView): HTMLElement[] {
  const slots = v.mode === 'slots';
  const page = bgPicture(d, slots ? 'easy_chat/page' : 'easy_chat/page_open', 0, 0) ?? at(el('span', 'ec-plain-page'), 0, 0, DS_WIDTH, DS_HEIGHT);
  if (!slots) return [page];
  return [
    page,
    ...BUTTONS.flatMap((rect, i) => {
      const on = v.buttons.cursor === i;
      const b = at(stop(d, i ? 'cancel' : 'confirm', [d.text(v.buttons.labels[i]!, ink(d, 'text'))], 'ec-button', on), ...rect);
      return on ? [b, ...mark(d, ANIM.button, rect[0] + 48, rect[1] + 8)] : [b];
    }),
  ];
}

/** GROUP MODE and ABC MODE on the DS's touch screen; the one pressed in `move` goes in, the other is up at once. */
function modes(d: DrawContext, v: EasyChatView, side: boolean, move: Move<EasyChatView, Kind> | null): HTMLElement[] {
  const [x0, y0] = side ? [DS_WIDTH, 0] : [0, DS_HEIGHT];
  const ground = bgPicture(d, 'easy_chat/touch', x0, y0) ?? at(el('span', 'ec-plain-touch'), x0, y0, DS_WIDTH, DS_HEIGHT);
  if (!side) ground.dataset.backdropSplit = '';
  const { width, height } = TOUCH.button;
  return [
    ground,
    ...(['group', 'letter'] as const).map((by, i) => {
      const on = v.by === by;
      const lines = v.modes[i]!.trim().split('\n');
      const face = (picture: 0 | 1 | 2 | 3) => {
        const art = sprite(d, 'easy_chat/mode_button', picture, 0, 0);
        return el('span', 'ec-mode-face', ...(art ? [art] : []), at(el('span', 'ec-mode-label', ...lines.map((l) => d.text(l.trim(), ink(d, 'button')))), 0, PRESS.label[picture] + (2 - lines.length) * 8, width, lines.length * 16));
      };
      const b = tapButton(d, `by:${by}`, `ec-mode${d.art.sheet('easy_chat/mode_button') ? '' : ' plain'}`, [face(on ? PRESS.in : PRESS.up)]);
      if (on && move && move.from.by !== by) {
        let start = 0;
        for (const [picture, length] of PRESS.going) b.append(flash(move, face(picture), start * VBLANK, (start += length) * VBLANK));
      }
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
  if (d.art.sheet('easy_chat/page')) {
    root.dataset.backdrop = `easy_chat/page easy_chat/top_${v.sentence ? 1 + v.sentence.kind : 0}@0`;
    if (!side) root.dataset.backdropBottom = 'easy_chat/touch';
  } else root.classList.add('plain');
  const content = v.mode === 'words' ? words(d, v) : lists(d, v);
  root.append(...ground(d, v), content);
  const move = moves.next(root, v);
  root.append(...topPanel(d, v), ...modes(d, v, side, move));
  const said = v.message ?? { text: v.prompt, waiting: false };
  root.append(atTiles(messageBox(d, said.text, said.waiting), ...MESSAGE));
  if (v.yesNo) root.append(atTiles(framed(d, 'yes-no', stop(d, 'yes', [d.text(v.yesNo.yes)], 'choice', v.yesNo.cursor === 0), stop(d, 'no', [d.text(v.yesNo.no)], 'choice', v.yesNo.cursor === 1)), ...YES_NO));
  root.setAttribute('aria-label', said.text);
  if (move) playMove(d, root, content, move, v);
  return root;
}

/** The lists' way up and their brightness, a list's fade, the lists' way sideways and a row of words, in vertical blanks. */
const SLIDE = 6;
const SHADE = 16;
const FADE = 12;
const SIDEWAYS = 16;
const ROW = 4;
type Kind = 'open' | 'close' | 'fade' | 'picked' | 'sideways' | 'scroll';

/** The DS's tasks between two views (ov20_021D2098.c), and their length. */
const moves = new Moves<EasyChatView, Kind>((from, to) => {
  const kind = ((): [Kind, number] | null => {
    if (from.mode !== to.mode) {
      if (to.mode === 'slots') return from.mode === 'words' ? ['picked', 2 * FADE + SHADE] : ['close', SLIDE + SHADE];
      // From the blanks straight to the words: two steps within one drawn frame.
      return from.mode === 'slots' && to.mode === 'groups' ? ['open', SHADE + SLIDE] : ['fade', 2 * FADE];
    }
    if (to.mode !== 'words') return from.by !== to.by ? ['sideways', SIDEWAYS] : null;
    // Another list (more steps within a frame) does not scroll.
    return from.top !== to.top && from.words.join() === to.words.join() ? ['scroll', Math.abs(to.top - from.top) * ROW] : null;
  })();
  return kind && [kind[0], kind[1] * VBLANK];
});

/** Plays `move` on the new screen, whose lists or words are `content`; the cursor and the arrows come back at its end. */
function playMove(d: DrawContext, root: HTMLElement, content: HTMLElement, move: Move<EasyChatView, Kind>, v: EasyChatView): void {
  const { from, kind } = move;
  const px = (n: number) => `${n * d.unit}px`;
  const run = (node: HTMLElement, frames: Keyframe[], start: number, length: number) => play(move, node, frames, start * VBLANK, length * VBLANK);
  const box = content.querySelector<HTMLElement>('.ec-lists');
  const [dark, light] = [{ filter: 'brightness(0.375)' }, { filter: 'brightness(1)' }];
  const down = LISTS.waiting - LISTS.open;
  const past = <E extends HTMLElement>(old: E, length: number): E => {
    for (const e of old.querySelectorAll('.ec-cursor, .ec-arrow')) e.remove();
    return ghost(move, old, length * VBLANK);
  };
  const fadeOut = (old: HTMLElement) => {
    content.before(past(old, FADE));
    run(old, [{ opacity: 1 }, { opacity: 0 }], 0, FADE);
  };
  const fadeIn = () => run(content, [{ opacity: 0 }, { opacity: 1 }], FADE, FADE);

  if (kind === 'open') {
    // The page keeps CONFIRM and CANCEL until the lists are up.
    content.before(...ground(d, from).map((e) => ghost(move, e, move.end - move.start)));
    run(box!, [dark, light], 0, SHADE);
    run(box!, [{ transform: `translateY(${px(down)})` }, { transform: 'none' }], SHADE, SLIDE);
  } else if (kind === 'close') {
    run(box!, [{ transform: `translateY(${px(-down)})` }, { transform: 'none' }], 0, SLIDE);
    run(box!, [light, dark], SLIDE, SHADE);
  } else if (kind === 'fade') {
    fadeOut(from.mode === 'words' ? words(d, from) : lists(d, from));
    fadeIn();
  } else if (kind === 'picked') {
    fadeOut(words(d, from));
    fadeIn();
    run(box!, [light, dark], 2 * FADE, SHADE);
  } else if (kind === 'sideways') {
    // The letters come from the right, the groups from the left.
    const side = v.by === 'letter' ? DS_WIDTH : -DS_WIDTH;
    const old = past(lists(d, from).firstElementChild as HTMLElement, SIDEWAYS);
    content.append(old);
    run(old, [{ transform: 'none' }, { transform: `translateX(${px(-side)})` }], 0, SIDEWAYS);
    run(box!, [{ transform: `translateX(${px(side)})` }, { transform: 'none' }], 0, SIDEWAYS);
  } else {
    const rows = content.querySelector<HTMLElement>('.ec-rows')!;
    const by = (v.top - from.top) * WORDS.dy;
    for (const e of [...words(d, from).querySelectorAll<HTMLElement>('.ec-word')]) {
      e.style.setProperty('--at-y', String(Number(e.style.getPropertyValue('--at-y')) - by));
      rows.append(ghost(move, e, move.end - move.start));
    }
    run(rows, [{ transform: `translateY(${px(by)})` }, { transform: 'none' }], 0, Math.abs(v.top - from.top) * ROW);
  }
  const marks = kind === 'scroll' ? '.ec-words > .ec-arrow' : kind === 'sideways' && v.mode === 'slots' ? null : '.ec-cursor, .ec-words > .ec-arrow, .ec-sentence-arrow';
  if (marks) for (const e of root.querySelectorAll<HTMLElement>(marks)) if (!e.closest('[inert]')) appear(move, e, move.end - move.start);
}
