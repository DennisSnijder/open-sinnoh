/**
 * The Town Map's fly mode data (decomp applications/town_map, src/spawn_locations.c) and the fly destinations, read
 * from the ROM: sFlyLocations (overlay 80), sTownMapFlyLocationUnlockFlags and sSpawnLocations (arm9), and
 * /data/tmap_block.dat (u32 count, then per block 12 u16: x, z, signpost type, signpost member, area and landmark
 * description texts and their positions, hidden-location bits, its row of tmap_flags.dat). /data/tmap_flags.dat (u32
 * count, then per row 4 u8): the area description's check and flag, the landmark's. The art is ui2d/town-map.ts and
 * ui2d/signposts.ts.
 */
import type { NewGame, TownMap } from '@opensinnoh/contracts';
import { asId, type Id } from '@opensinnoh/core';
import { Reader, type NitroFs } from '@opensinnoh/nds';
import type { TownMapArt } from './ui2d/town-map.ts';

/** Decomp enum TownMapSpecialFlyLocation: REGULAR, PAL_PARK, VICTORY_ROAD, POKEMON_LEAGUE; the cell each special one is picked on (TownMap_GetFlyLocationAtPos). */
const SPECIAL_CELLS: Record<number, [number, number] | undefined> = { 1: [9, 28], 2: [26, 18], 3: [26, 17] };
/** Decomp TOWN_MAP_GRID_SPACING: a cell's size on the map, which the descriptors' sprite positions are given in. */
const GRID = 7;
/** Decomp LoadMapName's notOnMainMatrix: cells off the main matrix that still show a name. */
const NOT_ON_MAIN_MATRIX: [number, number, string][] = [
  ...[19, 20, 21, 22].map((z): [number, number, string] => [11, z, 'MAP_HEADER_MT_CORONET_1F_SOUTH']),
  ...[12, 13, 14, 15, 16, 17, 18, 19].map((z): [number, number, string] => [12, z, 'MAP_HEADER_MT_CORONET_1F_SOUTH']),
  [20, 12, 'MAP_HEADER_BATTLE_FRONTIER_GATE_TO_FIGHT_AREA'],
];
/** sSpawnLocations rows: blackout map, x, z, fly map, x, z, isWarpPos, unlockOnMapEntry, firstArrival (16 bytes). */
const SPAWN_SIZE = 16;
const BLOCK_SIZE = 24;
const FLAGS_SIZE = 4;
const NO_TEXT = 0xffff;
/** Decomp enum SignpostType, those the map's cells use. */
const SIGNS = ['map', 'arrow', 'landmark'] as const;

export interface TownMapDeps {
  zone(index: number): Id;
  zoneByName(name: string): Id;
  /** The FIRST_ARRIVAL_* flag of number n. */
  firstArrival(n: number): Id;
  matrix: Id;
  /** TEXT_BANK_TOWN_MAP's message n: 0 "Fly to where?", the descriptions. */
  text(n: number): Id;
  /** Pokédex HIDDEN_LOCATIONS by var name. */
  hiddenVar(name: string): { var: Id; value: number };
}

/** sSpawnLocations' fly destinations by spawn id − 1 (Location_InitFly). */
export function flyDestinations(spawns: Uint8Array, zone: (index: number) => Id): NonNullable<NewGame['flyDestinations']> {
  const r = new Reader(spawns);
  return Array.from({ length: spawns.length / SPAWN_SIZE }, (_, i) => ({ zone: zone(r.u16(i * SPAWN_SIZE + 6)), x: r.u16(i * SPAWN_SIZE + 8), z: r.u16(i * SPAWN_SIZE + 10) }));
}

/** Decomp GetSpawnIdByMapAndCoords for the cell (cx, cz): the spawn on that fly map in the cell, else its last one. */
function spawnFor(spawns: Uint8Array, mapHeader: number, cx: number, cz: number): number {
  const r = new Reader(spawns);
  let found = 0;
  for (let i = 0; i < spawns.length / SPAWN_SIZE; i++) {
    if (r.u16(i * SPAWN_SIZE + 6) !== mapHeader) continue;
    found = i + 1;
    if (Math.trunc(r.u16(i * SPAWN_SIZE + 8) / 32) === cx && Math.trunc(r.u16(i * SPAWN_SIZE + 10) / 32) === cz) return found;
  }
  return found;
}

export function readTownMap(fs: NitroFs, tables: { flyLocations: Uint8Array; flyUnlockFlags: Uint8Array; spawns: Uint8Array }, art: TownMapArt, d: TownMapDeps): TownMap {
  const blocks = new Reader(fs.file('/data/tmap_block.dat'));
  const count = blocks.u32(0);
  if (4 + count * BLOCK_SIZE !== blocks.bytes.length) throw new Error(`tmap_block.dat: ${count} blocks in ${blocks.bytes.length} bytes`);
  const flags = new Reader(fs.file('/data/tmap_flags.dat'));
  if (4 + flags.u32(0) * FLAGS_SIZE !== flags.bytes.length) throw new Error(`tmap_flags.dat: ${flags.u32(0)} rows in ${flags.bytes.length} bytes`);
  const cells = Array.from({ length: count }, (_, i): TownMap['cells'][number] => {
    const o = 4 + i * BLOCK_SIZE;
    const kind = SIGNS[blocks.u16(o + 4)];
    if (!kind) throw new Error(`tmap_block.dat ${i}: signpost type ${blocks.u16(o + 4)}`);
    const checks = 4 + blocks.u16(o + 22) * FLAGS_SIZE;
    const description = (text: number, check: number) => {
      if (text === NO_TEXT) return undefined;
      const type = flags.u8(check);
      // The DS also knows a check of any flag (2), which the ROM never uses.
      if (type > 1) throw new Error(`tmap_flags.dat: check type ${type}`);
      return { text: d.text(text), ...(type ? { flag: d.firstArrival(flags.u8(check + 1)) } : {}) };
    };
    const area = description(blocks.u16(o + 8), checks);
    const landmark = description(blocks.u16(o + 10), checks + 2);
    return {
      x: blocks.u16(o),
      z: blocks.u16(o + 2),
      hidden: blocks.u16(o + 20),
      sign: kind === 'landmark' ? { kind } : { kind, picture: blocks.u16(o + 6) },
      ...(area ? { area } : {}),
      ...(landmark ? { landmark } : {}),
    };
  });
  const loc = new Reader(tables.flyLocations);
  const locations = Array.from({ length: tables.flyUnlockFlags.length }, (_, i): TownMap['locations'][number] => {
    const o = i * 20;
    const header = loc.u32(o);
    const shape = loc.u8(o + 8);
    const palette = loc.u8(o + 9);
    const special = loc.u16(o + 10);
    if (palette > 1 || shape > 6 || special > 3) throw new Error(`sFlyLocations ${i}: shape ${shape}, palette ${palette}, special ${special}`);
    const cell = SPECIAL_CELLS[special];
    const sprite: [number, number] = [loc.u32(o + 12), loc.u32(o + 16)];
    // The block's own cell, for the destination: a special one's, else the cell its sprite position names.
    const [cx, cz] = cell ?? [Math.trunc(sprite[0] / GRID), Math.trunc(sprite[1] / GRID)];
    const spawn = spawnFor(tables.spawns, header, cx, cz);
    if (!spawn) throw new Error(`sFlyLocations ${i}: no spawn location flies to map header ${header}`);
    return { zone: d.zone(header), flag: d.firstArrival(tables.flyUnlockFlags[i]!), shape, palette: palette as 0 | 1, sprite, ...(cell ? { cell } : {}), spawn };
  });
  const sign = (name: string) => asId(`platinum:ui2d/signpost/${name}`);
  const hiddenVars = ['VAR_HIDDEN_LOCATION_FULL_MOON_ISLAND', 'VAR_HIDDEN_LOCATION_NEW_MOON_ISLAND', 'VAR_HIDDEN_LOCATION_SPRING_PATH', 'VAR_HIDDEN_LOCATION_SEABREAK_PATH'];
  return {
    screen: asId('platinum:ui2d/town_map/screen'),
    cursor: asId('platinum:ui2d/town_map/cursor'),
    player: { male: asId('platinum:ui2d/town_map/player_male'), female: asId('platinum:ui2d/town_map/player_female') },
    blocks: [5, 6, 7, 8, 9].map((p) => asId(`platinum:ui2d/town_map/blocks_${p}`)),
    matrix: d.matrix,
    everywhere: d.zoneByName('MAP_HEADER_EVERYWHERE'),
    names: NOT_ON_MAIN_MATRIX.map(([x, z, name]) => ({ x, z, zone: d.zoneByName(name) })),
    cells,
    hidden: hiddenVars.map((name, i) => ({ ...d.hiddenVar(name), patch: asId(`platinum:ui2d/town_map/hidden_${i}`), ...art.hidden[i]! })),
    signs: { map: sign('map'), arrow: sign('arrow'), landmark: sign('landmark'), pictures: { map: sign('map_pictures'), arrow: sign('arrow_pictures') } },
    dot: asId('platinum:ui2d/town_map/history_dot'),
    noArrow: { patch: asId('platinum:ui2d/town_map/no_arrow'), ...art.noArrow },
    flyToWhere: d.text(0),
    locations,
  };
}
