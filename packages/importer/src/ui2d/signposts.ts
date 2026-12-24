/**
 * The signposts (decomp render_window.c LoadSignpostContentGraphics, res/field/board_frame; /graphic/field_board.narc:
 * member 0 the board's characters, 1 its palettes, one row for each enum SignpostType, 2–32 the route pictures, 33–51
 * the town pictures). Which picture a place has comes from its data: `NewGame.townMap`'s cells. Sheets:
 * - `signpost/map` (a town's), `signpost/arrow` (a route's) and `signpost/landmark`: the board as a nine-slice (laid out
 *   as a message box's frame), its interior the window's fill (colour 15), with its text colours (1 and 2);
 * - `signpost/map_pictures` and `signpost/arrow_pictures`: the 48 × 32 picture at the left of a town's and a route's.
 */
import { readNarc, type NitroFs } from '@opensinnoh/nds';
import { readNclr, readNcgr } from './nitro2d.ts';
import type { Sheets } from './sheets.ts';
import { filledFrame, grid, MESSAGE_BOX_SLICE } from './windows.ts';

const BOARD = { path: '/graphic/field_board.narc', count: 52, frame: 0, palette: 1 };
/** By palette row: the pictures' first member and count (a landmark's board has none). */
const TYPES = [
  { name: 'map', first: 33, count: 19 },
  { name: 'arrow', first: 2, count: 31 },
  { name: 'landmark' },
];
const PICTURE = { cols: 6, rows: 4 };

export function importSignpostArt(fs: NitroFs, sheets: Sheets): void {
  const narc = readNarc(fs.file(BOARD.path));
  if (narc.length !== BOARD.count) throw new Error(`${BOARD.path}: ${narc.length} members, expected ${BOARD.count}`);
  const { colors } = readNclr(narc[BOARD.palette]!);
  const frame = readNcgr(narc[BOARD.frame]!);
  TYPES.forEach(({ name, first, count }, i) => {
    const row = colors.subarray(i * 16, i * 16 + 16);
    filledFrame(sheets, `signpost/${name}`, grid(frame, row, 6, 3), MESSAGE_BOX_SLICE, row);
    if (first === undefined) return;
    const pictures = narc.slice(first, first + count).map((p) => ({ ...grid(readNcgr(p), row, PICTURE.cols, PICTURE.rows), originX: 0, originY: 0 }));
    sheets.add(`signpost/${name}_pictures`, pictures);
  });
}
