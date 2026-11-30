/**
 * Oak's intro art (pokeheartgold src/oaks_speech.c and oaks_speech_obj.c, /a/1/2/0 `demo/intro/intro`; HeartGold's
 * palettes), as Platinum's ui2d/intro.ts draws Rowan's:
 *
 * - `intro/backdrops`: main BG3 (OakSpeech_SetButtonTutorialScreenLayout) NCGR 0 on palette file 1 (three palettes)
 *   over NSCR 3 (`plain`, layout 0: Oak's), 4 (`menu`, layout 1: the tutorial menu) and 8 (`adventure`, layout 5: the
 *   ADVENTURE INFO box); and `gender`, the touch screen's two frames of the gender choice (sub BG3 NSCR 51 over NCGR
 *   32 on palette file 30, five palettes), drawn here on the one screen.
 * - `intro/people`: the BG1 pictures (OakSpeech_DrawPicOnBgLayer, NSCR 9 on palette 7): Oak (NCGR 10, NCLR 11), Ethan
 *   (12, 16), Lyra (17, 21) and the shrinking pictures (sPlayerPicShrinkGfx: Ethan 22–25, Lyra 26–29), cropped to
 *   their pixels with the screen's (0, 0) as origin.
 * - `intro/marill`: the main screen's OBJ (sprite 5, resdat's resource set 5: NCGR 64, NCLR 63, NCER 65, NANR 66):
 *   Marill, its cry frame and the Poké Ball, with the four animations the intro plays.
 */
import { readNarc, type NitroFs } from '@opensinnoh/nds';
import { crop, type CellImage, type Image } from '../ui2d/compose.ts';
import { PaletteRam, readNclr, readNcgr, readNscr, renderScreen, type Characters, type Screen } from '../ui2d/nitro2d.ts';
import type { Sheets } from '../ui2d/sheets.ts';

const INTRO = { path: '/a/1/2/0', count: 67 };
const W = 256;
const H = 192;
const BACKDROPS: [string, number][] = [
  ['plain', 3],
  ['menu', 4],
  ['adventure', 8],
];
const PICTURES: [string, number, number][] = [
  ['oak', 10, 11],
  ['ethan', 12, 16],
  ['lyra', 17, 21],
  ...[22, 23, 24, 25].map((c, i): [string, number, number] => [`ethan-shrink-${i + 1}`, c, 16]),
  ...[26, 27, 28, 29].map((c, i): [string, number, number] => [`lyra-shrink-${i + 1}`, c, 21]),
];

function cropped(img: Image, name: string): CellImage {
  let [x0, y0, x1, y1] = [W, H, -1, -1];
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++)
      if (img.rgba[(y * img.width + x) * 4 + 3]) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  if (x1 < 0) throw new Error(`${INTRO.path}: the ${name} picture is empty`);
  return { ...crop(img, x0, y0, x1 - x0 + 1, y1 - y0 + 1), originX: -x0, originY: -y0 };
}

const onPalette = (s: Screen, palette: number): Screen => ({ ...s, entries: s.entries.map((e) => (e & 0x0fff) | (palette << 12)) });

export function importHgssIntroArt(fs: NitroFs, sheets: Sheets): void {
  const narc = readNarc(fs.file(INTRO.path));
  if (narc.length !== INTRO.count) throw new Error(`${INTRO.path}: ${narc.length} members, expected ${INTRO.count}`);
  const member = (i: number) => narc[i]!;
  const render = (screen: Screen, chars: Characters, ram: PaletteRam): Image => ({ width: W, height: H, rgba: renderScreen(screen, chars, ram, W, H) });

  // OakSpeech_LoadButtonTutorialGfx: main BG palettes 0–2 from file 1, sub BG palettes 0–4 from file 30 (HeartGold's).
  const main = new PaletteRam().load(readNclr(member(1)), 0, 0x60);
  const sub = new PaletteRam().load(readNclr(member(30)), 0, 0xa0);
  const backdrops = [...BACKDROPS.map(([, s]) => render(readNscr(member(s)), readNcgr(member(0)), main)), render(readNscr(member(51)), readNcgr(member(32)), sub)];
  // The app runs each row's edge colour on past the screen's sides (app ui/rowan-intro.ts): both edges must agree.
  for (const [i, img] of backdrops.entries())
    for (let y = 0; y < H; y++) {
      const [l, r] = [y * W * 4, (y * W + W - 1) * 4];
      for (let k = 0; k < 4; k++) if (img.rgba[l + k] !== img.rgba[r + k] || img.rgba[l + 3] !== 255) throw new Error(`${INTRO.path}: backdrop ${i}'s row ${y} has two edge colours`);
    }
  sheets.add('intro/backdrops', backdrops.map((img) => ({ ...img, originX: 0, originY: 0 })), { names: [...BACKDROPS.map(([n]) => n), 'gender'] });

  const layout = onPalette(readNscr(member(9)), 7);
  const people = PICTURES.map(([name, chr, pal]) => cropped(render(layout, readNcgr(member(chr)), new PaletteRam().load(readNclr(member(pal)), 7 * 32, 32)), name));
  sheets.add('intro/people', people, { names: PICTURES.map(([name]) => name) });

  sheets.obj('intro/marill', narc, { ncgr: 64, nclr: 63, ncer: 65, nanr: 66 });
}
