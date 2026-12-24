/**
 * Easy Chat's art (decomp applications/easy_chat, /graphic/pmsi.narc), as its screen shows it:
 * - `easy_chat/top_<i>`: the panel the blanks are on (BG0), in the word picker's palette (0) and the five kinds of sentence
 *   (ov20_021D2EA4.c ov20_021D30F8);
 * - `easy_chat/page` and `page_open`: the page (BG3) with CONFIRM's and CANCEL's plates, and as it is scrolled under the
 *   lists (ov20_021D3864.c);
 * - `easy_chat/groups` and `letters`: the lists' plates (BG1, categories.c), from `LIST_ROW` down;
 * - `easy_chat/cursors`: the cursors and arrows, by their animations;
 * - `easy_chat/mode_button`: GROUP MODE's and ABC MODE's button on the touch screen, up, going in (two) and in, and `easy_chat/touch`,
 *   what they are on (ov20_021D4728.c);
 * - `easy_chat/ink`: 1×1 swatches whose `textColors` are the page's `text`, a `word` in its blank, a `closed` group and the
 *   mode `button`'s.
 */
import { readNarc, type NitroFs } from '@opensinnoh/nds';
import { blankImage, crop, type Image } from './compose.ts';
import { PaletteRam, readNclr, readNcgr, readNscr, renderScreen, rgb555 } from './nitro2d.ts';
import type { Sheets } from './sheets.ts';

const PMSI = { path: '/graphic/pmsi.narc', count: 26 };
const WIDTH = 256;
const HEIGHT = 192;
const TOP = { rows: 48, palettes: 6 };
/** BG3's scroll under the open lists. */
const PAGE_SCROLL = 64;
/** The lists' map: its first row with a plate, and its scroll in each mode (GROUP_MODE_BG_X_OFFSET, ABC_MODE_BG_X_OFFSET). */
const LIST_ROW = 64;
const LISTS = { groups: -4, letters: 252 };
/** The lists' text is in palette 11. */
const LIST_TEXT = 11 * 16;
/** The mode button's maps, as it goes in (ABC MODE's own, 16–19, look the same). */
const BUTTON = [12, 13, 14, 15];

const css = (color: number): string => `#${rgb555(color).map((v) => v.toString(16).padStart(2, '0')).join('')}`;
/** A text's two colours of a palette row. */
const ink = (colors: Uint16Array, fg: number, shadow: number) => ({ fg: css(colors[fg]!), shadow: css(colors[shadow]!) });

export function importEasyChatArt(fs: NitroFs, sheets: Sheets): void {
  const z = readNarc(fs.file(PMSI.path));
  if (z.length !== PMSI.count) throw new Error(`${PMSI.path}: ${z.length} members, expected ${PMSI.count}`);
  const palette = readNclr(z[6]!, { compressed: true });
  const ram = new PaletteRam().load(palette);
  const map = (nscr: number, ncgr: number, colors: PaletteRam): Image => {
    const s = readNscr(z[nscr]!);
    return { width: s.width, height: s.height, rgba: renderScreen(s, readNcgr(z[ncgr]!), colors) };
  };
  for (let i = 0; i < TOP.palettes; i++) {
    const own = new PaletteRam().load(palette).load({ ...palette, colors: palette.colors.subarray(i * 16, (i + 1) * 16) });
    sheets.image(`easy_chat/top_${i}`, crop(map(0, 1, own), 0, 0, WIDTH, TOP.rows));
  }
  const page = map(4, 5, ram);
  sheets.image('easy_chat/page', crop(page, 0, 0, WIDTH, HEIGHT));
  sheets.image('easy_chat/page_open', crop(page, 0, PAGE_SCROLL, WIDTH, HEIGHT));
  const lists = map(2, 3, ram);
  for (const [name, scroll] of Object.entries(LISTS)) {
    const out = blankImage(WIDTH, HEIGHT - LIST_ROW);
    for (let y = 0; y < out.height; y++)
      for (let x = 0; x < WIDTH; x++) {
        const from = ((y + LIST_ROW) * lists.width + ((x + scroll) & (lists.width - 1))) * 4;
        out.rgba.set(lists.rgba.subarray(from, from + 4), (y * WIDTH + x) * 4);
      }
    sheets.image(`easy_chat/${name}`, out);
  }
  sheets.obj('easy_chat/cursors', z, { ncer: 7, nanr: 8, ncgr: 9, nclr: 10 });
  const touch = readNclr(z[21]!);
  const touchRam = new PaletteRam().load(touch);
  sheets.image('easy_chat/touch', crop(map(11, 20, touchRam), 0, 0, WIDTH, HEIGHT));
  sheets.add('easy_chat/mode_button', BUTTON.map((nscr) => ({ ...map(nscr, 20, touchRam), originX: 0, originY: 0 })));
  const inks = { text: ink(ram.colors, LIST_TEXT + 1, LIST_TEXT + 2), word: ink(ram.colors, 5, 6), closed: ink(ram.colors, LIST_TEXT + 3, LIST_TEXT + 4), button: ink(touch.colors, 1, 2) };
  sheets.add('easy_chat/ink', Object.keys(inks).map(() => ({ ...blankImage(1, 1), originX: 0, originY: 0 })), { names: Object.keys(inks), textColors: Object.values(inks) });
}
