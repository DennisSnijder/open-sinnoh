/**
 * The mail stationery (decomp applications/mail_viewer.c, /graphic/mail_gra.narc): 12 palettes, 12 character files and 12
 * screens, one of each per stationery, and the writer's interface screen, drawn with the stationery's own characters.
 * - `mail/paper_<ii>`: the stationery as it is read.
 * - `mail/write_<ii>`: the same with the interface's panels blended over it (16/16 of the panels, 4/16 of the paper).
 * - `mail/fields`: the five panels' shapes in white (three lines, CONFIRM, CANCEL), placed by their origins: the glow of
 *   the one selected (the DS animates its palette entry; `FIELD_COLOUR` is the first's).
 * The text's colours are the stationery's: palette row 1 to read, row 3 to write, colours 1 (ink) and 2 (its shadow).
 */
import { readNarc } from '@opensinnoh/nds';
import { blankImage, crop, type CellImage, type Image } from './compose.ts';
import { PaletteRam, readNclr, readNcgr, readNscr, renderScreen, rgb555 } from './nitro2d.ts';
import type { Sheets } from './sheets.ts';

export const MAIL_PATH = '/graphic/mail_gra.narc';
const KINDS = 12;
const INTERFACE = 36;
const WIDTH = 256;
const HEIGHT = 192;
const FIELD_COLOUR = 34;
const FIELDS = 5;

const css = (color: number): string => `#${rgb555(color).map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/** Each stationery's text colours, reading and writing; the art goes into `sheets`. */
export function importMailArt(file: Uint8Array, sheets: Sheets): { ink: [string, string]; writeInk: [string, string] }[] {
  const narc = readNarc(file);
  if (narc.length !== INTERFACE + 1) throw new Error(`${MAIL_PATH}: ${narc.length} members, expected ${INTERFACE + 1}`);
  const panels = readNscr(narc[INTERFACE]!);
  const papers = Array.from({ length: KINDS }, (_, i) => {
    const palette = readNclr(narc[i]!);
    const ram = new PaletteRam().load(palette);
    const chars = readNcgr(narc[KINDS + i]!);
    const paper: Image = { width: WIDTH, height: HEIGHT, rgba: renderScreen(readNscr(narc[2 * KINDS + i]!), chars, ram, WIDTH, HEIGHT) };
    const over = renderScreen(panels, chars, ram, WIDTH, HEIGHT);
    const write: Image = { width: WIDTH, height: HEIGHT, rgba: paper.rgba.slice() };
    for (let p = 0; p < over.length; p += 4) if (over[p + 3]) for (let c = p; c < p + 3; c++) write.rgba[c] = Math.min(255, over[c]! + (paper.rgba[c]! >> 2));
    const text = (row: number): [string, string] => [css(palette.colors[row * 16 + 1]!), css(palette.colors[row * 16 + 2]!)];
    return { chars, paper, write, colours: { ink: text(1), writeInk: text(3) } };
  });
  // The panels' shapes: only the pixels of one palette entry are coloured, the rest of the row is black.
  const fields = Array.from({ length: FIELDS }, (_, i): CellImage => {
    const ram = new PaletteRam();
    ram.colors[FIELD_COLOUR + i] = 0x7fff;
    const drawn = renderScreen(panels, papers[0]!.chars, ram, WIDTH, HEIGHT);
    const mask = blankImage(WIDTH, HEIGHT);
    let [x0, y0, x1, y1] = [WIDTH, HEIGHT, 0, 0];
    for (let y = 0; y < HEIGHT; y++)
      for (let x = 0; x < WIDTH; x++) {
        const p = (y * WIDTH + x) * 4;
        if (!drawn[p]) continue;
        mask.rgba.set([255, 255, 255, 255], p);
        [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x + 1), Math.max(y1, y + 1)];
      }
    if (x1 <= x0) throw new Error(`${MAIL_PATH}: the interface has no panel ${i}`);
    return { ...crop(mask, x0, y0, x1 - x0, y1 - y0), originX: -x0, originY: -y0 };
  });
  papers.forEach(({ paper, write }, i) => {
    const row = String(i).padStart(2, '0');
    sheets.image(`mail/paper_${row}`, paper);
    sheets.image(`mail/write_${row}`, write);
  });
  sheets.add('mail/fields', fields);
  return papers.map((p) => p.colours);
}
