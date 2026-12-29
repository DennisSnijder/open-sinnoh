/**
 * Stand-ins for the ROM's menu art on the fixture pack: our own patterned picture, cut into sheets of the shapes the importer
 * writes (`start_menu/*`, `bag/*`, `windows/*`, `shop/panel`), so the menus draw as they do with the game's art, its icons, highlights
 * and window frames, where there is no ROM.
 */
import type { Page } from '@playwright/test';
import type { Ui2dSheet } from '@opensinnoh/contracts';
import { encodePng } from '../../tools/fixtures/png.ts';

const SIDE = 512;

/** Every 8 × 8 block another colour, with a clear corner: a cell drawn from the wrong place, or not at all, shows. */
function atlas(tint: number): Buffer {
  const px = new Uint8Array(SIDE * SIDE * 4);
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      const i = (y * SIDE + x) * 4;
      const [bx, by] = [x >> 3, y >> 3];
      px[i] = (bx * 37 + tint) & 255;
      px[i + 1] = (by * 53 + tint * 3) & 255;
      px[i + 2] = (bx * 11 + by * 29) & 255;
      px[i + 3] = (x & 7) + (y & 7) < 3 ? 0 : 255;
    }
  return encodePng(SIDE, SIDE, px);
}

type Sheet = Omit<Ui2dSheet, 'id' | 'atlas'> & { tint?: number };

const grid = (n: number, w: number, h: number, ox = 0, oy = 0) => Array.from({ length: n }, (_, i) => ({ x: (i * w) % (SIDE - (SIDE % w)), y: Math.floor((i * w) / (SIDE - (SIDE % w))) * h, w, h, ox, oy }));
const still = (cell: number) => ({ mode: 'forward' as const, loopStart: 0, frames: [{ cell, ticks: 1 }] });
const wiggle = (cell: number) => ({ mode: 'loop' as const, loopStart: 0, frames: [0, 0.03, 0, -0.03].map((rotation) => ({ cell, ticks: 4, rotation })) });
/** Each start menu option's three animations: none, swell, wiggle. */
const icons = { cells: grid(10, 32, 32, 16, 16), animations: Array.from({ length: 10 }, (_, i) => [still(i), still(i), wiggle(i)]).flat() };
const frame = { cells: [{ x: 0, y: 0, w: 24, h: 24, ox: 0, oy: 0 }], nineSlice: [8, 8, 8, 8] as [number, number, number, number] };

export const MENU_SHEETS: Record<string, Sheet> = {
  'start_menu/icons': icons,
  'start_menu/icons_gray': { ...icons, tint: 90 },
  'start_menu/cursor': { cells: grid(1, 96, 32, 48, 16), tint: 40 },
  'windows/standard_field': { ...frame, tint: 20 },
  'windows/message_box_00': { ...frame, tint: 60 },
  'bag/screen': { cells: grid(1, 256, 192), tint: 120 },
  'bag/bag_male': { cells: grid(8, 64, 64, 32, 32), animations: Array.from({ length: 8 }, (_, i) => still(i)) },
  'bag/arrows': { cells: grid(2, 16, 16, 8, 8), animations: [still(0), still(1)] },
  'bag/pocket_highlight': { cells: grid(1, 16, 16, 8, 8) },
  'bag/item_highlight': { cells: grid(1, 152, 32, 72, 16), tint: 200 },
  'bag/moving_bar': { cells: grid(1, 136, 8, 68, 4), tint: 10 },
  'bag/pocket_icons': { cells: grid(16, 10, 10) },
  'bag/entry_icons': { cells: [{ x: 0, y: 0, w: 40, h: 16, ox: 0, oy: 0 }, { x: 40, y: 0, w: 24, h: 16, ox: 0, oy: 0 }], names: ['registered', 'hm'] },
  'bag/numbers': { cells: [...grid(10, 8, 8), { x: 80, y: 0, w: 16, h: 8, ox: 0, oy: 0 }, { x: 96, y: 0, w: 8, h: 8, ox: 0, oy: 0 }, { x: 104, y: 0, w: 16, h: 8, ox: 0, oy: 0 }], names: [...'0123456789', 'no', 'slash', 'lv'] },
  'items/return': { cells: grid(1, 32, 32, 16, 16), tint: 33 },
  'shop/panel': { cells: grid(1, 256, 192), tint: 150 },
};

/** Gives the game on the page the stand-ins. Before the menu is opened; a new game (`reset`) starts without them. */
export async function menuArt(page: Page): Promise<void> {
  await page.route(/menu-art-\d+\.png/, (route) => route.fulfill({ contentType: 'image/png', body: atlas(Number(/menu-art-(\d+)/.exec(route.request().url())![1])) }));
  await page.evaluate((sheets) => {
    const ui2d = window.openSinnohApp!.game.registries.ui2d as Map<string, unknown>;
    for (const [path, { tint = 0, ...sheet }] of Object.entries(sheets)) ui2d.set(`fixture:ui2d/${path}`, { id: `fixture:ui2d/${path}`, atlas: `fixture:ui2d/menu-art-${tint}.png`, ...sheet });
  }, MENU_SHEETS);
}
