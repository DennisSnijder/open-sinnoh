/**
 * Original art for the battle touch card (designed here): the type icons (`battle/type_icons`, a 32×16 cell per type
 * and per move category, named as the card looks them up) and the nine-slice buttons (`battle/buttons/<name>`) at the
 * sizes the importer cuts Platinum's: the command menu, CANCEL, YES/NO, a move button per type and the empty one, and
 * the doubles target screen. Flat rounded panels with a darker rim and a light top edge.
 */
import { GLYPHS } from './font.ts';
import { Pixels, type Rgb } from './choose-starter.ts';

/** Type colours by lower-case name; categories too. Unknown types get grey. */
const COLOURS: Record<string, Rgb> = {
  normal: [168, 164, 140],
  fire: [232, 112, 64],
  water: [88, 136, 224],
  grass: [104, 184, 88],
  flying: [150, 160, 236],
  ground: [208, 172, 96],
  physical: [216, 96, 72],
  special: [96, 120, 208],
  status: [160, 160, 168],
};
/** Short labels where the name is wider than the icon. */
const LABELS: Record<string, string> = { normal: 'NORM', flying: 'FLY', ground: 'GRND', physical: 'PHYS', special: 'SPEC', status: 'STAT' };
const shade = (c: Rgb, k: number): Rgb => c.map((v) => Math.max(0, Math.min(255, Math.round(v * k)))) as Rgb;

/** A rounded panel filling w×h: a dark rim, the fill, a light band along the top. */
function panel(p: Pixels, x0: number, y0: number, w: number, h: number, fill: Rgb, r = 4): void {
  const inside = (x: number, y: number, inset: number) => {
    const rr = Math.max(0, r - inset);
    const cx = Math.min(Math.max(x, x0 + inset + rr), x0 + w - 1 - inset - rr);
    const cy = Math.min(Math.max(y, y0 + inset + rr), y0 + h - 1 - inset - rr);
    return x >= x0 + inset && x < x0 + w - inset && y >= y0 + inset && y < y0 + h - inset && (x - cx) ** 2 + (y - cy) ** 2 <= rr * rr + 0.5;
  };
  for (let y = y0; y < y0 + h; y++)
    for (let x = x0; x < x0 + w; x++) {
      if (!inside(x, y, 0)) continue;
      if (!inside(x, y, 2)) p.set(x, y, shade(fill, 0.55));
      else if (y < y0 + 2 + Math.max(2, Math.round(h / 8))) p.set(x, y, shade(fill, 1.25));
      else p.set(x, y, fill);
    }
}

/** Upper-case text in the fixture font's glyphs, centred in the cell, white with a dark shadow. */
function text(p: Pixels, s: string, x0: number, y0: number, w: number, h: number, fill: Rgb): void {
  let word = s.toUpperCase();
  const short = LABELS[s];
  if (short) word = short;
  const width = (t: string) => [...t].reduce((n, ch) => n + GLYPHS[ch]!.split('|')[0]!.length + 1, -1);
  while (width(word) > w - 2) word = word.slice(0, -1);
  let x = x0 + Math.floor((w - width(word)) / 2);
  const y = y0 + Math.floor((h - 7) / 2);
  for (const ch of word) {
    const rows = GLYPHS[ch]!.split('|');
    rows.forEach((row, dy) => [...row].forEach((c, dx) => c === '#' && (p.set(x + dx + 1, y + dy + 1, shade(fill, 0.45)), p.set(x + dx, y + dy, [255, 255, 255]))));
    x += rows[0]!.length + 1;
  }
}

export interface CardSheet {
  /** `battle/type_icons`, `battle/buttons/<name>` (the record id is `<ns>:ui2d/<path>`). */
  path: string;
  cells: { x: number; y: number; w: number; h: number; ox: number; oy: number }[];
  names?: string[];
  nineSlice?: [number, number, number, number];
}

/** The card's sheets for these type names (lower case, as `TYPE_FIRE` → `fire`) and their PNGs, by pack path. */
export function battleCardArt(types: string[]): { files: Record<string, Buffer>; sheets: CardSheet[] } {
  const files: Record<string, Buffer> = {};
  const sheets: CardSheet[] = [];
  const names = [...types, 'physical', 'special', 'status'];
  const icons = new Pixels(32, 16 * names.length);
  names.forEach((n, i) => {
    const c = COLOURS[n] ?? [150, 150, 150];
    panel(icons, 0, i * 16, 32, 16, c, 3);
    text(icons, n, 0, i * 16, 32, 16, c);
  });
  files['ui2d/battle/type_icons.png'] = icons.png();
  sheets.push({ path: 'battle/type_icons', cells: names.map((_, i) => ({ x: 0, y: i * 16, w: 32, h: 16, ox: 0, oy: 0 })), names });

  const button = (name: string, w: number, h: number, fill: Rgb, nineSlice: [number, number, number, number]) => {
    const p = new Pixels(w, h);
    panel(p, 0, 0, w, h, fill, 6);
    files[`ui2d/battle/buttons/${name}.png`] = p.png();
    sheets.push({ path: `battle/buttons/${name}`, cells: [{ x: 0, y: 0, w, h, ox: 0, oy: 0 }], nineSlice });
  };
  button('fight', 216, 93, [224, 96, 80], [19, 10, 19, 4]);
  button('bag', 78, 47, [232, 176, 72], [11, 10, 11, 4]);
  button('pokemon', 78, 47, [96, 176, 96], [11, 10, 11, 4]);
  button('run', 78, 40, [96, 136, 216], [11, 10, 11, 4]);
  button('cancel', 238, 40, [140, 140, 156], [11, 10, 11, 4]);
  button('yes', 248, 61, [96, 176, 96], [19, 10, 19, 4]);
  button('no', 248, 61, [224, 96, 80], [19, 10, 19, 4]);
  // Move buttons: a cream face in a rim of the type's colour.
  for (const type of [...types, 'empty']) {
    const p = new Pixels(124, 55);
    const c = type === 'empty' ? ([170, 170, 176] as Rgb) : (COLOURS[type] ?? [150, 150, 150]);
    panel(p, 0, 0, 124, 55, c, 7);
    if (type !== 'empty') panel(p, 6, 6, 112, 43, [248, 244, 228], 5);
    files[`ui2d/battle/buttons/move_${type}.png`] = p.png();
    sheets.push({ path: `battle/buttons/move_${type}`, cells: [{ x: 0, y: 0, w: 124, h: 55, ox: 0, oy: 0 }], nineSlice: [15, 14, 15, 15] });
  }
  // The doubles target screen: allies' buttons (0, 2) and foes' (1, 3), and their empty slots.
  for (const [b, h] of [[0, 56], [1, 72], [2, 56], [3, 72]] as const) {
    button(`target_${b}`, 120, h, b % 2 ? [224, 120, 104] : [104, 152, 224], [16, 10, 16, 8]);
    button(`target_${b}_empty`, 120, h, [176, 176, 184], [16, 10, 16, 8]);
  }
  const link = new Pixels(8, 8);
  link.rect(0, 2, 8, 4, [248, 220, 120]);
  files['ui2d/battle/buttons/target_link.png'] = link.png();
  sheets.push({ path: 'battle/buttons/target_link', cells: [{ x: 0, y: 0, w: 8, h: 8, ox: 0, oy: 0 }] });
  return { files, sheets };
}
