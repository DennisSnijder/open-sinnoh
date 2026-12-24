/**
 * A berry's tag (ntag_gra.narc, members per res/graphics/berry_tag/berry_tag.order; decomp applications/berry_tag.c):
 * `berry_tag/main`, 256 × 192: tiles.NSCR (BG2, scrolled 8 px down: BerryTag_InitBgs) under dummy.NSCR (BG3, the
 * title's band, in front of it), over colour 0. `textColors`: the title's, TEXT_COLOR(1, 2, 4) on its window's palette 2;
 * `berry_tag/number`: "No." before the berry's number (FontSpecialChars_Init(15, 2, 0) on the text palette).
 */
import { readNarc, type NitroFs } from '@opensinnoh/nds';
import { SPECIAL_CHARS, specialChars } from './bag.ts';
import { blit, crop } from './compose.ts';
import { screenImage } from './menus.ts';
import { readNclr, rgb555 } from './nitro2d.ts';
import type { Sheets } from './sheets.ts';

const TAG = { path: '/graphic/ntag_gra.narc', count: 134, screen: 0, band: 1, tiles: 2, palette: 3, scrollY: 8, title: { palette: 2, fg: 1, shadow: 2 } };

export function importBerryTagArt(fs: NitroFs, sheets: Sheets): void {
  const narc = readNarc(fs.file(TAG.path));
  if (narc.length !== TAG.count) throw new Error(`${TAG.path}: ${narc.length} members, expected ${TAG.count}`);
  const tag = crop(screenImage(narc, TAG.screen, TAG.tiles, TAG.palette, true), 0, TAG.scrollY, 256, 192);
  blit(tag, screenImage(narc, TAG.band, TAG.tiles, TAG.palette, false), 0, 0);
  const colors = readNclr(narc[TAG.palette]!).colors;
  const hex = (i: number) => `#${rgb555(colors[TAG.title.palette * 16 + i]!).map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  sheets.image('berry_tag/main', tag, { textColors: [{ fg: hex(TAG.title.fg), shadow: hex(TAG.title.shadow) }] });
  const text = readNclr(readNarc(fs.file(SPECIAL_CHARS.path))[SPECIAL_CHARS.palette]!).colors;
  sheets.add('berry_tag/number', [specialChars(fs, text[15]!, text[2]!)(SPECIAL_CHARS.no, 2)]);
}
