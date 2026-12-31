/**
 * The bag on the DS screen (decomp applications/bag: main.c, sprites.c, windows.c), one 256 × 192 board
 * at the UI unit: the ROM screen (`bag/screen`), the bag picture for the pocket (the player's bag, male or
 * female), the pocket icons with the highlight and the arrows, the pocket name, the item list (9 rows of
 * 16 px on the DS; here the rows inside the list frame, scrolling with the cursor), the item's icon and
 * description, and the action window, toss count, YES/NO and message box at their DS windows. Without the
 * sheets (the fixture) our own CSS stands in for the ROM pictures at the same places.
 *
 * Phones in portrait (compact) get the same screen made larger, not a DS-sized one in a void: `grown` says by how much,
 * the ROM picture grows in its plain parts (`grownScreen`), the list takes the room, and what is under or right of it
 * moves along.
 */
import type { BagMove, BagView, NumberedName } from '@opensinnoh/contracts';
import { spokenText } from '@opensinnoh/text';
import { framed, messageBox, stop, type DrawContext } from './apps.ts';
import { drawParts, wholePixels, type Piece } from './art.ts';
import { CursorLayer, cursorPlace, dropCursor, windowPlaces } from './cursor-layer.ts';
import { DS_HEIGHT, DS_WIDTH, at, board, boardContext } from './board.ts';
import { el } from './core.ts';
import { longList, still, type LongRow } from './long-list.ts';
import { rewrite } from './pixel-font.ts';
import { animCell, bgPicture, sprite, tapButton } from './sprites.ts';
import { takesSteps, type Change } from './steps.ts';
import { swipeTabs } from './swipe.ts';
import './bag.css';
import { S } from '../strings/index.ts';

/** sprites.c sBagUISpriteTemplates (sprite positions: the cell's origin). */
const SPRITES = { bag: [48, 50], prevArrow: [2, 96], nextArrow: [98, 96], item: [22, 172] } as const;
/** BagUI_DrawPocketSelectorIcons: the icons' row (window at tile row 11, + 3 px), 10 px icons. */
const ICON_Y = 91;
const ICON = 10;
/**
 * The list: window BAG_UI_WINDOW_ITEM_LIST at x 112 (tile 14), 16-px rows; the item highlight at x 177 (centre) over a 152-px
 * cell, so its last column falls just past the screen's edge (the board clips it, as the DS screen does).
 */
const LIST = { x: 104, y: 8, w: 153, h: 128, textX: 112, row: 16, highlightX: 177 };
/** windows.c: the count's right edge (ITEM_COUNT_NUMBER_START_POS) and the SELECT mark's x in the list window. */
const COUNT_RIGHT = 17 * 8 - 2;
const REGISTERED_X = 96;
/** BagUI_PrintTMHMNumber, BagUI_PrintBerryNumber: "No." and two digits 5 px down their row, the name at textXOffset 35. */
const NUMBER = { digits: 16, y: 5 };
/** The description window (0, 18) 32 × 6 tiles, text from x 40. */
const DESCRIPTION = { x: 40, y: 144, w: 216, h: 48 };
/** BagUI_PrintTMHMMoveStats (in the description window, which is as wide as the screen) and the two icons (sprites.c). */
const MOVE = { labels: 0, right: 96, pp: 48, values: 160, type: [64, 8], category: [168, 8] } as const;
/** Decomp enum ItemPocket. */
const POCKET_BERRIES = 4;
/** Phones: rows as tall as the party menu's there (more than the DS's 16 px, for a finger). */
const TALL_ROW = 24;
/** Phones: how far the picture runs on past the board on every side (DS px): under the HUD and the notch, and over a part of a pixel at the sides. */
const BLEED = { x: 2, y: 160 };

/** The board beyond the DS screen: `x` more columns and `y` more rows in the list, `foot` more rows under the description. */
interface Grown {
  x: number;
  y: number;
  foot: number;
  row: number;
}

function grown(d: DrawContext): Grown {
  if (!d.compact) return { x: 0, y: 0, foot: 0, row: LIST.row };
  const size = d.size ?? { width: innerWidth, height: innerHeight };
  const x = Math.max(0, Math.floor(size.width / d.unit + 1e-6) - DS_WIDTH);
  const spare = Math.max(0, Math.floor(size.height / d.unit + 1e-6) - DS_HEIGHT);
  // Whole rows between the list's 8-px margins; what is left goes under the description.
  const inside = LIST.h - 16;
  const y = Math.max(0, Math.floor((inside + spare) / TALL_ROW) * TALL_ROW - inside);
  return { x, y, foot: spare - y, row: TALL_ROW };
}

/**
 * `bag/screen` at the phone's size: its column 180 (inside the list, plain in every row) fills the new columns; its rows
 * 41–48 (one period of the blue pane's stripes, between the green panel's corner and the bag's shadow) repeat in the new
 * rows; its edges run on past the board.
 */
function grownScreen(d: DrawContext, g: Grown): HTMLElement | null {
  const width = DS_WIDTH + g.x + 2 * BLEED.x;
  const top = BLEED.y;
  const foot = g.foot + BLEED.y;
  const cols: [from: number, w: number, to: number, w: number][] = [
    [0, 1, 0, BLEED.x],
    [0, 180, BLEED.x, 180],
    [180, 1, BLEED.x + 180, g.x],
    [180, 76, BLEED.x + 180 + g.x, 76],
    [255, 1, width - BLEED.x, BLEED.x],
  ];
  const rows: [from: number, h: number, to: number, h: number][] = [[0, 49, top, 49]];
  for (let y = 0; y < g.y; y += 8) rows.push([41, Math.min(8, g.y - y), top + 49 + y, Math.min(8, g.y - y)]);
  rows.push([49, 143, top + 49 + g.y, 143], [191, 1, top + DS_HEIGHT + g.y, foot]);
  const parts = rows.flatMap(([sy, sh, y, h]) => cols.map(([sx, sw, x, w]): Piece => ({ from: [sx, sy, sw, sh], to: [x, y, w, h] })));
  // Above the screen: the blue pane's top row, and from the green panel's edge (x 93, 94) on its plain row 3, over its top line.
  const edge = BLEED.x + 93;
  parts.push({ from: [0, 0, 1, 1], to: [0, 0, edge, top] }, { from: [93, 4, 2, 1], to: [edge, 0, 2, top + 4] }, { from: [100, 4, 1, 1], to: [edge + 2, 0, width - edge - 2, top + 4] });
  const height = top + DS_HEIGHT + g.y + foot;
  const canvas = d.art.pieces('bag/screen', width, height, parts, d.unit);
  return canvas && at(el('span', 'ds-picture', canvas), -BLEED.x, -top, width, height);
}

export function bag(wide: DrawContext, v: BagView): HTMLElement {
  const d = boardContext(wide);
  const g = grown(wide);
  const root = board(`ds-screen bag-board bag-${v.mode}${wide.compact ? ' grown' : ''}`, DS_WIDTH + g.x, DS_HEIGHT + g.y + g.foot);
  root.style.setProperty('--row-h', String(g.row));
  root.style.setProperty('--list-h', String(LIST.h + g.y));
  const types = v.pocketTypes;
  if (types.length !== v.pockets.length) throw new Error(`ui: the bag has ${v.pockets.length} pockets and ${types.length} pocket types`);
  const rom = !!d.art.sheet('bag/screen');
  root.classList.toggle('rom', rom);
  if (rom) root.dataset.backdrop = 'bag/screen';
  // The pocket's own, the same for each of its items.
  root.append(still(JSON.stringify([v.pockets, v.pocket, types, v.mode, v.moving !== undefined]), () => {
    const screen = wide.compact ? grownScreen(d, g) : bgPicture(d, 'bag/screen', 0, 0);
    const bagSheet = `bag/bag_${d.gender ?? 'male'}`;
    const bagCell = animCell(d, bagSheet, types[v.pocket]!);
    const picture = bagCell === null ? null : sprite(d, bagSheet, bagCell, SPRITES.bag[0], SPRITES.bag[1] + g.y, 'bag-picture');
    return [screen ?? at(el('span', 'bag-css-screen'), 0, 0, DS_WIDTH + g.x, DS_HEIGHT + g.y + g.foot), ...(picture ? [picture] : []), ...pockets(d, v, types, g.y)];
  }));

  // The item list (the DS's ListMenu rows; the item highlight is under the cursor's).
  const list = at(el('div', 'item-list'), LIST.x, LIST.y, LIST.w + g.x, LIST.h + g.y);
  list.dataset.scrolls = '';
  list.setAttribute('role', 'tabpanel');
  // The item being moved is written in another colour, and the cursor is the bar it would go before (SwitchSpritesForSorting).
  const moving = v.moving ?? null;
  const rowAt = (id: string, i: number, content: Node[], className: string): HTMLElement => {
    const cursor = v.cursor === i;
    const row = stop(d, id, content, className, cursor);
    row.tabIndex = cursor ? 0 : -1;
    if (cursor && moving !== null) row.prepend(movingBar(d, g));
    return row;
  };
  const mark = (i: number) => String(v.cursor === i);
  const bar = (i: number) => moving !== null && v.cursor === i;
  const itemRow = (r: BagView['rows'][number], i: number): HTMLElement => {
    const ink = i === moving ? 'chosen' : undefined;
    const content: Node[] = r.numbered ? numberedName(d, r.numbered, LIST.textX - LIST.x, (g.row - LIST.row) / 2 + NUMBER.y, ink) : [el('span', 'item-name', d.text(r.label, ink))];
    if (r.registered) content.push(sprite(d, 'bag/entry_icons', 'registered', REGISTERED_X + LIST.textX - LIST.x, 0, 'registered-mark') ?? el('span', 'registered-mark css', 'SELECT'));
    if (r.count) content.push(el('span', 'count', d.text(r.count, ink)));
    const row = rowAt(`row:${i}`, i, content, 'item-row');
    row.dataset.item = r.item;
    return row;
  };
  const end = v.rows.length;
  longList(list, [
    ...v.rows.map((r, i): LongRow => ({ key: JSON.stringify([r, bar(i), i === moving]), mark: mark(i), make: () => itemRow(r, i) })),
    { key: JSON.stringify([v.cancel, bar(end)]), mark: mark(end), make: () => rowAt('cancel', end, [el('span', 'item-name', d.text(v.cancel))], 'item-row cancel') },
  ]);
  list.classList.toggle('rom', !!d.art.sheet('bag/item_highlight'));
  list.style.setProperty('--count-right', String(LIST.w - (LIST.textX - LIST.x) - COUNT_RIGHT));
  root.append(list);

  // The selected item's icon and description (BAG_SPRITE_ITEM; the description window).
  const selected = v.rows[moving ?? v.cursor];
  if (selected && !v.move) {
    // SELECT for a finger or a mouse: a tap on the picture picks the item up.
    const icon = d.art.itemPicture(selected.item, d.unit);
    const picture = v.canMove && moving === null ? tapButton(d, 'move', 'bag-item-icon', [icon], S.modern.move) : el('span', 'bag-item-icon', icon);
    root.append(at(picture, SPRITES.item[0] - 16, SPRITES.item[1] + g.y - 16, 32, 32));
  } else if (!selected) {
    const arrow = sprite(d, 'items/return', 0, SPRITES.item[0], SPRITES.item[1] + g.y);
    if (arrow) root.append(arrow);
  }
  // sHiddenItemSpriteBoxTiles: a machine's move leaves out the item's box (the pane is plain from its x 40 on).
  if (v.move) {
    const [w, h] = [DESCRIPTION.x, 40];
    const plain = d.art.pieces('bag/screen', w, h, [{ from: [DESCRIPTION.x, DESCRIPTION.y, w, h], to: [0, 0, w, h] }], d.unit);
    if (plain) root.append(at(el('span', 'ds-picture', plain), 0, DESCRIPTION.y + g.y, w, h));
  }
  // A window over the screen: the item under the cursor stays, and its description is out of a screen reader's reach, which a panel's words are not.
  const covered = moving === null && !!(v.menu || v.message || v.quantity || v.yesNo);
  root.append(v.move ? moveData(d, v.move, g) : at(el('div', 'item-panel-text', covered ? d.flow(v.description, true, 'light') : d.panel(v.description, 'light', DESCRIPTION.w + g.x, DESCRIPTION.h)), DESCRIPTION.x, DESCRIPTION.y + g.y, DESCRIPTION.w + g.x, DESCRIPTION.h));

  if (covered) for (const e of [...root.children]) (e as HTMLElement).inert = true;
  root.append(...overlays(d, v, g));
  swipeTabs(root);
  return takesSteps(
    root,
    (page) => {
      const rows = page.querySelector<HTMLElement>('.item-list')!;
      const list = cursorPlace(rows);
      const icon = page.querySelector<HTMLElement>('.bag-item-icon > .item-icon');
      const panel = page.querySelector<HTMLCanvasElement>('.item-panel-text > canvas');
      return {
        // CANCEL has an arrow for a picture, and the bar of a moving item stands between two rows.
        cursor(to: number, from: number): Change | null {
          const step = moving === null && icon && to !== end && from !== end ? list(to, from) : null;
          return step && { ...step, apply: () => (step.apply(), d.art.drawItem(icon!, v.rows[to]!.item)) };
        },
        description: (to: string) => panel && { apply: () => rewrite(panel, to) },
        ...windowPlaces(page),
      };
    },
    (page) => {
      const rows = page.querySelector<HTMLElement>('.item-list')!;
      if (moving === null) highlight(d, g, rows, end + 1, v.cursor);
      else dropCursor(rows);
    },
  );
}

/** A TM, an HM or a berry in a list: its small number at (x, y) of its row (the HM's mark before it), then its name. */
export function numberedName(d: DrawContext, n: NumberedName, x: number, y: number, ink?: 'chosen'): Node[] {
  const name = el('span', 'item-name numbered', d.text(n.name, ink));
  const digits = d.art.cells('bag/numbers', [...n.number], d.unit);
  const mark = n.kind === 'hm' ? sprite(d, 'bag/entry_icons', 'hm', x, y - NUMBER.y, 'item-number') : sprite(d, 'bag/numbers', 'no', x, y, 'item-number');
  if (!digits || !mark) return [el('span', 'item-number css', d.text(`${n.kind === 'hm' ? 'HM' : 'No.'}${n.number}`, ink)), name];
  mark.append(el('span', 'sr-only', `${n.kind === 'berry' ? '' : n.kind.toUpperCase()}${n.number}`));
  // CharCode_FromInt pads an HM's one digit on the left.
  return [mark, at(el('span', 'ds-sprite', digits), x + NUMBER.digits + (2 - n.number.length) * 8, y, n.number.length * 8, 8), name];
}

/** The bar an item being moved goes before (BAG_SPRITE_MOVING_ITEM_POS_BAR), as wide as the list. */
function movingBar(d: DrawContext, g: Grown): HTMLElement {
  const cell = d.art.sheet('bag/moving_bar')?.cells[0];
  if (!cell) return at(el('span', 'move-bar'), LIST.textX - LIST.x, 0, LIST.w + g.x - (LIST.textX - LIST.x) - 8, 0);
  const half = cell.w / 2;
  const canvas = d.art.pieces('bag/moving_bar', cell.w + g.x, cell.h, [
    { from: [0, 0, half, cell.h], to: [0, 0, half, cell.h] },
    { from: [half, 0, 1, cell.h], to: [half, 0, g.x, cell.h] },
    { from: [half, 0, half, cell.h], to: [half + g.x, 0, half, cell.h] },
  ], d.unit)!;
  return at(el('span', 'move-bar rom', canvas), LIST.highlightX - LIST.x - cell.ox, -cell.oy, cell.w + g.x, cell.h);
}

/** BagUI_PrintTMHMMoveStats: a machine's move over the description's window. */
function moveData(d: DrawContext, m: BagMove, g: Grown): HTMLElement {
  const text = (s: string, x: number, row: number) => at(el('span', '', d.text(s, 'light')), x, row * 16, MOVE.right, 16);
  const icon = (id: Parameters<DrawContext['art']['typeIcon']>[0], name: string, [x, y]: readonly [number, number]) => {
    const art = d.art.typeIcon(id, d.unit);
    const node = at(art ? el('span', 'ds-sprite', art) : el('span', '', d.text(name, 'light')), x - 16, y - 8, art ? 32 : MOVE.right - MOVE.pp, 16);
    node.title = name;
    if (art) node.append(el('span', 'sr-only', name));
    return node;
  };
  return at(
    el('div', 'move-data',
      text(m.type.label, MOVE.labels, 0), icon(m.type.id, m.type.name, MOVE.type),
      text(m.pp.label, MOVE.labels, 1), text(m.pp.value, MOVE.pp, 1),
      text(m.category.label, MOVE.right, 0), icon(m.category.id, m.category.name, MOVE.category),
      text(m.power.label, MOVE.right, 1), text(m.power.value, MOVE.values, 1),
      text(m.accuracy.label, MOVE.right, 2), text(m.accuracy.value, MOVE.values, 2),
    ),
    0, DESCRIPTION.y + g.y, DS_WIDTH + g.x, DESCRIPTION.h,
  );
}

/** The highlight on the cursor's row (`bag/item_highlight`), centred on it; its middle column makes it as wide as the list. Without the sheet the style sheet's band stands for it. */
function highlight(d: DrawContext, g: Grown, list: HTMLElement, count: number, cursor: number): void {
  const sheet = d.art.sheet('bag/item_highlight');
  if (!sheet) return dropCursor(list);
  const cell = sheet.cells[0]!;
  const half = cell.w / 2;
  const parts: Piece[] = [
    { from: [0, 0, half, cell.h], to: [0, 0, half, cell.h] },
    { from: [half, 0, 1, cell.h], to: [half, 0, g.x, cell.h] },
    { from: [half, 0, half, cell.h], to: [half + g.x, 0, half, cell.h] },
  ];
  const k = wholePixels(d.unit);
  const reach = Math.max(0, cell.oy - g.row / 2) * d.unit;
  const layer: CursorLayer = new CursorLayer(
    list,
    { left: 0, top: 8 * d.unit, width: (LIST.w + g.x) * d.unit, height: g.row * d.unit, pitch: g.row * d.unit, count },
    {
      // It reaches into the rows before and after: it lies on the one before, and on its own but for what stands at a place of
      // its own there (bag.css), and under the one after.
      parts: [
        { z: 3, top: -reach, height: reach },
        { z: 1, top: 0, height: g.row * d.unit, className: 'item-highlight' },
        { z: -1, top: g.row * d.unit, height: reach },
      ],
      draw(c, y) {
        c.imageSmoothingEnabled = false;
        const img = d.art.loaded(sheet.atlas, () => layer.redraw());
        if (img) drawParts(c, img, cell, parts, k, (LIST.highlightX - LIST.x - cell.ox) * k, y + (g.row / 2 - cell.oy) * k);
      },
    },
  );
  layer.move(cursor);
}

/**
 * The pocket icons (BagUI_DrawPocketSelectorIcons) as tabs, the highlight, the arrows and the pocket's name. As on the DS
 * (InitSprites), one pocket has no arrows and the Poffin bag (BAG_MODE_POFFIN_*) no highlight. `dy`: how far down they are (`Grown`).
 */
function pockets(d: DrawContext, v: BagView, types: number[], dy: number): HTMLElement[] {
  const n = v.pockets.length;
  // main.c: pocketSelectorIconsX and pocketSelectorIconsSpacing.
  const iconsX = 6 + Math.floor((90 - ICON * n) / (n + 1));
  const spacing = ICON + iconsX - 6;
  const tabs = el('div', 'pocket-tabs');
  tabs.setAttribute('role', 'tablist');
  v.pockets.forEach((p, i) => {
    const on = i === v.pocket;
    const icon = d.art.cells('bag/pocket_icons', [types[i]! * 2 + (on ? 1 : 0)], d.unit);
    const tab = tapButton(d, `pocket:${i}`, `pocket-tab${on ? ' on' : ''}`, [...(icon ? [icon] : []), el('span', 'sr-only', spokenText(p))]);
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    tab.title = spokenText(p);
    tabs.append(at(tab, iconsX + spacing * i - (spacing - ICON) / 2, ICON_Y + dy - 3, spacing, 16));
  });
  const out: HTMLElement[] = [];
  const hl = v.mode === 'poffin' ? null : sprite(d, 'bag/pocket_highlight', 0, iconsX + spacing * v.pocket + ICON / 2, ICON_Y + dy + ICON / 2, 'pocket-highlight');
  const arrow = (dir: 'prev' | 'next') => {
    const [x, top] = dir === 'prev' ? SPRITES.prevArrow : SPRITES.nextArrow;
    const y = top + dy;
    // sprites.c: the left arrow plays animation 1, the right 0.
    const cell = animCell(d, 'bag/arrows', dir === 'prev' ? 1 : 0);
    const art = cell === null ? null : sprite(d, 'bag/arrows', cell, x, y);
    if (art) out.push(art);
    out.push(at(tapButton(d, dir, `pocket-arrow ${dir}${art ? ' rom' : ''}`, [], S.aria.pocket(dir === 'prev')), Math.max(0, x - 8), y - 8, dir === 'prev' ? 12 : 14, 16));
  };
  // Moving an item stays in its pocket.
  if (v.moving !== undefined) tabs.inert = true;
  else if (n > 1) {
    arrow('prev');
    arrow('next');
  }
  // Over the arrows' touch areas, which reach past their art: the first and last pockets stay their own.
  out.push(tabs);
  if (hl) out.push(hl);
  // windows.c PrintPocketNameCentered: centred at x 50, 2 px into the window at tile row 13.
  out.push(at(el('div', 'pocket-name', d.text(v.pockets[v.pocket]!)), 0, 106 + dy, 100, 16));
  return out;
}

/** The DS windows over the screen: the action menu, the toss count, YES/NO and the message box. */
function overlays(d: DrawContext, v: BagView, g: Grown): HTMLElement[] {
  // Their DS tile rects, along with the list's right and bottom edges; the message box keeps the left one.
  const tiles = (node: HTMLElement, x: number, y: number, w: number, h: number) => at(node, x * 8 + g.x, y * 8 + g.y, w * 8, h * 8);
  const out: HTMLElement[] = [];
  if (v.menu) {
    // windows.c BagUI_ShowItemActionsMenu: 7 tiles wide at tile x 24 (the berries' 8 at 23, for CHECK TAG), its bottom at row 23 (frame included here).
    const n = v.menu.entries.length;
    const list = el('div', 'app-menu-list');
    v.menu.entries.forEach((e, i) => list.append(stop(d, `menu:${i}`, [d.text(e.label)], 'menu-entry', i === v.menu!.cursor)));
    const x = v.pocketTypes[v.pocket] === POCKET_BERRIES ? 22 : 23;
    out.push(tiles(framed(d, 'app-menu', list), x, 22 - 2 * n, DS_WIDTH / 8 - x, 2 * n + 2));
  }
  if (v.message) {
    // The message box over the description (the narrow one beside the toss count).
    out.push(at(messageBox(d, v.message), 0, 144 + g.y, (v.quantity ? 184 : DS_WIDTH) + g.x, 48));
  }
  if (v.quantity) {
    // BAG_UI_WINDOW_THROW_AWAY_COUNT (24, 19) 7 × 4 tiles; the count arrows at x 220, y 156 / 180 (sprites.c).
    out.push(tiles(framed(d, 'qty-window'), 23, 18, 9, 6));
    const step = (id: string, label: string, cls: string, x: number, y: number, w: number) => at(tapButton(d, id, `qty-step ${cls}`, [], label), x + g.x, y + g.y, w, 16);
    out.push(
      step('qty:+1', S.aria.oneMore, 'up', 212, 144, 16),
      step('qty:-1', S.aria.oneFewer, 'down', 212, 176, 16),
      step('qty:-10', S.aria.tenFewer, 'down10', 192, 160, 12),
      step('qty:+10', S.aria.tenMore, 'up10', 244, 160, 12),
      at(stop(d, 'ok', [d.text(v.quantity.count)], 'qty-count', true), 204 + g.x, 160 + g.y, 40, 16),
    );
  }
  if (v.yesNo) {
    // sYesNoMenuTemplate: (23, 13) 7 × 4 tiles.
    const yn = v.yesNo;
    out.push(tiles(framed(d, 'yes-no', stop(d, 'yes', [d.text(yn.yes)], 'choice', yn.cursor === 0), stop(d, 'no', [d.text(yn.no)], 'choice', yn.cursor === 1)), 22, 12, 9, 6));
  }
  return out;
}
