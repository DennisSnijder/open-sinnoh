/**
 * HeartGold's map of Johto and Kanto, the Pokégear's and Fly's (overlay 101, art /a/1/4/4 `pgmap_gra`), as
 * `GameTables.regionMap`: the pictures, and its two tables with the rows of the zones this import has.
 *
 * The pictures (`region_map/*`), in the colours Fly's map has (overlay_101_021EDCE0.c FlyMap_LoadBGGraphics):
 * - `map`, 64×64 tiles: the region in its first 47×20, and the pieces copied over it: the land that is not open yet
 *   (the 6×20 from column 48), towns not seen yet, and the lit shapes of the place under the cursor;
 * - `plans`, the towns' plans, 7×7 tiles each, four in a row;
 * - `frame` and `panel`, what stands around the map and behind the texts below it;
 * - `marks`: the cursor, the player's head, the dot of a fly point, the wandering Pokémon.
 */
import type { RegionMap } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { readNarc } from '@opensinnoh/nds';
import { PaletteRam, readNcgr, readNclr, readNscr, renderScreen, type Screen } from '../ui2d/nitro2d.ts';
import type { Sheets } from '../ui2d/sheets.ts';
import type { HgssCode } from './layout.ts';

const ART = { path: '/a/1/4/4', count: 70 };
const OVERLAY = 101;
export const REGION_MAP_TABLES = {
  /** sLocationSpecs: {u16 map, u8 x, u8 y, u4 width, height, x and y offset, u8 text, u8 plan, 4 unused, u8 lit piece x, y, width, height} × 100. */
  places: { where: OVERLAY, at: 0x021f7372, size: 100 * 16, sha1: '6a9ade0f24535e8eeaa5594e14e4ebd9fdf294cf' },
  /** gMapFlypointParams: {u16 map, u16 map flown to, u8 fly point, u8, u8 x, y, u8 piece x, y, u4 width, height, piece width, height, x, y, 1 unused} × 27. */
  flyPoints: { where: OVERLAY, at: 0x021f79b4, size: 27 * 14, sha1: 'aea1b23ac14e0f087bf7f4beb70bf7723b7766e9' },
} as const;
/** How far the overlay's tables are from their US places in the other languages. */
const MOVED: Readonly<Partial<Record<HgssCode['language'], number>>> = { de: 12, es: 12, it: 8 };
/** The map's words (msg_0273). */
const TEXT_BANK = 273;
/** Fly points start two rows below their row in the picture (ov101_021EA4D0). */
const FLY_POINT_ROW = 2;
/** A fly point without a piece that hides it. */
const ALWAYS_SHOWN = 0xff;
/** FLAG_SYS_FLYPOINT_PALLET, the first. */
const FIRST_FLAG = 0x9b0;
/** sSpawnMaps' rows (HGSS_TABLES.spawns): where Fly lands. */
const SPAWN = { size: 18, zone: 6, x: 8, z: 10 };

export interface RegionMapContext {
  code: HgssCode;
  sheets: Sheets;
  /** The spawns table. */
  spawns: Uint8Array;
  /** A zone by its number; null for one the import leaves out. */
  zone(n: number): Id | null;
  text(bank: number, n: number): Id;
  flag(n: number): Id;
}

/** A map wider than 32 tiles stored row by row, in the hardware's blocks that `renderScreen` reads. */
function inBlocks(s: Screen): Screen {
  const columns = s.width / 8;
  const entries = new Uint16Array(s.entries.length);
  s.entries.forEach((e, i) => {
    const [x, y] = [i % columns, Math.trunc(i / columns)];
    entries[((x >> 5) + (y >> 5) * (columns >> 5)) * 1024 + (y & 31) * 32 + (x & 31)] = e;
  });
  return { ...s, entries };
}

export async function importHgssRegionMap(ctx: RegionMapContext): Promise<RegionMap> {
  const { code, sheets } = ctx;
  const narc = readNarc(code.fs.file(ART.path));
  if (narc.length !== ART.count) throw new Error(`${ART.path}: ${narc.length} members, expected ${ART.count}`);
  const image = (name: string, chars: number, screen: number, palette: number): Id => {
    const s = readNscr(narc[screen]!);
    const rgba = renderScreen(s.width > 256 ? inBlocks(s) : s, readNcgr(narc[chars]!), new PaletteRam().load(readNclr(narc[palette]!)));
    return sheets.image(`region_map/${name}`, { width: s.width, height: s.height, rgba });
  };
  const table = async (key: keyof typeof REGION_MAP_TABLES): Promise<DataView> => {
    const bytes = await code.table(REGION_MAP_TABLES[key], `region map ${key}`, MOVED[code.language] ?? 0);
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  };

  const landings = new Map<number, { x: number; z: number }>();
  const spawns = new DataView(ctx.spawns.buffer, ctx.spawns.byteOffset, ctx.spawns.byteLength);
  for (let o = 0; o < spawns.byteLength; o += SPAWN.size) landings.set(spawns.getUint16(o + SPAWN.zone, true), { x: spawns.getUint16(o + SPAWN.x, true), z: spawns.getUint16(o + SPAWN.z, true) });

  const nibbles = (byte: number): [low: number, high: number] => [byte & 15, byte >> 4];
  const places: RegionMap['places'] = [];
  const spec = await table('places');
  for (let o = 0; o < spec.byteLength; o += 16) {
    const zone = ctx.zone(spec.getUint16(o, true));
    if (!zone) continue;
    const [width, height] = nibbles(spec.getUint8(o + 4));
    const plan = spec.getUint8(o + 7);
    const [x, y, w, h] = [12, 13, 14, 15].map((b) => spec.getUint8(o + b)) as [number, number, number, number];
    places.push({
      zone,
      x: spec.getUint8(o + 2),
      y: spec.getUint8(o + 3),
      width,
      height,
      offset: nibbles(spec.getUint8(o + 5)),
      text: ctx.text(TEXT_BANK, spec.getUint8(o + 6)),
      ...(plan ? { plan: plan - 1 } : {}),
      ...(w ? { lit: { x, y, width: w, height: h } } : {}),
    });
  }

  const flyPoints: RegionMap['flyPoints'] = [];
  const params = await table('flyPoints');
  for (let o = 0; o < params.byteLength; o += 14) {
    const to = params.getUint16(o + 2, true);
    const [zone, landing] = [ctx.zone(params.getUint16(o, true)), ctx.zone(to)];
    if (!zone || !landing) continue;
    const at = landings.get(to);
    if (!at) throw new Error(`region map: ${landing} has no place Fly lands at`);
    const [width, height] = nibbles(params.getUint8(o + 10));
    const [w, h] = nibbles(params.getUint8(o + 11));
    const [left, up] = nibbles(params.getUint8(o + 12));
    const [x, y] = [params.getUint8(o + 6), params.getUint8(o + 7) + FLY_POINT_ROW];
    flyPoints.push({
      zone,
      flag: ctx.flag(FIRST_FLAG + params.getUint8(o + 4)),
      lands: { zone: landing, ...at },
      x,
      y,
      width,
      height,
      ...(params.getUint8(o + 5) === ALWAYS_SHOWN ? {} : { hidden: { x: params.getUint8(o + 8), y: params.getUint8(o + 9), width: w, height: h, at: [x - left, y - up] as [number, number] } }),
    });
  }

  return {
    map: image('map', 10, 11, 63),
    plans: image('plans', 12, 13, 62),
    frame: image('frame', 66, 67, 63),
    panel: image('panel', 68, 69, 62),
    marks: sheets.obj('region_map/marks', narc, { ncgr: 1, ncer: 2, nanr: 3, nclr: 0 }),
    places,
    flyPoints,
  };
}
