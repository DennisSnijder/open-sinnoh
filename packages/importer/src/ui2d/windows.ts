/**
 * Window frames (pl_winframe, decomp render_window.c; members per res/graphics/windows/pl_winframe.order; HeartGold's
 * gs_winframe through `WindowFrameLayout`):
 * the 20 message box frames (the options' FRAME 1–20, also the battle textbox) and the two standard
 * frames (system, field), and the field frame in the Underground's palette (`windows/standard_underground`). Each is a nine-slice sheet: the frame's characters in their grid (message
 * boxes 6×3: two columns left, three right; standard 3×3), the centre character being the interior.
 */
import { readNarc, type NitroFs } from '@opensinnoh/nds';
import { blankImage, type Image } from './compose.ts';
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
  /** standard_underground.NCLR (LoadStandardWindowGraphics, STANDARD_WINDOW_UNDERGROUND): the field frame in its palette. */
  undergroundPalette?: number;
}
export const PLATINUM_WINDOW_FRAMES: WindowFrameLayout = { path: '/graphic/pl_winframe.narc', count: 50, standardPalette: 24, messageNclr: 25, undergroundPalette: 45 };
export const HEARTGOLD_WINDOW_FRAMES: WindowFrameLayout = { path: '/a/0/3/8', count: 51, standardPalette: 25, messageNclr: 26 };
const STANDARD = { system: 0, field: 1 };
export const MESSAGE_BOX_FRAMES = 20;

/** Draws `cols`×`rows` characters in row-major order with palette 0 of `colors`. */
function grid(chars: Characters, colors: Uint16Array, cols: number, rows: number): Image {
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

export function importWindowFrames(fs: NitroFs, sheets: Sheets, layout: WindowFrameLayout = PLATINUM_WINDOW_FRAMES): void {
  const narc = readNarc(fs.file(layout.path));
  if (narc.length !== layout.count) throw new Error(`${layout.path}: ${narc.length} members, expected ${layout.count}`);
  const standardColors = readNclr(narc[layout.standardPalette]!).colors;
  for (const [name, member] of Object.entries(STANDARD)) sheets.image(`windows/standard_${name}`, grid(readNcgr(narc[member]!), standardColors, 3, 3), { nineSlice: [8, 8, 8, 8] });
  if (layout.undergroundPalette !== undefined) sheets.image('windows/standard_underground', grid(readNcgr(narc[STANDARD.field]!), readNclr(narc[layout.undergroundPalette]!).colors, 3, 3), { nineSlice: [8, 8, 8, 8] });
  for (let f = 0; f < MESSAGE_BOX_FRAMES; f++) {
    sheets.image(`windows/message_box_${String(f).padStart(2, '0')}`, grid(readNcgr(narc[2 + f]!), readNclr(narc[layout.messageNclr + f]!).colors, 6, 3), { nineSlice: [16, 8, 24, 8] });
  }
}
