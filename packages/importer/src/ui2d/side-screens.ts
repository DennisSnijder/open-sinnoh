/**
 * The move relearner's screen and the trade scene's 2D art.
 *
 * - The move reminder (decomp applications/move_reminder.c, /graphic/waza_oshie_gra.narc): BG2's battle-moves page
 *   (NCGR 10 over NSCR 11, NCLR 12; the 512×256 map's left 256×192), the move selector (NCGR 2, NCER 1, NANR 0, NCLR
 *   9 palette 0) and the list's scroll arrows (NCGR 8, NCER 7, NANR 6). Sheets `move_reminder/background`,
 *   `move_reminder/selector`, `move_reminder/arrows`.
 * - The trade scene (decomp cutscenes/trade_sequence, /graphic/demo_trade.narc): the sky the balls cross (NCGR 16, NSCR
 *   15, NCLR 17 at 0x00/0x20/0x40 by time of day), the DS's upper screen and its lower one (the 256×512 map from row 256);
 *   the wormhole (NCGR 19, NSCR 18, NCLR 20); the DS and the beam of light over it (affine maps 0, sending, and 1,
 *   receiving, over NCGR 2, NCLR 3 with a time's 32 colours in its second and third palettes; the scene shows only
 *   their left 256 px); the rings of light under them (NSCR 4, NCGR 5: the DS lights one palette colour at a time, so a
 *   white picture a colour); the light's streaks (NCGR 13, NCER 11, NANR 12, NCLR 14); the ball's light and sparkles (NCGR
 *   9, NCER 7, NANR 8, NCLR 10); the 3D ball (BMD0 27). Sheets `trade/{sky_<time>,wormhole,tube_<time>,rings,beams,ball}`,
 *   model `MODEL_TRADE_BALL`. The send and receive phases' BG2 (NCGR 22: one black tile) is the canvas's black.
 */
import type { Model } from '@opensinnoh/contracts';
import { asId } from '@opensinnoh/core';
import { modelToGltf, readModels, readTex0 } from '@opensinnoh/g3d';
import { readNarc, type NitroFs } from '@opensinnoh/nds';
import { blankImage, crop, type CellImage, type Image } from './compose.ts';
import { PaletteRam, readNclr, readNcgr, readNscr, renderScreen, rgb555, unpack } from './nitro2d.ts';
import type { Sheets } from './sheets.ts';

const WAZA = { path: '/graphic/waza_oshie_gra.narc', count: 13 };
const TRADE = { path: '/graphic/demo_trade.narc', count: 28 };
const DS_WIDTH = 256;
const DS_HEIGHT = 192;
export const TRADE_TIMES = ['day', 'evening', 'night'] as const;
/** The ball phases' palette offsets (day, evening, night). */
const SKY_PALETTE = [0x00, 0x20, 0x40];
/** tube_phase.c sPaletteOffsets: the beam's colours by time, 0x40 bytes to 0x20. */
const TUBE_PALETTE = [0x20, 0x60, 0xa0];
/** The affine maps: 128×128 characters, one byte each. */
const TUBE_MAP = 128;
/** The rings' colours the DS lights (PaletteShimmerEffect: 1–15). */
const RING_COLOURS = 15;

function narcOf(fs: NitroFs, n: { path: string; count: number }): Uint8Array[] {
  const narc = readNarc(fs.file(n.path));
  if (narc.length !== n.count) throw new Error(`${n.path}: ${narc.length} members, expected ${n.count}`);
  return narc;
}

/** One BG layer (`scr` over `chr`) with the palette RAM given, a DS screen of it from row `y`. */
function layer(narc: Uint8Array[], chr: number, scr: number, ram: PaletteRam, y = 0): Image {
  const screen = readNscr(narc[scr]!);
  const rgba = renderScreen(screen, readNcgr(narc[chr]!), ram);
  return crop({ width: screen.width, height: screen.height, rgba }, 0, y, DS_WIDTH, DS_HEIGHT);
}

const cellOf = (img: Image): CellImage => ({ ...img, originX: 0, originY: 0 });

/** Fills the transparent pixels with palette RAM colour 0 (the backdrop). */
function backdrop(img: Image, ram: PaletteRam): Image {
  const [r, g, b] = rgb555(ram.colors[0]!);
  for (let p = 3; p < img.rgba.length; p += 4) if (!img.rgba[p]) img.rgba.set([r, g, b, 255], p - 3);
  return img;
}

export function importMoveReminderArt(fs: NitroFs, sheets: Sheets): void {
  const narc = narcOf(fs, WAZA);
  const ram = new PaletteRam().load(readNclr(narc[12]!));
  sheets.image('move_reminder/background', backdrop(layer(narc, 10, 11, ram), ram));
  sheets.obj('move_reminder/selector', narc, { ncgr: 2, nclr: 9, ncer: 1, nanr: 0 });
  sheets.obj('move_reminder/arrows', narc, { ncgr: 8, nclr: 9, ncer: 7, nanr: 6 });
}

export function importTradeArt(fs: NitroFs, sheets: Sheets): void {
  const narc = narcOf(fs, TRADE);
  const pal = (i: number) => readNclr(narc[i]!);
  TRADE_TIMES.forEach((time, k) => {
    const sky = pal(17);
    const skyRam = new PaletteRam();
    skyRam.colors.set(sky.colors.subarray(SKY_PALETTE[k]! / 2, SKY_PALETTE[k]! / 2 + 0x10), 0);
    sheets.add(`trade/sky_${time}`, [0, 256].map((y) => cellOf(backdrop(layer(narc, 16, 15, skyRam, y), skyRam))));
    const tube = pal(3).colors;
    const from = TUBE_PALETTE[k]! / 2;
    const tubeRam = new PaletteRam();
    tubeRam.colors.set(tube.subarray(0, 0x10));
    tubeRam.colors.set(tube.subarray(from, from + 0x20), 0x10);
    sheets.add(`trade/tube_${time}`, [0, 1].map((map) => cellOf(affineMap(narc[map]!, narc[2]!, tubeRam))));
  });
  sheets.add('trade/rings', rings(narc));
  {
    const ram = new PaletteRam().load(pal(20), 0, 0x20);
    sheets.image('trade/wormhole', backdrop(layer(narc, 19, 18, ram), ram));
  }
  sheets.obj('trade/ball', narc, { ncgr: 9, nclr: 10, ncer: 7, nanr: 8 });
  sheets.obj('trade/beams', narc, { ncgr: 13, nclr: 14, ncer: 11, nanr: 12 });
}

/** The left 256 px of a 1024×1024 affine map (an NSCR whose entries are bytes), 8bpp; colour 0 stays clear. */
function affineMap(scr: Uint8Array, chr: Uint8Array, ram: PaletteRam): Image {
  const file = unpack(scr);
  const map = file.subarray(file.length - TUBE_MAP * TUBE_MAP);
  const { tiles } = readNcgr(chr);
  const img = blankImage(DS_WIDTH, TUBE_MAP * 8);
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) {
      const c = tiles[map[(y >> 3) * TUBE_MAP + (x >> 3)]!]![(y & 7) * 8 + (x & 7)]!;
      if (c) img.rgba.set([...rgb555(ram.colors[c]!), 255], (y * img.width + x) * 4);
    }
  return img;
}

/** Cell n: where the rings' map has colour n, in white (cell 0, the clear colour, is empty). */
function rings(narc: Uint8Array[]): CellImage[] {
  const screen = readNscr(narc[4]!);
  const chars = readNcgr(narc[5]!);
  return Array.from({ length: RING_COLOURS + 1 }, (_, n) => {
    const ram = new PaletteRam();
    ram.colors[n] = 0x7fff;
    const rgba = renderScreen(screen, chars, ram);
    // Every other colour comes out black.
    for (let p = 0; p < rgba.length; p += 4) if (!rgba[p]) rgba[p + 3] = 0;
    return n ? cellOf({ width: screen.width, height: screen.height, rgba }) : { width: 0, height: 0, rgba: new Uint8Array(0), originX: 0, originY: 0 };
  });
}

/** The trade scene's Poké Ball (its texture in the model file). */
export function importTradeBall(fs: NitroFs): { model: Model; assets: Map<string, Uint8Array> } {
  const file = narcOf(fs, TRADE)[27]!;
  const [model, ...more] = readModels(file);
  const tex = readTex0(file);
  if (!model || more.length || !tex) throw new Error(`${TRADE.path}: member 27 is not one model with its own textures`);
  const { gltf, images, warnings } = modelToGltf(model, { embed: tex, animations: [] });
  if (warnings.length) throw new Error(`trade ball: ${warnings.join('; ')}`);
  const assets = new Map<string, Uint8Array>([['trade/ball/ball.gltf', new TextEncoder().encode(JSON.stringify(gltf))]]);
  for (const [name, png] of images) assets.set(`trade/ball/${name}`, png);
  return { model: { id: asId('platinum:MODEL_TRADE_BALL'), gltf: asId('platinum:trade/ball/ball.gltf') }, assets };
}
