/**
 * Window frames (pl_winframe, decomp render_window.c; members per res/graphics/windows/pl_winframe.order; HeartGold's
 * gs_winframe through `WindowFrameLayout`):
 * the 20 message box frames (the options' FRAME 1–20, also the battle textbox) and the two standard
 * frames (system, field). Each is a nine-slice sheet: the frame's characters in their grid (message
 * boxes 6×3: two columns left, three right; standard 3×3), the centre character being the interior.
 *
 * The Underground has its own (decomp underground/manager.c, text_printer.c; Platinum only): `windows/standard_underground`,
 * the field frame in standard_underground.NCLR, and `windows/message_box_underground`, message box frame 0 (whatever the
 * FRAME option) in the first row of ug_trap.narc's text_window.NCLR. Their interior is the windows' fill, colour 15 of that
 * palette's text rows (2 the messages', 3 the menus' and lists'), and `textColors` the text's, colours 1 and 2.
 *
 * `windows/scroll_cursor` is the arrow a message box shows while it waits for a button to go on (scroll_cursor.NCGR, Platinum
 * only): three cells for each FRAME option, in its frame's colours, and their animation; `windows/scroll_cursor_underground`
 * the Underground's. `windows/wait_dial` turns there while the game saves or looks for something (wait_dial.NCGR, Platinum
 * only): eight cells for each FRAME option, and their animation.
 */
import { WAIT_DIAL } from '@opensinnoh/contracts';
import { readNarc, type NitroFs } from '@opensinnoh/nds';
import { blankImage, crop, type Image } from './compose.ts';
import { readNclr, readNcgr, rgb555, type Characters } from './nitro2d.ts';
import type { Sheets } from './sheets.ts';

/**
 * Where a game keeps its frames: Platinum's pl_winframe; HeartGold's gs_winframe at /a/0/3/8 (render_window.c: the standard
 * palette is member 25 and the message boxes' palettes 26 + frame; no Underground).
 */
export interface WindowFrameLayout {
  path: string;
  count: number;
  standardPalette: number;
  /** The message box palettes' first member. */
  messageNclr: number;
  /** scroll_cursor.NCGR and wait_dial.NCGR. */
  scrollCursor?: number;
  waitDial?: number;
  /** The Underground's windows: standard_underground.NCLR (STANDARD_WINDOW_UNDERGROUND) here, and text_window.NCLR in its own NARC. */
  underground?: { standardPalette: number; text: { path: string; count: number; member: number } };
}
export const PLATINUM_WINDOW_FRAMES: WindowFrameLayout = { path: '/graphic/pl_winframe.narc', count: 50, standardPalette: 24, messageNclr: 25, scrollCursor: 22, waitDial: 23, underground: { standardPalette: 45, text: { path: '/data/ug_trap.narc', count: 53, member: 52 } } };
export const HEARTGOLD_WINDOW_FRAMES: WindowFrameLayout = { path: '/a/0/3/8', count: 51, standardPalette: 25, messageNclr: 26 };
const STANDARD = { system: 0, field: 1 };
export const MESSAGE_BOX_FRAMES = 20;
const hex = (c: number) => `#${rgb555(c).map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/** Draws `cols`×`rows` characters in row-major order with palette 0 of `colors`. */
export function grid(chars: Characters, colors: Uint16Array, cols: number, rows: number): Image {
  if (chars.tiles.length < cols * rows) throw new Error(`window frame: ${chars.tiles.length} characters for a ${cols}×${rows} grid`);
  const img = blankImage(cols * 8, rows * 8);
  for (let t = 0; t < cols * rows; t++)
    chars.tiles[t]!.forEach((index, p) => {
      if (!index) return;
      const x = (t % cols) * 8 + (p & 7);
      const y = Math.floor(t / cols) * 8 + (p >> 3);
      img.rgba.set([...rgb555(colors[index]!), 255], (y * img.width + x) * 4);
    });
  return img;
}

/** A message box frame's nine-slice (6×3 characters: two columns left, three right). */
export const MESSAGE_BOX_SLICE = [16, 8, 24, 8] as [number, number, number, number];
/** A frame with its window: the interior in the window's fill (colour 15 of its text palette), and the text's colours (1 and 2). */
export function filledFrame(sheets: Sheets, path: string, img: Image, slice: [number, number, number, number], printed: Uint16Array): void {
  const [left, top, right, bottom] = slice;
  for (let y = top; y < img.height - bottom; y++) for (let x = left; x < img.width - right; x++) img.rgba.set([...rgb555(printed[15]!), 255], (y * img.width + x) * 4);
  sheets.image(path, img, { nineSlice: slice, textColors: [{ fg: hex(printed[1]!), shadow: hex(printed[2]!) }] });
}

/** The waiting arrow: its three pictures, 2 × 2 characters each, and the order they show in, 9 vertical blanks (4½ ticks) each (TextPrinter_DrawScrollArrow). */
const SCROLL_CURSOR = { frames: 3, size: 16, order: [0, 1, 2, 1], ticks: [5, 4, 5, 4] };
/** Adds the waiting arrow in each palette row: three cells and an animation a row. It is drawn 3 px left of its characters (DrawMessageBoxScrollCursor). */
export function scrollCursor(sheets: Sheets, path: string, chars: Characters, rows: Uint16Array[]): void {
  const { frames, size, order, ticks } = SCROLL_CURSOR;
  const cells = rows.flatMap((row) => {
    const strip = grid(chars, row, 2, 2 * frames);
    return Array.from({ length: frames }, (_, f) => ({ ...crop(strip, 0, f * size, size, size), originX: 3, originY: 0 }));
  });
  const animations = rows.map((_, r) => ({ mode: 'loop' as const, loopStart: 0, frames: order.map((f, i) => ({ cell: r * frames + f, ticks: ticks[i]! })) }));
  sheets.add(path, cells, { animations });
}

/** Adds the waiting dial in each palette row (SysTask_TickWaitDial): its eight pictures, and an animation a row. */
function waitDial(sheets: Sheets, path: string, chars: Characters, rows: Uint16Array[]): void {
  const { pictures, ticks } = WAIT_DIAL;
  const cells = rows.flatMap((row) => {
    const strip = grid(chars, row, 2, 2 * pictures);
    return Array.from({ length: pictures }, (_, f) => ({ ...crop(strip, 0, f * 16, 16, 16), originX: 0, originY: 0 }));
  });
  sheets.add(path, cells, { animations: rows.map((_, r) => ({ mode: 'loop' as const, loopStart: 0, frames: Array.from({ length: pictures }, (_, f) => ({ cell: r * pictures + f, ticks })) })) });
}

export function importWindowFrames(fs: NitroFs, sheets: Sheets, layout: WindowFrameLayout = PLATINUM_WINDOW_FRAMES): void {
  const narc = readNarc(fs.file(layout.path));
  if (narc.length !== layout.count) throw new Error(`${layout.path}: ${narc.length} members, expected ${layout.count}`);
  const standardColors = readNclr(narc[layout.standardPalette]!).colors;
  for (const [name, member] of Object.entries(STANDARD)) sheets.image(`windows/standard_${name}`, grid(readNcgr(narc[member]!), standardColors, 3, 3), { nineSlice: [8, 8, 8, 8] });
  for (let f = 0; f < MESSAGE_BOX_FRAMES; f++) {
    sheets.image(`windows/message_box_${String(f).padStart(2, '0')}`, grid(readNcgr(narc[2 + f]!), readNclr(narc[layout.messageNclr + f]!).colors, 6, 3), { nineSlice: MESSAGE_BOX_SLICE });
  }
  const palettes = Array.from({ length: MESSAGE_BOX_FRAMES }, (_, f) => readNclr(narc[layout.messageNclr + f]!).colors);
  const arrow = layout.scrollCursor === undefined ? null : readNcgr(narc[layout.scrollCursor]!);
  if (arrow) scrollCursor(sheets, 'windows/scroll_cursor', arrow, palettes);
  if (layout.waitDial !== undefined) waitDial(sheets, 'windows/wait_dial', readNcgr(narc[layout.waitDial]!), palettes);
  if (layout.underground) {
    const { standardPalette, text } = layout.underground;
    const members = readNarc(fs.file(text.path));
    if (members.length !== text.count) throw new Error(`${text.path}: ${members.length} members, expected ${text.count}`);
    const { colors } = readNclr(members[text.member]!);
    const row = (n: number) => colors.subarray(n * 16, n * 16 + 16);
    filledFrame(sheets, 'windows/standard_underground', grid(readNcgr(narc[STANDARD.field]!), readNclr(narc[standardPalette]!).colors, 3, 3), [8, 8, 8, 8], row(3));
    filledFrame(sheets, 'windows/message_box_underground', grid(readNcgr(narc[2]!), row(0), 6, 3), MESSAGE_BOX_SLICE, row(2));
    if (arrow) scrollCursor(sheets, 'windows/scroll_cursor_underground', arrow, [row(0)]);
  }
}
