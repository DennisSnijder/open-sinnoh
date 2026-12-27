/**
 * The PC boxes on the DS screens (decomp applications/pc_boxes, ov19_*): one 256 × 192 board at the UI unit
 * for the top screen (the preview panel, the box's wallpaper with its name and arrows, the box's Pokémon,
 * the hand cursor, the party tray, the PARTY POKéMON / CLOSE buttons), and in compare mode a second board
 * for the touch screen's compare page, beside or above the whole top screen (whichever is larger in the view). A phone held
 * upright gets one page of the same parts instead (`places`). The menu, markings, YES/NO and message windows sit at their DS windows. Without the sheets (the fixture) our own
 * CSS stands in for the ROM pictures at the same places.
 */
import type { BoxListView, BoxMonView, StorageCompare, StorageView } from '@opensinnoh/contracts';
import type { Palette } from './pixel-font.ts';
import { ICON_ANIM, markCell, marksLabel, type Piece } from './art.ts';
import { framed, messageBox, stop, type DrawContext } from './apps.ts';
import { dragFrom } from './box-drag.ts';
import { at, board, boardContext, DS_HEIGHT, DS_WIDTH, dsPair, smallText } from './board.ts';
import { el } from './core.ts';
import { animCell, bgPicture, sprite, tapButton } from './sprites.ts';
import { endless } from './transition.ts';
import { turnButton, turnedTo } from './turn.ts';
import './storage.css';
import { S } from '../strings/index.ts';

/** Compare mode moves the box 44 px left (ov19_021D7820). */
const COMPARE_SHIFT = -44;
/** The wallpaper's place (ov19_021D8764: tile column 11). */
const WALLPAPER = { x: 88, w: 168, h: 160 };
/** The box's Pokémon: icon centres at (112 + 24 col, 40 + 24 row) (ov19_021D803C); x from the wallpaper's edge. */
const SLOT = { x: 112 - WALLPAPER.x, y: 40, step: 24, columns: 6 };
/**
 * The header: the name centred on the wallpaper's plate, y 13 (ov19_021D7C58); the arrows at 108 and 236, y 20
 * (ov19_021D8C1C; from the wallpaper's edge), tapped over 24 px around them (the plate between).
 */
const HEADER = { nameY: 13, arrows: [108 - WALLPAPER.x, 236 - WALLPAPER.x], arrowY: 20 };
/** The party tray (ov19_021DCD64: tile column 14, 9 in compare mode) and its icon centres (Unk_ov19_021E0234), from its edge. */
const TRAY_X = [112, 72];
/** The tray's EXIT (its art, in tray px). */
const TRAY_EXIT = { x: 56, y: 168, w: 38, h: 20 };
const PARTY = [[32, 28], [80, 36], [32, 68], [80, 76], [32, 108], [80, 116]] as const;
/**
 * The tray's art on a phone's page, in tray px: from column `left` (its edge there is the preview's), stretched at
 * `split` between its slots, its right edge from `edge` to `end`; the rows from `plain` on are only its stripes, `foot` is
 * its last row with the EXIT.
 */
const TRAY = { left: 5, split: 52, edge: 104, end: 112, plain: 144, foot: 190 };
/** The narrowest page: the preview and the tray side by side. */
const PAGE_WIDTH = 88 + TRAY.end - TRAY.left;
/** PARTY POKéMON / CLOSE (ov19_021DA864) at (183, 176). */
const BUTTONS = { x: 183, y: 176 };
/** The preview (ov19_021DA92C): the front sprite's centre, the windows' text, the marks' tile row. */
const PREVIEW = { front: [44, 84], species: [2, 8], number: [40, 24], name: [2, 128], gender: [70, 128], level: [2, 144], info: [8, 168], marks: [32, 152] } as const;
/** box/cursor animations (ov19_021D8C1C): open hand, grabbing hand, shadow, the header arrows (selected: + 2). */
const CURSOR = { open: 0, grab: 2, shadow: 5, arrows: [6, 7], selected: 2 };

/** The box list (ov19_021DBF4C): a band over the board at y 40, the thumbs 32 px apart about the selected box's. */
const POPUP = { y: 40, h: 80, name: [80, 8, 96, 16], thumb: 48, count: 64, step: 32, around: 3 } as const;
/** The counts' colours (FontSpecialChars_Init(2, 13, 4)). */
const COUNT_INK: Palette = ['#ffffff', '#cecece'];
/** A Pokémon in its box's thumb: 2 × 2 px by its body's colour, from the thumb's (10, 11) on. */
const THUMB_DOTS = { x: 10, y: 11, step: 2 };
/** INFO's panel over the board's foot: the icon's centre, the description's window; it slides up in 6 frames (ov19_021DC29C). */
const ITEM_INFO = { h: 56, icon: [18, 32], text: [40, 8, 216, 48], frames: 6 } as const;
/** The markings filter's buttons (the DS's touch screen has them; here the board's foot): 32 px each. */
const FILTER = { h: 32, size: 32 };
/** Our button for it, in the preview's top panel beside the number (the DS's is on the touch screen). */
const FILTER_BUTTON = [1, 23, 38, 16] as const;
/** The preview's panels on `box/screen`: the left 88 columns, and the strip's frame from row 162 on, 112 wide. */
const PANEL = { w: 88, strip: 162, stripW: 112 };
/** Phones: the wallpaper's stripes repeat every 4 rows, the tray's every 2; a menu's rows are a finger's size (CSS px). */
const STRIPES = 4;
const TRAY_STRIPES = 2;
const MENU_ROW = 44;
/** A compare page's strip between the box and the board: a pixel of the side panels' plain colour, and their arrows' heads (`h` rows). */
const COMPARE_STRIP = { h: 34, plain: [16, 60], arrow: [3, 141, 29] } as const;
/** Shown one at a time (turn.ts): the arrow to the compare page, on the side panel, and the one back, beside the page's names. */
const COMPARE_TURN = { box: [236, 60, 20, 48], page: [0, 0, 22, 32] } as const;
/** Phones: how far the pictures run on past the page, under the HUD and to the glass (DS px). */
const BLEED = { x: 2, y: 160 };

/**
 * Where the PC's parts stand. The DS's screen has them at their DS places. A phone held upright gets one page as large
 * as its width allows: the box to the glass, the preview and the party's tray side by side under it (the tray is always
 * out), and the markings filter at the foot. The windows that are a DS screen wide (messages, the box list, INFO, the
 * filter) stay at the DS unit (`base`). Comparing, the page is the box, the live side's arrow with the buttons, and the
 * compare board at the DS unit, to the glass (its `foot`).
 */
interface Places {
  /** At the parts' unit. */
  d: DrawContext;
  base: DrawContext;
  page: boolean;
  width: number;
  height: number;
  wallpaper: number;
  lower: number;
  tray: { x: number; y: number; gap: number };
  /** The foot's height (page). */
  foot: number;
  /** A page of the compare mode. */
  compare: boolean;
}

function places(wide: DrawContext, v: StorageView): Places {
  const base = boardContext(wide);
  if (!wide.compact) return { d: base, base, page: false, width: DS_WIDTH, height: DS_HEIGHT, wallpaper: WALLPAPER.x + (v.compare ? COMPARE_SHIFT : 0), lower: 0, tray: { x: TRAY_X[v.compare ? 1 : 0]!, y: 0, gap: 0 }, foot: 0, compare: false };
  const size = wide.size ?? { width: innerWidth, height: innerHeight };
  const dpr = devicePixelRatio || 1;
  const compare = !!v.compare;
  for (let k = Math.floor((size.width * dpr) / (compare ? WALLPAPER.w : PAGE_WIDTH) + 1e-6); ; k--) {
    const unit = Math.max(1, k) / dpr;
    const width = Math.floor(size.width / unit + 1e-6);
    const height = Math.floor(size.height / unit + 1e-6);
    const foot = Math.ceil(((compare ? DS_HEIGHT : FILTER.h) * base.unit) / unit) + (compare ? 0 : 4);
    const spare = height - WALLPAPER.h - (compare ? COMPARE_STRIP.h : DS_HEIGHT) - foot;
    if (spare < 0 && k > 1) continue;
    const lower = WALLPAPER.h + Math.floor(spare / 2);
    return { d: boardContext({ ...wide, unit }), base, page: true, width, height, wallpaper: Math.floor((width - WALLPAPER.w) / 2), lower, tray: compare ? { x: width - TRAY.end, y: 0, gap: 0 } : { x: PANEL.w - TRAY.left, y: lower, gap: width - PAGE_WIDTH }, foot, compare };
  }
}

function boxMon(d: DrawContext, m: BoxMonView): HTMLElement {
  const icon = d.art.pokemonIcon(m.species, m.form, ICON_ANIM.hpMax, m.egg);
  if (m.heldItem) icon.append(el('span', 'held-item'));
  icon.classList.toggle('faint', !!m.faint);
  return icon;
}

/** A party slot's centre. */
function partyAt(p: Places, i: number): [number, number] {
  const [x, y] = PARTY[i]!;
  return [p.tray.x + x + (i % 2) * p.tray.gap, p.tray.y + y];
}

/** Where the hand points (ov19_021D9D48): over the slot, party slot or header. */
function handAt(p: Places, v: StorageView): [number, number] {
  if (v.area === 'header') return [p.wallpaper + 80, 8];
  if (v.area === 'party') {
    const [x, y] = partyAt(p, v.cursor);
    return [x, y - 16];
  }
  return [p.wallpaper + SLOT.x + (v.cursor % SLOT.columns) * SLOT.step, SLOT.y + Math.floor(v.cursor / SLOT.columns) * SLOT.step - 16];
}

export function storage(wide: DrawContext, v: StorageView): HTMLElement {
  const p = places(wide, v);
  const top = boxBoard(p, v);
  if (!v.compare) {
    top.classList.add('ds-screen');
    if (p.d.art.sheet('box/screen')) top.dataset.backdrop = 'box/screen';
    return top;
  }
  if (p.compare) {
    top.classList.add('ds-screen');
    return top;
  }
  // Compare: the touch screen's page and the whole top screen (never cropped through its art), side by side or
  // stacked, whichever is larger in the view; one at a time where neither is legible.
  const page = `box/compare_${v.compare.page}`;
  const side = turnedTo(p.d);
  if (side) {
    const root = side === 'second' ? compareBoard(p.d, v.compare) : top;
    root.classList.add('ds-screen');
    root.append(turnButton(side === 'second' ? 'first' : 'second', side === 'second' ? COMPARE_TURN.page : COMPARE_TURN.box));
    // Beside the page its stripes run on: the moves' has no button under its edges.
    if (p.d.art.sheet(page)) root.dataset.backdrop = side === 'second' ? 'box/compare_moves' : 'box/compare_sides';
    return root;
  }
  const pair = dsPair(p.d, 'storage-compare', compareBoard(p.d, v.compare), top);
  if (p.d.art.sheet(page) && p.d.art.sheet('box/screen')) Object.assign(pair.dataset, { backdrop: page, backdropBottom: 'box/screen' });
  return pair;
}

function boxBoard(p: Places, v: StorageView): HTMLElement {
  const { d } = p;
  const root = board(`box-board storage-${v.mode}${p.page ? ' page' : ''}`, p.width, p.height);
  if (p.page) {
    root.style.setProperty('--unit', `${d.unit}px`);
    root.style.setProperty('--menu-row', String(Math.ceil(MENU_ROW / d.unit)));
  }
  root.append(...ground(p, v));
  root.classList.toggle('rom', !!d.art.sheet('box/screen'));

  // The wallpaper with the box's name on its plate (the name in the wallpaper's own colours).
  const path = `box/wallpaper_${String(v.box.wallpaper).padStart(2, '0')}`;
  const wx = p.wallpaper;
  root.append(wallpaper(p, path) ?? at(el('span', `box-wallpaper css-wallpaper w${v.box.wallpaper % 4}`), wx, 0, WALLPAPER.w, WALLPAPER.h));
  const colors = d.art.sheet(path)?.textColors?.[0];
  const ink: Palette = colors ? [colors.fg, colors.shadow] : 'ink';
  root.append(at(el('div', 'box-title', d.text(v.box.name, ink)), wx, HEADER.nameY, WALLPAPER.w, 16));
  const header = stop(d, 'header', [el('span', 'sr-only', `${v.box.name} ${v.box.count}`)], 'box-name', v.area === 'header');
  root.append(at(header, wx + 32, 4, 104, 28));
  HEADER.arrows.forEach((x, i) => {
    const cell = animCell(d, 'box/cursor', CURSOR.arrows[i]! + (v.area === 'header' ? CURSOR.selected : 0));
    const art = cell === null ? null : sprite(d, 'box/cursor', cell, wx + x, HEADER.arrowY);
    if (art) root.append(art);
    root.append(at(tapButton(d, i ? 'box:1' : 'box:-1', `box-arrow ${i ? 'next' : 'prev'}${art ? ' rom' : ''}`, [], i ? S.aria.nextBox : S.aria.previousBox), wx + x - 12, HEADER.arrowY - 12, 24, 24));
  });

  // The hand's shadow while it is over the box: drawn behind the box's Pokémon (ov19_021D8B54: sprite priority 42,
  // after the icons' 0–29).
  const [hx, hy] = handAt(p, v);
  const shadowCell = animCell(d, 'box/cursor', CURSOR.shadow);
  if (v.area === 'box' && shadowCell !== null) root.append(sprite(d, 'box/cursor', shadowCell, hx, hy + 24, 'box-shadow')!);

  // The box's Pokémon.
  v.slots.forEach((m, i) => {
    const x = wx + SLOT.x + (i % SLOT.columns) * SLOT.step;
    const y = SLOT.y + Math.floor(i / SLOT.columns) * SLOT.step;
    const s = stop(d, `slot:${i}`, m ? [boxMon(d, m)] : [], `box-slot${m ? ' filled' : ''}${v.selecting?.includes(i) ? ' selecting' : ''}`, v.area === 'box' && v.cursor === i);
    if (m) s.dataset.species = m.species;
    dragFrom(s, i, v, (id) => d.tap(id));
    root.append(at(s, x - 12, y - 12, 24, 24));
  });

  // The party tray, while the cursor is on it (or depositing: only the party is in play); always out on a page. It
  // covers PARTY POKéMON / CLOSE and has its own EXIT, which closes as CLOSE does.
  if ((p.page && !p.compare) || (v.partyOpen && (v.area === 'party' || v.mode === 'deposit'))) root.append(...tray(p, v));
  else {
    // PARTY POKéMON / CLOSE: the ROM buttons, both tap.
    const [x, y] = p.compare ? [Math.floor(p.width / 2), p.lower + COMPARE_STRIP.h / 2] : [wx - WALLPAPER.x + BUTTONS.x, BUTTONS.y];
    const buttons = sprite(d, 'box/buttons', 0, x, y);
    if (buttons) root.append(buttons);
    if (v.partyOpen) root.append(at(tapButton(d, 'party-toggle', 'box-close rom', [el('span', 'sr-only', v.partyButton)], v.partyButton), x - 70, y - 16, 80, 32));
    const close = tapButton(d, 'close', `box-close${buttons ? ' rom' : ' pill'}`, buttons ? [el('span', 'sr-only', v.close)] : [d.text(v.close)], v.close);
    root.append(at(close, x + 13, y - 16, 59, 32));
  }

  if (!v.compare) root.append(...preview(p, v));

  // The hand (and what it holds), or our band on the cursor's slot without the art.
  const hold = (node: HTMLElement, dx = 0, dy = 0) => root.append(at(el('span', 'in-hand', node), hx + dx * SLOT.step - 16, hy + 4 + dy * SLOT.step - 16, 32, 32));
  if (v.group) for (const g of v.group) hold(boxMon(d, g.mon), g.dx, g.dy);
  else if (v.held) hold(boxMon(d, v.held));
  else if (v.heldItem) hold(d.art.itemIcon(v.heldItem, true));
  const hand = v.fast ? 'box/cursor_fast' : 'box/cursor';
  const handCell = animCell(d, hand, v.held || v.heldItem || v.group ? CURSOR.grab : CURSOR.open);
  if (handCell !== null) {
    root.classList.add('rom-cursor');
    root.append(sprite(d, hand, handCell, hx, hy, 'box-hand')!);
  }

  if (v.filter && !v.message && (p.page || v.filter.cursor !== null)) root.append(filterBar(p, v.filter));
  if (p.compare) root.append(compareFoot(p, v.compare!));
  root.append(...overlays(p, v));
  return root;
}

/** The screen's own picture; on a page the preview's panels, moved to their place there. */
function ground(p: Places, v: StorageView): HTMLElement[] {
  const { d } = p;
  if (!p.page) return [(v.compare ? sprite(d, 'box/compare_sides', v.compare.live, 0, 0) : bgPicture(d, 'box/screen', 0, 0)) ?? at(el('span', `box-css-screen${v.compare ? ' compare' : ''}`), 0, 0, DS_WIDTH, DS_HEIGHT)];
  if (v.compare) {
    // The panels' plain colour between the box and the board, with their arrows' heads at the edges.
    const { plain, arrow, h } = COMPARE_STRIP;
    const [y, height] = [WALLPAPER.h, p.height - p.foot - WALLPAPER.h];
    const [aw, ay] = [arrow[2], p.lower - y];
    const parts: Piece[] = [
      { from: [...plain, 1, 1], to: [0, 0, p.width + 2 * BLEED.x, height] },
      { from: [...arrow, h], to: [BLEED.x, ay, aw, h] },
      { from: [DS_WIDTH - arrow[0] - aw, arrow[1], aw, h], to: [BLEED.x + p.width - aw, ay, aw, h] },
    ];
    const canvas = d.art.pieces('box/compare_sides', p.width + 2 * BLEED.x, height, parts, d.unit, v.compare.live);
    return [canvas ? at(el('span', 'ds-picture', canvas), -BLEED.x, y, p.width + 2 * BLEED.x, height) : at(el('span', 'box-css-screen compare'), 0, 0, p.width, p.height)];
  }
  // The strip's frame, as wide as the panels here, closes with its own end.
  const [rows, end] = [DS_HEIGHT - PANEL.strip, 8];
  const parts: Piece[] = [
    { from: [0, 0, PANEL.w, PANEL.strip], to: [0, 0, PANEL.w, PANEL.strip] },
    { from: [0, PANEL.strip, PANEL.w - end, rows], to: [0, PANEL.strip, PANEL.w - end, rows] },
    { from: [PANEL.stripW - end, PANEL.strip, end, rows], to: [PANEL.w - end, PANEL.strip, end, rows] },
  ];
  return [picture(p, 'box/screen', 0, p.lower, PANEL.w, DS_HEIGHT, parts) ?? at(el('span', 'box-css-screen'), 0, 0, p.width, p.height)];
}

/** A picture recomposed from pieces at a DS rect of the board, or null without its sheet. */
function picture(p: Places, path: string, x: number, y: number, w: number, h: number, parts: Piece[]): HTMLElement | null {
  const canvas = p.d.art.pieces(path, w, h, parts, p.d.unit);
  return canvas && at(el('span', 'ds-picture', canvas), x, y, w, h);
}

/** Rows `from` … of a picture's repeating pattern (`period` rows), drawn from `y` on for `h`. */
const repeated = (from: number, period: number, y: number, h: number): [from: number, y: number, h: number][] =>
  Array.from({ length: Math.ceil(h / period) }, (_, i) => [from, y + i * period, Math.min(period, h - i * period)]);

/** The wallpaper; a page's runs on in its margin's stripes to the glass, over the box and at the foot. */
function wallpaper(p: Places, path: string): HTMLElement | null {
  if (!p.page) return bgPicture(p.d, path, p.wallpaper, 0, 'box-wallpaper');
  const width = p.width + 2 * BLEED.x;
  const left = p.wallpaper + BLEED.x;
  const cols: [number, number, number, number][] = [[0, 1, 0, left], [0, WALLPAPER.w, left, WALLPAPER.w], [WALLPAPER.w - 1, 1, left + WALLPAPER.w, width - left - WALLPAPER.w]];
  const foot = BLEED.y + p.height - p.foot;
  const height = foot + p.foot + BLEED.y;
  const parts = [
    ...[[0, BLEED.y, WALLPAPER.h] as const].flatMap(([sy, y, h]) => cols.map(([sx, sw, x, w]): Piece => ({ from: [sx, sy, sw, h], to: [x, y, w, h] }))),
    ...[...repeated(0, STRIPES, 0, BLEED.y), ...repeated(0, STRIPES, foot, p.foot + BLEED.y)].map(([sy, y, h]): Piece => ({ from: [0, sy, 1, h], to: [0, y, width, h] })),
  ];
  const node = picture(p, path, -BLEED.x, -BLEED.y, width, height, parts);
  node?.classList.add('box-wallpaper');
  return node;
}

/** The party's tray and its Pokémon. A page's stands between the box and the foot, its slots as far apart as the width gives. */
function tray(p: Places, v: StorageView): HTMLElement[] {
  const { d } = p;
  const out: HTMLElement[] = [];
  const fallback = () => at(el('span', 'box-tray css'), p.page ? PANEL.w : p.tray.x, p.page ? WALLPAPER.h : 0, p.page ? p.width - PANEL.w : 120, p.page ? p.height - p.foot - WALLPAPER.h : DS_HEIGHT);
  if (p.page && !p.compare) {
    const width = p.width - PANEL.w;
    const height = p.height - p.foot - WALLPAPER.h;
    const top = p.lower - WALLPAPER.h;
    const { left, split, edge, end, plain, foot } = TRAY;
    const cols: [number, number, number, number][] = [[left, split - left, 0, split - left], [split, 1, split - left, p.tray.gap], [split, edge - split, split - left + p.tray.gap, edge - split]];
    const rows: [number, number, number][] = [...repeated(0, TRAY_STRIPES, 0, top), [0, top, foot], ...repeated(plain, TRAY_STRIPES, top + foot, height - top - foot)];
    const parts = rows.flatMap(([sy, y, h]) => cols.map(([sx, sw, x, w]): Piece => ({ from: [sx, sy, sw, h], to: [x, y, w, h] })));
    parts.push({ from: [edge, 60, end - edge, 1], to: [width - (end - edge), 0, end - edge, height] });
    const art = picture(p, 'box/tray', PANEL.w, WALLPAPER.h, width, height, parts);
    art?.classList.add('box-tray');
    out.push(art ?? fallback());
  } else if (p.compare) {
    // Comparing, the DS's own tray over the box, its top row on under the HUD.
    const rows = [...repeated(0, TRAY_STRIPES, 0, BLEED.y), [0, BLEED.y, DS_HEIGHT] as const];
    const art = picture(p, 'box/tray', p.tray.x, -BLEED.y, TRAY.end + BLEED.x, BLEED.y + DS_HEIGHT, rows.map(([sy, y, h]): Piece => ({ from: [0, sy, TRAY.end + BLEED.x, h], to: [0, y, TRAY.end + BLEED.x, h] })));
    art?.classList.add('box-tray');
    out.push(art ?? fallback());
  } else out.push(bgPicture(d, 'box/tray', p.tray.x, p.tray.y, 'box-tray') ?? fallback());
  v.party.forEach((m, i) => {
    const [x, y] = partyAt(p, i);
    const s = stop(d, `party:${i}`, m ? [boxMon(d, m)] : [], `box-slot party${m ? ' filled' : ''}`, v.area === 'party' && v.cursor === i);
    if (m) s.dataset.species = m.species;
    s.disabled = !v.partyOpen;
    out.push(at(s, x - 16, y - 16, 32, 32));
  });
  const art = !!d.art.sheet('box/tray');
  const exit = tapButton(d, 'close', `box-close${art ? ' rom' : ' pill'}`, art ? [el('span', 'sr-only', v.close)] : [d.text(v.close)], v.close);
  out.push(at(exit, p.tray.x + TRAY_EXIT.x + p.tray.gap, p.tray.y + TRAY_EXIT.y, TRAY_EXIT.w, TRAY_EXIT.h));
  return out;
}

/**
 * A part `h` DS px high at the DS unit across the board at `y` (of the board's px; `foot`: at its bottom): on a page its
 * parts stand about the middle (`x`).
 */
function band(p: Places, className: string, h: number, y: number | 'foot'): { node: HTMLElement; d: DrawContext; width: number; x: number } {
  const d = p.base;
  const width = p.page ? Math.floor((p.width * p.d.unit) / d.unit + 1e-6) : DS_WIDTH;
  const node = board(`box-band ${className}`, width, h);
  node.style.setProperty('--unit', `${d.unit}px`);
  if (y === 'foot') node.style.bottom = '0';
  else node.style.top = `${y * p.d.unit}px`;
  return { node, d, width, x: Math.floor((width - DS_WIDTH) / 2) };
}

/** A band's picture: a DS screen wide, its edge columns run on past it (and on a page past the glass). */
function bandPicture(p: Places, b: { d: DrawContext; width: number; x: number }, path: string, h: number, from = 0, plain?: number): HTMLElement | null {
  const side = p.page ? BLEED.x : 0;
  const width = b.width + 2 * side;
  const x = b.x + side;
  const parts: Piece[] = plain === undefined
    ? [{ from: [0, from, 1, h], to: [0, 0, x, h] }, { from: [0, from, DS_WIDTH, h], to: [x, 0, DS_WIDTH, h] }, { from: [DS_WIDTH - 1, from, 1, h], to: [x + DS_WIDTH, 0, width - x - DS_WIDTH, h] }]
    : [{ from: [plain, from, 1, h], to: [0, 0, width, h] }];
  const canvas = b.d.art.pieces(path, width, h, parts, b.d.unit);
  return canvas && at(el('span', 'ds-picture', canvas), -side, 0, width, h);
}

/** The markings filter: OFF, holding an item and the six marks, a lit one on red. */
function filterBar(p: Places, f: NonNullable<StorageView['filter']>): HTMLElement {
  const b = band(p, 'box-filter', FILTER.h, 'foot');
  if (!p.page) b.node.append(bandPicture(p, b, 'box/item_info', FILTER.h, 0, 64) ?? at(el('span', 'box-band-css'), 0, 0, DS_WIDTH, FILTER.h));
  f.on.forEach((on, i) => {
    const art = b.d.art.cells('box/filter', [2 * i + Number(on)], b.d.unit);
    const label = [S.modern.boxFilterOff, S.modern.boxFilterItem, ...S.modern.marks][i]!;
    const s = stop(b.d, `filter:${i}`, [art ?? b.d.text(label.slice(0, 3)), el('span', 'sr-only', label)], `box-filter-button${art ? ' rom' : ''}`, f.cursor === i);
    if (i > 0) s.setAttribute('aria-pressed', String(on));
    b.node.append(at(s, b.x + i * FILTER.size, 0, FILTER.size, FILTER.size));
  });
  const cell = animCell(b.d, 'box/cursor', CURSOR.open);
  if (f.cursor !== null && cell !== null) b.node.append(sprite(b.d, 'box/cursor', cell, b.x + (f.cursor + 0.5) * FILTER.size, 0, 'box-hand')!);
  return b.node;
}

/** The box list: the selected box's name, and it with three boxes on each side in small, their Pokémon in their colours. */
function boxListBand(p: Places, l: BoxListView): HTMLElement {
  const b = band(p, 'box-list', POPUP.h, POPUP.y);
  b.node.append(bandPicture(p, b, 'box/popup', POPUP.h) ?? at(el('span', 'box-band-css'), 0, 0, b.width, POPUP.h));
  const colors = b.d.art.sheet('box/popup')?.textColors?.[0];
  const [x, y, w, h] = POPUP.name;
  b.node.append(at(el('div', 'box-list-name', b.d.text(l.boxes[l.cursor]!.name, colors ? [colors.fg, colors.shadow] : 'light')), b.x + x, y, w, h));
  for (let i = -POPUP.around; i <= POPUP.around; i++) {
    const n = (l.cursor + i + l.boxes.length) % l.boxes.length;
    const box = l.boxes[n]!;
    const cx = b.x + DS_WIDTH / 2 + i * POPUP.step;
    const count = smallText(b.d, String(box.count).padStart(2, '0'), COUNT_INK);
    const s = stop(b.d, i ? `jump-to:${n}` : `jump:${n}`, [el('span', 'sr-only', `${box.name} ${box.count}`), count ? at(count, POPUP.step / 2 - 8, POPUP.count - 32) : at(el('span', 'box-list-count', b.d.text(String(box.count), COUNT_INK)), 0, POPUP.count - 32, POPUP.step, 16)], 'box-list-entry', i === 0);
    b.node.append(sprite(b.d, 'box/thumbs', box.wallpaper, cx, POPUP.thumb, 'box-thumb') ?? at(el('span', `box-thumb-css css-wallpaper w${box.wallpaper % 4}`), cx - 9, POPUP.thumb - 9, 18, 18));
    box.mons.forEach((color, slot) => {
      if (color === null) return;
      const [dx, dy] = [THUMB_DOTS.x + THUMB_DOTS.step * (slot % SLOT.columns) - 16, THUMB_DOTS.y + THUMB_DOTS.step * Math.floor(slot / SLOT.columns) - 16];
      const dot = sprite(b.d, 'box/thumb_dots', color, cx + dx, POPUP.thumb + dy);
      if (dot) b.node.append(dot);
    });
    b.node.append(at(s, cx - POPUP.step / 2, 32, POPUP.step, 48));
  }
  return b.node;
}

/** INFO: the item's picture and description over the foot. */
function itemInfoBand(p: Places, info: NonNullable<StorageView['itemInfo']>): HTMLElement {
  const b = band(p, 'box-item-info', ITEM_INFO.h, 'foot');
  const colors = b.d.art.sheet('box/item_info')?.textColors?.[0];
  const [x, y, w, h] = ITEM_INFO.text;
  // The picture's own left edge on a page too: its icon's box stands there.
  b.node.append(bandPicture(p, { ...b, x: 0 }, 'box/item_info', ITEM_INFO.h) ?? at(el('span', 'box-band-css'), 0, 0, b.width, ITEM_INFO.h));
  b.node.append(at(el('span', 'box-info-icon', b.d.art.itemIcon(info.item, true)), ITEM_INFO.icon[0] - 16, ITEM_INFO.icon[1] - 16, 32, 32));
  b.node.append(at(el('div', 'box-info-text', b.d.flow(info.description, true, colors ? [colors.fg, colors.shadow] : 'light')), x, y, w + b.width - DS_WIDTH, h));
  b.node.setAttribute('aria-label', info.name);
  b.node.dataset.tap = 'back';
  b.node.addEventListener('click', () => b.d.tap('back'));
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) b.node.animate([{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: ITEM_INFO.frames * STRIP.frameMs, easing: `steps(${ITEM_INFO.frames}, end)` });
  return b.node;
}

/** The preview panel (ov19_021DB0E4): front sprite, species, nickname and gender, level, held item, marks. */
function preview({ d, page, lower }: Places, v: StorageView): HTMLElement[] {
  const p = v.preview;
  const out: HTMLElement[] = [];
  // The filter's own button where its bar is not always out: three of the marks, lit while it is on.
  if (v.filter && !page) {
    const on = v.filter.on.some(Boolean);
    const marks = d.art.cells('box/preview_marks', [0, 3, 4].map((i) => markCell(on ? 0xff : 0, i)), d.unit);
    const button = tapButton(d, 'filter', `box-filter-toggle${on ? ' on' : ''}`, marks ? [marks] : [], S.modern.boxFilter);
    button.setAttribute('aria-expanded', String(v.filter.cursor !== null));
    out.push(at(button, ...FILTER_BUTTON));
  }
  if (!p) return out;
  const pic = d.art.pokemonFront(p.mon.species, p.mon.form, p.shiny, p.gender === 'female', d.unit, p.mon.egg) ?? boxMon(d, p.mon);
  out.push(at(el('span', 'box-preview-pic', pic), PREVIEW.front[0] - 40, lower + PREVIEW.front[1] - 40, 80, 80));
  const text = (s: string, [x, y]: readonly [number, number], className: string, palette: Palette = 'ink') => at(el('div', className, d.text(s, palette)), x, lower + y);
  out.push(text(p.species, PREVIEW.species, 'box-preview-species'), text(p.name, PREVIEW.name, 'box-preview-name'));
  if (p.gender !== 'none') out.push(text(p.gender === 'male' ? '♂' : '♀', PREVIEW.gender, 'box-preview-gender', p.gender));
  if (p.dexNumber) {
    const small = smallText(d, p.dexNumber, 'ink', 'No.');
    out.push(small ? at(small, PREVIEW.number[0], lower + PREVIEW.number[1]) : text(`No.${p.dexNumber}`, PREVIEW.number, 'box-preview-number'));
  }
  if (p.level) {
    // The mark is the level's text less its number.
    const [, mark, level] = /^(\D*)(\d+)$/.exec(p.level)!;
    const small = smallText(d, level!, 'ink', mark);
    out.push(small ? at(small, 0, lower + PREVIEW.level[1]) : text(p.level, PREVIEW.level, 'box-preview-level'));
  }
  if (p.fields.length) out.push(previewStrip(d, p, lower, page));
  const marks = d.art.cells('box/preview_marks', S.modern.marks.map((_, i) => markCell(p.markings, i)), d.unit);
  if (marks) {
    const row = at(el('div', 'box-marks', marks), PREVIEW.marks[0], lower + PREVIEW.marks[1], 48, 8);
    row.setAttribute('aria-label', marksLabel(p.markings));
    out.push(row);
  }
  return out;
}

/** The strip's pages (ov19_021DAE60): held item, types, nature, ability; `fields` is nature, item, ability. */
const STRIP_PAGES = [1, 'types', 0, 2] as const;
/** ov19_021DACF8, in DS frames (the game tick, 30 Hz, as contracts Ui2dFrame counts them): a page shows for 81 frames, then scrolls 4 px a frame to the next. */
const STRIP = { x: 8, y: 168, w: 96, h: 16, hold: 81, scroll: 4, frameMs: 1000 / 30 };
/** The type icons' centres in a page (sprites at x 24 + 36i, y 176). */
const STRIP_TYPES = { x: 24 - STRIP.x, dx: 36, y: 8 };

/**
 * The preview's info strip (window (1, 21), 12 × 2 tiles shown): its four pages cycle, each held, then scrolled up
 * to the next, round and round (never for an Egg, which has none). The cycle restarts when the preview is drawn
 * anew, as the DS's task restarts at the held item for a new Pokémon.
 */
function previewStrip(d: DrawContext, p: NonNullable<StorageView['preview']>, lower: number, page: boolean): HTMLElement {
  const leaf = (k: (typeof STRIP_PAGES)[number]) => {
    const e = el('div', 'box-preview-page');
    if (k === 'types')
      p.types.forEach((t, i) => {
        const icon = d.art.typeIcon(t, d.unit);
        const name = d.registries.types.get(t)!.name;
        const chip = icon ? el('span', 'type-icon', icon) : el('span', `type-chip t-${t.slice(t.indexOf(':') + 1).toLowerCase()}`, d.text(name, 'light'));
        chip.title = name;
        e.append(at(chip, STRIP_TYPES.x + i * STRIP_TYPES.dx - 16, STRIP_TYPES.y - 8, 32, 16));
      });
    else e.append(el('span', 'box-preview-info', d.text(p.fields[k]!.value)));
    return e;
  };
  // The four pages and the first again, so the last scroll ends where the cycle starts.
  const pages = el('div', 'box-preview-pages', ...[...STRIP_PAGES, STRIP_PAGES[0]].map(leaf));
  const strip = at(el('div', 'box-preview-strip', pages), STRIP.x, lower + STRIP.y, page ? PANEL.w - STRIP.x - 4 : STRIP.w, STRIP.h);
  // Shows one page of the five at a time on purpose.
  strip.dataset.scrolls = '';
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const per = STRIP.hold + STRIP.scroll;
    const total = per * STRIP_PAGES.length;
    const keyframes: Keyframe[] = [];
    for (let i = 0; i < STRIP_PAGES.length; i++)
      for (let f = 0; f <= STRIP.scroll; f++) keyframes.push({ offset: (i * per + (f === 0 ? 0 : STRIP.hold + f - 1)) / total, transform: `translateY(${-(i * STRIP.h + f * (STRIP.h / STRIP.scroll)) * d.unit}px)`, easing: 'steps(1, end)' });
    keyframes.push({ offset: 1, transform: `translateY(${-STRIP_PAGES.length * STRIP.h * d.unit}px)` });
    endless(pages, keyframes, total * STRIP.frameMs);
  }
  return strip;
}

/** A compare page's board: a DS screen wide in the middle of the foot, its corner buttons at the page's edges. */
function compareFoot(p: Places, c: StorageCompare): HTMLElement {
  const b = band(p, 'box-compare', DS_HEIGHT, 'foot');
  b.node.append(at(compareBoard(b.d, c, Math.max(1, b.x)), b.x, 0, DS_WIDTH, DS_HEIGHT));
  return b.node;
}

/** The compare page's picture, its edges run on past the board to the glass. */
function comparePicture(d: DrawContext, c: StorageCompare, margin: number): HTMLElement | null {
  const side = margin + BLEED.x;
  const [w, h] = [DS_WIDTH + 2 * side, DS_HEIGHT + BLEED.y];
  const cols: [number, number, number, number][] = [[0, 1, 0, side], [0, DS_WIDTH, side, DS_WIDTH], [DS_WIDTH - 1, 1, side + DS_WIDTH, side]];
  const rows: [number, number, number, number][] = [[0, DS_HEIGHT, 0, DS_HEIGHT], [DS_HEIGHT - 1, 1, DS_HEIGHT, BLEED.y]];
  const parts = rows.flatMap(([sy, sh, y, height]) => cols.map(([sx, sw, x, width]): Piece => ({ from: [sx, sy, sw, sh], to: [x, y, width, height] })));
  const canvas = d.art.pieces(`box/compare_${c.page}`, w, h, parts, d.unit);
  return canvas && at(el('span', 'ds-picture compare-board', canvas), -side, 0, w, h);
}

/** The menu window (ov19_021DB57C): 12 tiles wide at tile x 19, its rows ending at tile row 19 (frame included here); a page's over its message, at its right edge. */
const MENU = { x: 144, w: 112, bottom: 160, row: 16 };
/** A two-line message's height with its frame, in DS px. */
const MESSAGE_ROWS = [32, 48] as const;

/** The menu, markings, YES/NO and message windows. */
function overlays(p: Places, v: StorageView): HTMLElement[] {
  const { d } = p;
  const out: HTMLElement[] = [];
  const message = v.message ? MESSAGE_ROWS[v.message.text.includes('\n') ? 1 : 0] : 0;
  const row = p.page ? Math.ceil(MENU_ROW / d.unit) : MENU.row;
  const bottom = p.page ? p.height - Math.max(p.foot, Math.ceil((message * p.base.unit) / d.unit)) : MENU.bottom;
  const menu = (node: HTMLElement, n: number) => at(node, p.width - MENU.w, bottom - n * row - 16, MENU.w, n * row + 16);
  if (v.boxList) out.push(boxListBand(p, v.boxList));
  if (v.menu) {
    const list = el('div', 'app-menu-list');
    v.menu.entries.forEach((e, i) => list.append(stop(d, `menu:${i}`, [d.text(e.label)], 'menu-entry', i === v.menu!.cursor)));
    const w = menu(framed(d, 'app-menu', list), v.menu.entries.length);
    w.setAttribute('role', 'menu');
    out.push(w);
  }
  if (v.marking) {
    // BoxMenu_FillMarkingsMenu: the six marks (8 × 8 at x 44 of the window), then CONFIRM and CANCEL.
    const m = v.marking;
    const list = el('div', 'app-menu-list');
    S.modern.marks.forEach((name, i) => {
      const canvas = d.art.cells('box/markings', [markCell(m.markings, i)], d.unit);
      const row = stop(d, `mark:${i}`, [...(canvas ? [canvas] : [el('span', `mark-css${(m.markings >> i) & 1 ? ' on' : ''}`)]), el('span', 'sr-only', name)], 'menu-entry mark-entry', m.cursor === i);
      row.setAttribute('aria-pressed', String(((m.markings >> i) & 1) === 1));
      list.append(row);
    });
    list.append(stop(d, 'mark:6', [d.text(m.confirm)], 'menu-entry', m.cursor === 6), stop(d, 'mark:7', [d.text(m.cancel)], 'menu-entry', m.cursor === 7));
    const w = menu(framed(d, 'app-menu marking-menu', list), 8);
    w.setAttribute('role', 'menu');
    out.push(w);
  }
  if (v.yesNo) {
    const yn = v.yesNo;
    out.push(menu(framed(d, 'yes-no', stop(d, 'yes', [d.text(yn.yes)], 'choice', yn.cursor === 0), stop(d, 'no', [d.text(yn.no)], 'choice', yn.cursor === 1)), 2));
  }
  // ov19_021DB2FC: the message window (2, 21) 27 × 2 tiles under the menu; two lines take the frame's height above.
  if (v.message) {
    const b = band(p, 'box-message', message, 'foot');
    b.node.append(at(messageBox(b.d, v.message), 0, 0, b.width, message));
    out.push(b.node);
  }
  if (v.itemInfo) out.push(itemInfoBand(p, v.itemInfo));
  return out;
}

/** Contest dots (decomp ov19_021DF178): from 10 % of the way out along each axis to its corner at 255; cool, beauty, cute, smart, tough. */
const CONTEST_CENTRE = [128, 100] as const;
const CONTEST_CORNERS = [
  [128, 54],
  [172, 86],
  [155, 136],
  [100, 136],
  [84, 86],
] as const;
/** ov19_021DF5D0: SET ON LEFT / RIGHT at the bottom corners (0, 184) and (256, 184), the page button at (128, 176). */
const SET_BUTTONS = [[0, 184], [256, 184]] as const;
const PAGE_BUTTON = [128, 176] as const;

/**
 * Compare mode's touch screen (ov19_021DEC04.c): the page's ROM art, both sides' names and icons, the page's
 * rows (stats: labels in the middle, values in the blue and orange columns; moves; the contest board's
 * dots), SET ON LEFT / RIGHT (the live side's button raised) and the page button.
 */
function compareBoard(d: DrawContext, c: StorageCompare, margin = 0): HTMLElement {
  const root = board(`compare-touch page-${c.page}`);
  const text = (s: string) => d.text(s, 'light');
  const page = (margin ? comparePicture(d, c, margin) : bgPicture(d, `box/compare_${c.page}`, 0, 0, 'compare-board')) ?? at(el('span', 'compare-board css'), 0, 0, DS_WIDTH, DS_HEIGHT);
  page.setAttribute('aria-label', c.sides.map((s) => s?.name ?? '-').join(' / '));
  root.append(page);
  // Decomp windows 0/1 (names), 2 (labels), 3/4 (stats), 5/6 (moves), in DS px.
  const columns = [24, 160];
  c.sides.forEach((side, i) => {
    if (!side) return;
    root.append(at(el('div', 'cmp-name', text(side.name)), columns[i]!, 8, 72, 16));
    root.append(at(el('div', 'cmp-icon', d.art.pokemonIcon(side.mon.species, side.mon.form, ICON_ANIM.hpMax, side.mon.egg)), [112, 144][i]! - 16, 10 - 16, 32, 32));
    if (c.page === 'stats') side.values.forEach((v, r) => root.append(at(el('div', 'cmp-cell', text(v)), columns[i]!, 32 + 16 * r, 72, 16)));
    if (c.page === 'moves') side.values.forEach((v, r) => root.append(at(el('div', 'cmp-cell', text(v)), [8, 160][i]!, 36 + 24 * r, 88, 16)));
    if (c.page === 'contest' && side.contest)
      side.contest.forEach((value, a) => {
        const [cx, cy] = CONTEST_CENTRE;
        const [vx, vy] = CONTEST_CORNERS[a]!;
        const x0 = cx + (vx - cx) / 10;
        const y0 = cy + (vy - cy) / 10;
        const x = Math.round(x0 + ((vx - x0) * value) / 256);
        const y = Math.round(y0 + ((vy - y0) * value) / 256);
        root.append(sprite(d, 'box/compare_buttons', `dot_${i}`, x, y, `cmp-dot side-${i}`) ?? at(el('span', `cmp-dot css side-${i}`), x - 3, y - 3, 6, 6));
      });
  });
  c.labels.forEach((l, r) => root.append(at(el('div', 'cmp-cell', text(l)), 104, 32 + 16 * r, 48, 16)));
  SET_BUTTONS.forEach(([corner, y], i) => {
    const x = corner + (i ? margin : -margin);
    // ov19_021DEDDC: the live side's button plays animation 0, the other's 1 (its pressed-down cell).
    const label = c.set[i as 0 | 1];
    const art = sprite(d, 'box/compare_buttons', `${i ? 'right' : 'left'}_${c.live === i ? 0 : 2}`, x, y);
    if (art) root.append(art);
    const b = tapButton(d, `compare:${i}`, `cmp-set side-${i}${c.live === i ? ' live' : ''}${art ? ' rom' : ' pill'}`, art ? [el('span', 'sr-only', label)] : [d.text(label)], label);
    b.title = label;
    if (c.live !== i) b.setAttribute('aria-disabled', 'true');
    root.append(at(b, i ? x - 56 : x, 136, 56, 56));
  });
  const pageArt = sprite(d, 'box/compare_buttons', 'page_0', PAGE_BUTTON[0], PAGE_BUTTON[1]);
  if (pageArt) root.append(pageArt);
  root.append(at(tapButton(d, 'compare:page', `cmp-page${pageArt ? ' rom' : ' pill'}`, [], S.aria.nextComparePage), PAGE_BUTTON[0] - 16, PAGE_BUTTON[1] - 16, 32, 32));
  return root;
}
