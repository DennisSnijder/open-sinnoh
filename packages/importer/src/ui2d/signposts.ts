/**
 * The signposts (decomp render_window.c LoadSignpostContentGraphics, res/field/board_frame; /graphic/field_board.narc:
 * member 0 the board's characters, 1 its palettes, one row for each enum SignpostType, 2–32 the route pictures, 33–51
 * the town pictures). Which picture a place has comes from its data: `NewGame.townMap`'s cells. Sheets:
 * - `signpost/map` (a town's), `signpost/arrow` (a route's), `signpost/landmark` and `signpost/scrolling` (the blue one of
 *   Trainer Tips, whose text prints and scrolls): the board as a nine-slice (laid out
 *   as a message box's frame), its interior the window's fill (colour 15), with its text colours (1 and 2);
 * - `signpost/map_pictures` and `signpost/arrow_pictures`: the 48 × 32 picture at the left of a town's and a route's;
 * - `signpost/scroll_cursor`: the message box's waiting arrow (`windows/scroll_cursor`) in each board's colours, in that order.
 */
import { readNarc, type NitroFs } from '@opensinnoh/nds';
import { readNclr, readNcgr } from './nitro2d.ts';
import type { Sheets } from './sheets.ts';
import { filledFrame, grid, MESSAGE_BOX_SLICE, PLATINUM_WINDOW_FRAMES, scrollCursor } from './windows.ts';

const BOARD = { path: '/graphic/field_board.narc', count: 52, frame: 0, palette: 1 };
/** By palette row: the pictures' first member and count (a landmark's and Trainer Tips' boards have none). */
const TYPES = [
  { name: 'map', first: 33, count: 19 },
  { name: 'arrow', first: 2, count: 31 },
  { name: 'landmark' },
  { name: 'scrolling' },
];
const PICTURE = { cols: 6, rows: 4 };

export function importSignpostArt(fs: NitroFs, sheets: Sheets): void {
  const narc = readNarc(fs.file(BOARD.path));
  if (narc.length !== BOARD.count) throw new Error(`${BOARD.path}: ${narc.length} members, expected ${BOARD.count}`);
  const { colors } = readNclr(narc[BOARD.palette]!);
  const frame = readNcgr(narc[BOARD.frame]!);
  const rows = TYPES.map((_, i) => colors.subarray(i * 16, i * 16 + 16));
  TYPES.forEach(({ name, first, count }, i) => {
    const row = rows[i]!;
    filledFrame(sheets, `signpost/${name}`, grid(frame, row, 6, 3), MESSAGE_BOX_SLICE, row);
    if (first === undefined) return;
    const pictures = narc.slice(first, first + count).map((p) => ({ ...grid(readNcgr(p), row, PICTURE.cols, PICTURE.rows), originX: 0, originY: 0 }));
    sheets.add(`signpost/${name}_pictures`, pictures);
  });
  scrollCursor(sheets, 'signpost/scroll_cursor', readNcgr(readNarc(fs.file(PLATINUM_WINDOW_FRAMES.path))[PLATINUM_WINDOW_FRAMES.scrollCursor!]!), rows);
}
