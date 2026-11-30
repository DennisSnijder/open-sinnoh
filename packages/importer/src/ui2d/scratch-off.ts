/**
 * The Scratch-Off Cards' 2D art (decomp applications/scratch_off_cards/main.c LoadBackgrounds, sprite_manager.c;
 * /resource/eng/scratch/scratch.narc):
 * - `scratch/board`: the top screen. `default` (BG3 sub: characters 35, screen 37, palette member 34 row 0) while the
 *   cards are picked; `card-<0–3>`, the prize board (BG2 sub: characters 38, screen 40) in the picked card's colour
 *   (UpdateBackgroundPalette: every entry takes palette card + 1).
 * - `scratch/card`: the bottom screen's card (BG1: characters 4, screen 6, palette member 0) per colour (palette card + 4);
 *   `scratch/cover`: the silver cover over the nine cells (BG0: characters 7, screen 9, its own palette 8).
 * - `scratch/backdrop`: the two screens' backdrop colour (palette 0 colour 0), an 8×8 cell each (`top`, `bottom`).
 * - The OBJ sets: `scratch/cards` (the four cards to pick), `scratch/boxes` (NEXT CARD, CANCEL, the cells' box, the
 *   centre message box), `scratch/win` (the win banner), `scratch/mons` (the prizes' four Pokémon and Ditto, by cell
 *   value).
 */
import { readNarc, type NitroFs } from '@opensinnoh/nds';
import { blankImage, crop, type CellImage, type Image } from './compose.ts';
import { PaletteRam, readNclr, readNcgr, readNscr, renderScreen, rgb555 } from './nitro2d.ts';
import type { ObjMembers, Sheets } from './sheets.ts';

const NARC = { path: '/resource/eng/scratch/scratch.narc', count: 41 };
const TOP = { palette: 34, palettes: 5, default: { chars: 35, screen: 37 }, card: { chars: 38, screen: 40 } };
const BOTTOM = { palette: 0, palettes: 10, card: { chars: 4, screen: 6 }, cover: { chars: 7, screen: 9 } };
const OBJS: Record<string, ObjMembers> = {
  cards: { ncgr: 12, nclr: 13, ncer: 11, nanr: 10 },
  boxes: { ncgr: 16, nclr: 17, ncer: 15, nanr: 14 },
  win: { ncgr: 20, nclr: 21, ncer: 19, nanr: 18 },
  mons: { ncgr: 32, nclr: 33, ncer: 31, nanr: 30 },
};

const cell = (img: Image): CellImage => ({ ...img, originX: 0, originY: 0 });

export function importScratchOffArt(fs: NitroFs, sheets: Sheets): void {
  const narc = readNarc(fs.file(NARC.path));
  if (narc.length !== NARC.count) throw new Error(`${NARC.path}: ${narc.length} members, expected ${NARC.count}`);
  /** A BG's top-left 256×192, every entry in `palette` when given (Bg_ChangeTilemapRectPalette), else its own. */
  const bg = (m: { chars: number; screen: number }, from: { palette: number; palettes: number }, palette?: number): Image => {
    const screen = readNscr(narc[m.screen]!);
    const entries = palette === undefined ? screen.entries : screen.entries.map((e) => (e & 0x0fff) | (palette << 12));
    const ram = new PaletteRam().load(readNclr(narc[from.palette]!), 0, from.palettes * 32);
    return crop({ width: screen.width, height: screen.height, rgba: renderScreen({ ...screen, entries }, readNcgr(narc[m.chars]!), ram) }, 0, 0, 256, 192);
  };
  const colours = [0, 1, 2, 3];
  sheets.add('scratch/board', [cell(bg(TOP.default, TOP)), ...colours.map((c) => cell(bg(TOP.card, TOP, c + 1)))], { names: ['default', ...colours.map((c) => `card-${c}`)] });
  sheets.add('scratch/card', colours.map((c) => cell(bg(BOTTOM.card, BOTTOM, c + 4))), { names: colours.map((c) => `card-${c}`) });
  sheets.image('scratch/cover', bg(BOTTOM.cover, BOTTOM));
  const backdrop = (member: number) => {
    const [r, g, b] = rgb555(readNclr(narc[member]!).colors[0]!);
    const img = blankImage(8, 8);
    for (let i = 0; i < 64; i++) img.rgba.set([r, g, b, 255], i * 4);
    return cell(img);
  };
  sheets.add('scratch/backdrop', [backdrop(TOP.palette), backdrop(BOTTOM.palette)], { names: ['top', 'bottom'] });
  for (const [name, m] of Object.entries(OBJS)) sheets.obj(`scratch/${name}`, narc, m);
}
