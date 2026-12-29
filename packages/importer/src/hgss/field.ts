/**
 * HeartGold's field and scripts, shared by the hidden `heartgold` base (base.ts) and the `hgss` add-on's Johto content
 * (content.ts) (docs/research/johto-expansion.md decision 1: reuse, don't fork). One context names the namespace, the
 * zones to keep and what the zones name outside the field (their battle backdrop, encounters, music and blackout
 * spawn); everything else is read as base.ts always read it.
 *
 * - Areas, lights, cameras, the overworld sprites, flags and vars, every script file decoded (vm `decodeScripts` with
 *   `hgssCommands(ns)`), the kept zones with their events and level scripts, weathers, matrices, chunks, land and
 *   build models with their texture sets, props and tile behaviours.
 * - Zones left out: their warps' destinations are dropped (reported), and matrix cells of theirs hold no chunk.
 *
 * Fixed tables are read by offset and checked by SHA-1 (measured on HeartGold US 1.0): the map headers in the
 * decompressed ARM9; the camera table, the object resource table, the billboard infos and the frame sequences' members
 * in overlay 1. The area's light kind maps to an arealight member in code (AreaDataManager_GetAreaLightArchiveID).
 */
import type { Area, BgEvent, Camera, Chunk, CoordEvent, Flag, Light, Matrix, Model, Movement, ObjectEvent, Prop, Sprite, TextureAnimation, TileBehavior, Var, WarpEvent, Weather, Zone } from '@opensinnoh/contracts';
import { asId, type Id, type ScriptIR } from '@opensinnoh/core';
import { readTex0, type Tex0 } from '@opensinnoh/g3d';
import { NitroFs, Reader, readNarc, sha1Hex } from '@opensinnoh/nds';
import { decodeInitScripts, decodeScripts, hgssCommands, resolveScriptId } from '@opensinnoh/vm';
import { importBuildAssets, importLandAssets, readMatShp, writeSetIndexes, type BuildArchive } from '../assets/index.ts';
import { lightRecord } from '../formats/area-light.ts';
import { readZoneEvents } from '../formats/events.ts';
import { readMapMatrix } from '../formats/map.ts';
import type { ImportProgress } from '../platinum.ts';
import { readBillboardInfos, readHgssAreaData, readHgssCameras, readHgssLandData, readHgssZoneHeaders, readObjectResources, readSequenceMembers, type HgssAreaData, type HgssZoneHeader } from './formats.ts';
import { editedMatrices, type MatrixEdit } from '../matrix-variants.ts';
import { embeddedModel } from './embedded.ts';
import type { HgssNames } from './names.ts';
import { importHgssSprites } from './sprites.ts';

export class HgssFieldError extends Error {}

/** Fixed tables: `where` the ARM9 (decompressed) or an overlay, at a decompressed offset or a RAM address. */
export const HGSS_TABLES = {
  /** sMapHeaders (src/data/map_headers.h): 540 × 24 bytes. */
  mapHeaders: { where: 'arm9', offset: 0xf6be0, count: 540, size: 24, sha1: '4c0f77d192eb7132c3861ac5b83795db4585ff4d' },
  /** FieldCamera_Create's camera table (overlay 1 ov01_02206478): 17 × 36 bytes. */
  cameras: { where: 1, ram: 0x02206478, count: 17, size: 36, sha1: '62d7897356f71a9c1a406e8bb0e4f8dcb0f9d086' },
  /** The object resource table (overlay 1 ov01_022074A8): {sprite, mmodel, billboard info} until sprite 0xFFFF. */
  /** The objects drawn as models (overlay 1 ov01_02208E30): {sprite, member of `HGSS_PATHS.objectModels`} × 12. */
  objectModels: { where: 1, ram: 0x02208e30, count: 12, size: 8, sha1: '28b6cf60708f8521b392dd9394f22da535ad6bf4' },
  objectResources: { where: 1, ram: 0x022074a8, count: 902, size: 6, sha1: '0ce60ec67bd15fded4eb47514b91b203a20b3154' },
  /** The billboard infos (overlay 1 ov01_02207318): {model, sequence, animation table} × 24. */
  billboardInfos: { where: 1, ram: 0x02207318, count: 24, size: 8, sha1: 'e2f96cf8d756502fcb87d4527a8d2fc68eab6ba6' },
  /** sTrainerEncounterMusicParam (field_bgm.c): {class, Johto music, Kanto music} × 44. */
  eyesMeet: { where: 'arm9', offset: 0xfc61c, count: 44, size: 6, sha1: '58fac03cf56db51ceacb2fd1235e6fd2c3328394' },
  /** The frame sequences' mmodel members (overlay 1 ov01_022072CC): {sequence, member} until 0xFF. */
  sequenceMembers: { where: 1, ram: 0x022072cc, count: 19, size: 4, sha1: 'c8b33b7d1fb16ceac177195a95ffb17dee050307' },
  /** ScrCmd_MartBuy's items (scrcmd_mart.c _020FBF22): {item, tier} × 19. */
  martTiers: { where: 'arm9', offset: 0xfbf22, count: 19, size: 4, sha1: '629e5850dc3cb17581aea879813e36eeed80c6ea' },
  /** ScrCmd_SpecialMartBuy's lists (scrcmd_mart.c _0210FA3C): 30 pointers to item lists ending in 0xFFFF. */
  specialMarts: { where: 'arm9', offset: 0x10fa3c, count: 30, size: 4, sha1: '61e88e1823caf1bd717c6b2558ba42ee197c41aa' },
  /**
   * sSpawnMaps (unk_0203BA5C.s): the spawns, 18 bytes each: {flag index | blackout bit 8 | fly bit 9, death map, x | z
   * << 8, fly map, x, z, special warp map, x, z}.
   */
  spawns: { where: 'arm9', offset: 0xf9e80, count: 30, size: 18, sha1: 'a72f489acfa581635d706aa57f9f562446b766f2' },
  /** sTreeApricorns (apricorn_tree_sys.c): each Apricorn tree's type (APRICORN_*, from 1). */
  apricornTrees: { where: 'arm9', offset: 0xf6784, count: 31, size: 1, sha1: '35e61185c3a85abeac11f419dccc2ec688d87260' },
  /** ApricornBox_GetKurtBall's items (unk_02031B0C.s _020F68D0), by Apricorn type. */
  kurtBalls: { where: 'arm9', offset: 0xf68d0, count: 7, size: 2, sha1: '23fa78fcd5830a5e1f2506f295bc7a1a742e97b7' },
  /** The items of a smashed rock by RockSmashType (rock_smash_item.c, 8 each): the Ruins of Alph's (1), the default (0), Cliff Cave's (2). */
  rockSmashItems: { where: 1, ram: 0x02209604, count: 24, size: 2, sha1: '257abe336c283c4ccc162a5eb64699237c46d6e2' },
} as const;
export type HgssTableKey = keyof typeof HGSS_TABLES;

/** The decompressed ARM9's RAM address (its load address). */
export const ARM9_RAM = 0x02000000;

/** The runtime paths (pokeheartgold include/filesystem_files_def.h NARC ids; hgss-import.md §1). */
export const HGSS_PATHS = {
  matrices: '/a/0/4/1',
  events: '/a/0/3/2',
  areas: '/a/0/4/2',
  areaBuild: '/a/0/4/3',
  mapTextures: '/a/0/4/4',
  propTextures: '/a/0/7/0',
  land: '/a/0/6/5',
  anime: '/a/1/0/6',
  mmodel: '/a/0/8/1',
  objectModels: '/a/1/0/3',
  text: '/a/0/2/7',
  font: '/a/0/1/6',
  scripts: '/a/0/1/2',
  fldtanime: '/data/fldtanime.narc',
  arealight: '/data/arealight.narc',
  sdat: '/data/sound/gs_sound_data.sdat',
};
/** AreaDataManager_Alloc: an outdoor area's props are NARC 40 with list 107, a room's NARC 148 with list 108. */
const BUILD = {
  outdoor: { models: '/a/0/4/0', list: '/a/1/0/7', matShp: '/fielddata/build_model/bm_field_matshp.dat' },
  room: { models: '/a/1/4/8', list: '/a/1/0/8', matShp: '/fielddata/build_model/bm_room_matshp.dat' },
} as const;

/** Land models whose header vertex count differs from their decoded shapes (measured; every shape is drawn, no warning). */
const STALE_VERTEX_COUNTS = new Set([468, 473, 475, 476]);
/** Materials their map texture sets lack: a bicycle's (bike_02_2) in the League's hall, Route 27's house, Goldenrod's Name Rater's house and Route 34's Day Care, a road's (droad01) in Whirl Islands B3F. */
const UNBOUND_TEXTURES = new Set([241, 280, 281, 372, 566]);
/** Room build models whose display lists use skinning (SBC 0x09), which the model codec does not read: not converted, their placements dropped (measured: the only two). */
const UNSUPPORTED_ROOM_MODELS = new Set([146, 147]);
const converts = (kind: 'outdoor' | 'room', i: number) => kind === 'outdoor' || !UNSUPPORTED_ROOM_MODELS.has(i);
/** The PCs (ScrCmd_500's ov02_0224BF58 looks for room build models 0x21 and 0x8A around the player): their on and off clips. */
const PC_MODELS: ReadonlySet<number> = new Set([0x21, 0x8a]);
/** The overworld's edited cells (map_matrix.c): the var that holds `value` while they are, and their land. */
const OVERWORLD_EDITS = [
  { var: 0x4036, value: 0x6208, cells: [{ x: 16, z: 5, land: 86 }] },
  { var: 0x4037, value: 0xf229, cells: [95, 96, 97, 98, 99, 100].map((land, i) => ({ x: 15 + (i % 3), z: 1 + Math.floor(i / 3), land })) },
];
/** The Rocket hideout's machines (ScrCmd_710): the second of their two texture animations is where they stop. */
const STOPPING_MODELS: ReadonlySet<number> = new Set([149, 152, 153]);
/** Azalea Gym's ropes, levers and Spinarak (azalea.c) and Cianwood Gym's winch (cianwood.c): the gym plays their animations. */
const GYM_MODELS: ReadonlySet<number> = new Set([115, 116, 117, 118, 122, 175]);
/** Cianwood Gym's waterfall takes the drying waterfall's animations when the winch turns (CianwoodGymmick_RebindAnimationObjectsAndGetCount). */
const BORROWED_ANIMATIONS: ReadonlyMap<number, number> = new Map([[173, 174]]);
/**
 * Behaviours the decomp leaves numbered that the shared field reads by name, Platinum's where it has one: the counter
 * the facing object is talked to across (FieldSystem_GetFacingObject's sub_0205B700), the low walls that stop a step one
 * way (sub_0205B8F4 to sub_0205B960) and the bridges with what is under them (sub_0205BA24 to sub_0205BA54). 0x22 is
 * HeartGold's own, the brink of Tohjo Falls (sub_0205B78C): water to a surfer, ground to anyone on foot.
 */
const BEHAVIOUR_NAMES: Readonly<Record<number, string>> = {
  0x22: 'FALLS_BRINK',
  0x30: 'BLOCK_EASTWARD',
  0x31: 'BLOCK_WESTWARD',
  0x32: 'BLOCK_NORTHWARD',
  0x33: 'BLOCK_SOUTHWARD',
  0x70: 'BRIDGE_START',
  0x71: 'BRIDGE',
  0x72: 'BRIDGE_OVER_CAVE',
  0x73: 'BRIDGE_OVER_WATER',
  0x80: 'TABLE',
};
/** Background event types (BgEvent.type): 2 is a hidden item (script_manager.c AllocAndFetchNearbyHiddenItems). */
const BG_KINDS: BgEvent['kind'][] = ['interact', 'sign', 'hidden-item'];
const BG_HIDDEN_ITEM = 2;
/** BgEvent.dir, as on Platinum. */
const BG_DIRS: BgEvent['facing'][] = ['up', 'right', 'left', 'down', 'any', 'horizontal', 'vertical'];
/** pokeheartgold enum MapType: 1 city/town, 2 route, 3 cave, 4 interior, 5 Pokémon Center (unused). */
const MAP_TYPES: Record<number, Zone['mapType']> = { 1: 'town', 2: 'outdoors', 3: 'cave', 4: 'indoors', 5: 'indoors' };
const OBJECT_DIRS: ObjectEvent['facing'][] = ['up', 'down', 'left', 'right'];
/** Map-local flags (MAPTEMP_FLAG_BASE 1, NUM_MAPTEMP_FLAGS 64), map vars below 0x4020 (VAR_OBJ_0). */
const MAP_FLAGS = { first: 1, last: 0x40 };
const VAR_OBJ_0 = 0x4020;
/** constants/flags.h TRAINER_FLAG_BASE: trainer n's defeated flag is this + n. */
export const TRAINER_FLAG_BASE = 0x550;
/** A warp to "where you came from" (the saved dynamic warp), as on Platinum. */
const MAP_DYNAMIC = 4095;
const SPRITE_VAR_0 = 100;
/** The follower sets start at this mmodel member (MMODEL_FOLLOWER_MON_*): their sprites are the follower art's. */
const FOLLOWER_MMODELS = 297;
/** The location names (msg_0279, indexed by map section; message_format.c). */
export const LOCATION_BANK = 279;

/** The ROM's fixed tables, by SHA-1, and the map headers. */
export class HgssRomTables {
  readonly arm9: Uint8Array;
  readonly ov1: { id: number; ramAddress: number };
  readonly ov1Code: Uint8Array;
  constructor(readonly fs: NitroFs) {
    this.arm9 = fs.arm9Code();
    const ov1 = fs.overlays().find((o) => o.id === 1);
    if (!ov1) throw new HgssFieldError('no overlay 1');
    this.ov1 = ov1;
    this.ov1Code = fs.overlayCode(1);
  }
  async table(key: HgssTableKey): Promise<Uint8Array> {
    const t = HGSS_TABLES[key];
    const [code, at] = t.where === 'arm9' ? [this.arm9, t.offset] : [this.ov1Code, t.ram - this.ov1.ramAddress];
    const bytes = code.subarray(at, at + t.count * t.size);
    const got = await sha1Hex(bytes);
    if (got !== t.sha1) throw new HgssFieldError(`ROM table ${key} at ${t.where}:0x${at.toString(16)} has SHA1 ${got}, expected ${t.sha1}`);
    return bytes;
  }
  async headers(): Promise<HgssZoneHeader[]> {
    return readHgssZoneHeaders(await this.table('mapHeaders'), HGSS_TABLES.mapHeaders.count);
  }
}

export interface HgssFieldContext {
  rom: HgssRomTables;
  names: HgssNames;
  headers: readonly HgssZoneHeader[];
  /** The zones imported (by map header index); the rest are left out. */
  keep: (zi: number) => boolean;
  /** Convert only these zones' chunks (and the overworld chunks around `sliceAround`'s), their areas' textures and props. */
  slice: { zones: (name: string) => boolean; around: readonly string[] } | null;
  /** A zone's location name (msg_0279 by map section). */
  zoneName: (h: HgssZoneHeader) => string;
  /** A zone's battle backdrop. */
  battleBackground: (h: HgssZoneHeader, zid: Id) => Id;
  /** The encounter tables' count (g_enc_data). */
  encounterTables: number;
  /** A zone header's music id → its sequence. */
  music: (index: number, where: string) => Id | null;
  /** A HeartGold sequence name → its number (a door's sounds). */
  sequenceNumber: (name: string) => number;
  /** The trainers by number: their defeated flags. */
  trainerNumbers: readonly number[];
  /** Build models placed by scripts rather than by an area's list (Elm's starter balls): converted and kept as props. */
  scriptProps?: readonly { kind: 'outdoor' | 'room'; model: number }[];
  unknown: (kind: string, what: string) => void;
  onProgress: ImportProgress;
  assets: Map<string, Uint8Array>;
}

export interface HgssField {
  zones: Zone[];
  matrices: Matrix[];
  chunks: Chunk[];
  areas: Area[];
  lights: Light[];
  weathers: Weather[];
  tileBehaviors: TileBehavior[];
  props: Prop[];
  cameras: Camera[];
  landModels: Model[];
  buildModels: Model[];
  objectModels: Model[];
  textureAnimations: TextureAnimation[];
  sprites: Sprite[];
  flags: Flag[];
  vars: Var[];
  movements: Movement[];
  scripts: ScriptIR;
  /** A flag by number, added to `flags` when new. */
  needFlag: (i: number) => Id;
  /** A global script id's label, or a loud failure. */
  globalLabel: (scriptId: number, what: string) => Id;
  /** A build model's prop id. */
  propId: (kind: 'outdoor' | 'room', i: number) => Id;
}

/** A Johto or Kanto region's zones: header region bit (map_headers.h). */
export const isJohto = (h: HgssZoneHeader): boolean => h.region === 'johto';
/** The way from New Bark to Johto's League, and the League: Kanto's zones by that bit. */
export const LEAGUE_ZONES = ['MAP_ROUTE_26', 'MAP_ROUTE_26_NORTH_HOUSE', 'MAP_ROUTE_26_WEEK_SIBLINGS_HOUSE', 'MAP_ROUTE_27', 'MAP_ROUTE_27_HOUSE', 'MAP_TOHJO_FALLS', 'MAP_ROUTE_22_POKEMON_LEAGUE_RECEPTION_GATE', 'MAP_VICTORY_ROAD_1F', 'MAP_VICTORY_ROAD_2F', 'MAP_VICTORY_ROAD_3F', 'MAP_INDIGO_PLATEAU', 'MAP_POKEMON_LEAGUE_ENTRANCE', 'MAP_POKEMON_LEAGUE_WILL_ROOM', 'MAP_POKEMON_LEAGUE_KOGA_ROOM', 'MAP_POKEMON_LEAGUE_BRUNO_ROOM', 'MAP_POKEMON_LEAGUE_KAREN_ROOM', 'MAP_POKEMON_LEAGUE_LANCE_ROOM', 'MAP_POKEMON_LEAGUE_HALL_OF_FAME'];

/** Imports the field and the scripts of the kept zones (see the file's comment). */
export async function importHgssField(ctx: HgssFieldContext): Promise<HgssField> {
  const { rom, names, headers, keep, unknown, onProgress, assets } = ctx;
  const { fs } = rom;
  const ns = names.ns;
  const table = (key: HgssTableKey) => rom.table(key);
  const commands = hgssCommands(ns);
  // A door's sounds by its type (the animation list's door byte; overlay 1 GetDoorSE), as HeartGold's own numbers.
  const doorSoundsOf = (type: number, where: string): { open: number; close: number } => {
    const sounds = DOOR_SOUNDS[type];
    if (!sounds) throw new HgssFieldError(`${where}: door type ${type} has no sounds (GetDoorSE knows 1–4)`);
    return { open: ctx.sequenceNumber(sounds[0]), close: sounds[1] ? ctx.sequenceNumber(sounds[1]) : 0 };
  };

  // --- areas, lights, cameras ---
  const areaData: HgssAreaData[] = readNarc(fs.file(HGSS_PATHS.areas)).map((m, i) => {
    try {
      return readHgssAreaData(m);
    } catch (e) {
      throw new HgssFieldError(`area ${i}: ${(e as Error).message}`, { cause: e });
    }
  });
  const lightMembers = readNarc(fs.file(HGSS_PATHS.arealight));
  // AreaDataManager's outdoor lighting (ov01_021FBA00: a light kind other than 0) is arealight 0 and 3, as on Platinum.
  const lights: Light[] = lightMembers.map((m, i) => lightRecord(m, names.numbered('light', i), i, i === 0 || i === 3));
  const kindOf = (outdoor: boolean): 'outdoor' | 'room' => (outdoor ? 'outdoor' : 'room');
  const areas: Area[] = areaData.map((a, i) => {
    if (a.light >= lights.length) throw new HgssFieldError(`area ${i}: light ${a.light} outside arealight (${lights.length})`);
    if (a.propAnimations !== null) unknown('area-prop-animations', `area ${i}: prop animation file ${a.propAnimations} not read`);
    return {
      id: names.numbered('area', i),
      sourceIndex: i,
      light: names.numbered('light', a.light),
      mapTextures: asId(`${ns}:textures/map/${a.mapTextureSet}`),
      propTextures: asId(`${ns}:textures/build/${a.propSet}`),
    };
  });
  const cameras: Camera[] = readHgssCameras(await table('cameras'), HGSS_TABLES.cameras.count).map((c, i) => {
    if (c.offset.some((v) => v !== 0)) unknown('camera-offset', `camera ${i}: target offset ${c.offset.join(', ')} not applied`);
    return { id: names.numbered('camera', i), sourceIndex: i, distance: c.distance, angle: c.angle, projection: c.projection, fovY: c.fovYHalf * 2, near: c.near, far: c.far };
  });

  // --- sprites (hgss/sprites.ts): every overworld set but the followers', and every sprite an object names ---
  const resources = readObjectResources(await table('objectResources'));
  const eventMembers = readNarc(fs.file(HGSS_PATHS.events));
  const events = headers.map((h, zi) => {
    const raw = eventMembers[h.events];
    if (!raw) throw new HgssFieldError(`map ${zi}: no event member ${h.events}`);
    try {
      return readZoneEvents(raw);
    } catch (e) {
      throw new HgssFieldError(`map ${zi} events ${h.events}: ${(e as Error).message}`, { cause: e });
    }
  });
  const spriteIds = new Set(resources.filter((r) => r.mmodel < FOLLOWER_MMODELS).map((r) => r.sprite));
  for (const ev of events) for (const o of ev.objects) if (o.gfx < SPRITE_VAR_0 || o.gfx >= SPRITE_VAR_0 + 16) spriteIds.add(o.gfx);
  const mm = readNarc(fs.file(HGSS_PATHS.mmodel));
  const objectModelRows = new Reader(await table('objectModels'));
  const objectModelFiles = readNarc(fs.file(HGSS_PATHS.objectModels));
  const objectModels = Array.from({ length: HGSS_TABLES.objectModels.count }, (_, i) => {
    const [sprite, member] = [objectModelRows.u32(i * 8), objectModelRows.u32(i * 8 + 4)];
    const model = embeddedModel(must(objectModelFiles[member], `object model ${member}`), `object model ${member}`, asId(`${ns}:MODEL_OBJECT_${member}`), `object/${member}`, [], assets, (w) => unknown('asset', `object model ${member}: ${w}`));
    return { sprite, model };
  });
  const spriteImport = importHgssSprites(
    mm,
    { resources, billboards: readBillboardInfos(await table('billboardInfos')), sequences: readSequenceMembers(await table('sequenceMembers')), overlay: { code: rom.ov1Code, ram: rom.ov1.ramAddress }, models: new Map(objectModels.map((o) => [o.sprite, o.model.id])) },
    spriteIds,
    ns,
    (s) => names.sprite(s),
    unknown,
  );
  for (const [p, b] of spriteImport.assets) assets.set(p, b);
  const sprites = spriteImport.sprites;
  onProgress('sprites', 1, 1);

  // --- flags and vars ---
  const flagIds = new Set<Id>();
  const varIds = new Set<Id>();
  const flags: Flag[] = [];
  const vars: Var[] = [];
  const needFlag = (i: number): Id => {
    const id = names.flag(i);
    if (!flagIds.has(id)) {
      flagIds.add(id);
      flags.push({ id, sourceIndex: i, initial: false, scope: i >= MAP_FLAGS.first && i <= MAP_FLAGS.last ? 'map' : 'saved' });
    }
    return id;
  };
  const needVar = (i: number): Id => {
    const id = names.var(i);
    if (!varIds.has(id)) {
      varIds.add(id);
      vars.push({ id, sourceIndex: i, initial: 0, scope: i >= 0x8000 ? 'temp' : i < VAR_OBJ_0 ? 'map' : 'saved' });
    }
    return id;
  };
  for (const [i] of names.flagNames) needFlag(i);
  // Each trainer's defeated flag (constants/flags.h TRAINER_FLAG_BASE + trainer; script_manager.c TrainerFlagCheck).
  for (const n of ctx.trainerNumbers) needFlag(TRAINER_FLAG_BASE + n);
  for (const [i] of names.varNames) needVar(i);
  // --- scripts: every script file (map files with their map's bank), names from hgss-names.json ---
  onProgress('scripts', 0, 1);
  const scriptMembers = readNarc(fs.file(HGSS_PATHS.scripts));
  if (scriptMembers.length !== commands.scriptFiles.length || commands.scriptFiles.some((f, m) => f !== names.file.scripts[m])) throw new HgssFieldError('the vm command table and hgss-names.json disagree on scr_seq file names');
  const mapTextBanks = new Map<number, number>();
  for (const h of headers) if (!mapTextBanks.has(h.scripts)) mapTextBanks.set(h.scripts, h.textBank);
  const decoded = decodeScripts({ members: scriptMembers, mapTextBanks, table: commands, names: { text: (b, m) => names.text(b, m), flag: needFlag, var: needVar } });
  onProgress('scripts', 1, 1);
  // Script ids resolve as on the DS (script_manager.c LoadScriptsAndMessagesByMapId): a global range's file, else the
  // map's own file (id − 1). An id whose entry the file does not have is reported and dropped.
  const ids = commands.scriptIds!;
  const labelFor = (scriptId: number, mapMember: number | null, where: string): Id | undefined => {
    if (scriptId === 0) return undefined;
    const ref = resolveScriptId(scriptId, mapMember, commands);
    const label = asId(commands.entryLabel(commands.scriptFiles[ref.member]!, ref.entry));
    if (decoded.ir.labels[label]) return label;
    unknown('dangling-script', `${where}: script ${scriptId} → ${label} (dropped)`);
    return undefined;
  };
  const globalLabel = (scriptId: number, what: string): Id => {
    const label = labelFor(scriptId, null, what);
    if (!label) throw new HgssFieldError(`${what}: script ${scriptId} has no label`);
    return label;
  };
  const weatherValues = new Set<number>();
  /** Warp `n` of zone `zi` among those kept: a dropped one before it (Goldenrod's Game Corner, Kanto by its header) moves it up. */
  const keptWarp = (zi: number, n: number) => n - events[zi]!.warps.slice(0, n).filter((w) => w.destZone !== MAP_DYNAMIC && !keep(w.destZone)).length;
  const zones: Zone[] = headers.flatMap((h, zi) => {
    if (!keep(zi)) return [];
    const zid = names.zone(zi);
    const ev = events[zi]!;
    const where = (kind: string, i: number) => `${zid} ${kind} ${i}`;
    const bgs: BgEvent[] = [];
    ev.bgs.forEach((b, i) => {
      // Hidden items (type 2) need their item table (script_manager.c sHiddenItemParam), not read yet: left out.
      if (b.type === BG_HIDDEN_ITEM) return unknown('hidden-items', `${where('bg', i)}: script ${b.script} (the hidden-item table is not read yet)`);
      const label = labelFor(b.script, h.scripts, where('bg', i));
      if (!label) return b.script === 0 ? unknown('bg-no-script', where('bg', i)) : undefined;
      const facing = BG_DIRS[b.facing];
      if (!facing) throw new HgssFieldError(`${where('bg', i)}: facing ${b.facing}`);
      bgs.push({ label, kind: BG_KINDS[b.type] ?? 'other', sourceType: b.type, x: b.x, z: b.z, y: b.y, facing });
    });
    const coords: CoordEvent[] = ev.coords.flatMap((c, i) => {
      const label = labelFor(c.script, h.scripts, where('coord', i));
      if (!label) return c.script === 0 ? (unknown('coord-no-script', where('coord', i)), []) : [];
      return [{ label, x: c.x, z: c.z, width: c.width, length: c.length, y: c.y, var: needVar(c.var), value: c.value }];
    });
    const init = decodeInitScripts(must(scriptMembers[h.initScripts], `${zid} level scripts ${h.initScripts}`), h.scripts, { var: needVar }, commands);
    for (const k of ['onLoad', 'onTransition', 'onResume'] as const) if (init[k] && !decoded.ir.labels[init[k]]) throw new HgssFieldError(`${zid} ${k}: ${init[k]} is no label`);
    const onFrame = init.onFrame.map((row, i) => {
      if (typeof row.value !== 'number') throw new HgssFieldError(`${zid} onFrame ${i}: compares with a var`);
      if (!decoded.ir.labels[row.label]) throw new HgssFieldError(`${zid} onFrame ${i}: ${row.label} is no label`);
      return { var: row.var, value: row.value, label: row.label };
    });
    const objects: ObjectEvent[] = ev.objects.map((o, i) => {
      const facing = OBJECT_DIRS[o.dir];
      if (!facing) throw new HgssFieldError(`${zid} object ${i}: direction ${o.dir}`);
      const label = labelFor(o.script, h.scripts, where('object', i));
      // Trainer scripts (script_manager.c Script_GetTrainerID): singleBattles + trainer − 1, doubleBattles + … for battler 1.
      const battler: 0 | 1 = o.script >= ids.doubleBattles ? 1 : 0;
      const trainer = o.script >= ids.singleBattles && o.script < ids.visibleItems ? { id: names.trainer(o.script - (battler ? ids.doubleBattles : ids.singleBattles) + 1), battler } : undefined;
      return {
        localId: o.localId,
        sprite: o.gfx >= SPRITE_VAR_0 && o.gfx < SPRITE_VAR_0 + 16 ? { var: needVar(VAR_OBJ_0 + o.gfx - SPRITE_VAR_0) } : names.sprite(o.gfx),
        movementType: o.movementType,
        trainerType: o.trainerType,
        ...(o.hiddenFlag ? { hideFlag: needFlag(o.hiddenFlag) } : {}),
        ...(label ? { label } : {}),
        ...(trainer ? { trainer } : {}),
        facing,
        data: o.data,
        range: { x: o.rangeX, z: o.rangeZ },
        x: o.x,
        z: o.z,
        y: o.y,
      };
    });
    const warps: WarpEvent[] = ev.warps.flatMap((w, i): WarpEvent[] => {
      if (w.destZone === MAP_DYNAMIC) return [{ x: w.x, z: w.z, toZone: 'dynamic', toWarp: w.destWarp }];
      if (w.destZone >= headers.length) throw new HgssFieldError(`${zid} warp ${i}: destination map ${w.destZone}`);
      if (!keep(w.destZone)) {
        unknown('warp-left-out', `${zid} warp ${i} → ${names.zone(w.destZone)} (a zone the import leaves out)`);
        return [];
      }
      return [{ x: w.x, z: w.z, toZone: names.zone(w.destZone), toWarp: keptWarp(w.destZone, w.destWarp) }];
    });
    const mapType = MAP_TYPES[h.mapType] ?? 'other';
    if (!MAP_TYPES[h.mapType]) unknown('map-type', `${zid}: ${h.mapType} imported as other`);
    if (h.camera >= cameras.length) throw new HgssFieldError(`${zid}: camera ${h.camera} outside the table`);
    if (h.area >= areas.length) throw new HgssFieldError(`${zid}: area ${h.area} outside area data`);
    weatherValues.add(h.weather);
    if (h.encounters !== null && h.encounters >= ctx.encounterTables) throw new HgssFieldError(`${zid}: encounter table ${h.encounters} outside g_enc_data`);
    return [
      {
        id: zid,
        sourceIndex: zi,
        name: ctx.zoneName(h),
        matrix: names.numbered('matrix', h.matrix),
        area: names.numbered('area', h.area),
        camera: names.numbered('camera', h.camera),
        mapType,
        follow: h.follow,
        weather: names.weather(h.weather),
        music: { day: ctx.music(h.music.day, `${zid} day music`), night: ctx.music(h.music.night, `${zid} night music`) },
        flags: { bike: h.bike, running: h.running, escapeRope: h.escapeRope, fly: h.fly },
        battleBackground: ctx.battleBackground(h, zid),
        ...(h.encounters !== null ? { encounters: names.encounters(h.encounters) } : {}),
        mapScripts: { ...(init.onLoad ? { onLoad: init.onLoad } : {}), ...(init.onTransition ? { onTransition: init.onTransition } : {}), ...(init.onResume ? { onResume: init.onResume } : {}), onFrame },
        events: { bgs, objects, warps, coords },
      },
    ];
  });
  onProgress('zones', zones.length, zones.length);
  const weathers: Weather[] = [...weatherValues].sort((a, b) => a - b).map((v) => {
    const name = names.weatherNames.get(v)?.replace(/^WEATHER_/, '') ?? String(v);
    if (v !== 0) unknown('weather-effects', `weather ${v} (${name}): its effects are not read yet`);
    return { id: names.weather(v), sourceIndex: v, name };
  });

  // --- maps: matrices, then which build archive each chunk's props index (its zones' areas) ---
  const matrixMembers = readNarc(fs.file(HGSS_PATHS.matrices));
  const rawMatrices = matrixMembers.map((m, i) => {
    try {
      return readMapMatrix(m);
    } catch (e) {
      throw new HgssFieldError(`matrix ${i}: ${(e as Error).message}`, { cause: e });
    }
  });
  // A cell of a zone left out holds no chunk; a matrix no kept zone uses is left out.
  const keptCell = (zone: number | undefined) => zone === undefined || zone >= headers.length || keep(zone);
  const allKept = headers.every((_, zi) => keep(zi));
  const usedMatrices = new Set(headers.flatMap((h, zi) => (keep(zi) ? [h.matrix] : [])));
  const matrices: Matrix[] = rawMatrices.flatMap((mx, i) => {
    if (!allKept && !usedMatrices.has(i)) return [];
    return [
      {
        id: names.numbered('matrix', i),
        sourceIndex: i,
        width: mx.width,
        height: mx.height,
        chunks: mx.chunks.map((c, k) => (c === null || !keptCell(mx.zones?.[k]) ? null : names.numbered('chunk', c))),
        ...(mx.zones
          ? {
              zones: mx.zones.map((z) => {
                if (z < headers.length) return keep(z) ? names.zone(z) : null;
                unknown('matrix-zone', `matrix ${i}: cell zone ${z} imported as null`);
                return null;
              }),
            }
          : {}),
        ...(mx.altitudes ? { altitudes: mx.altitudes } : {}),
      },
    ];
  });
  // map_matrix.c's edits of the overworld (matrix 0) on a map load, each by its var (ScrCmd_530): Mahogany without its
  // antenna tree, and the Lake of Rage at low water.
  const [tree, lake] = OVERWORLD_EDITS.map((e): MatrixEdit => ({ ...e, var: needVar(e.var), whenFound: true })) as [MatrixEdit, MatrixEdit];
  const overworld = matrices.find((m) => m.sourceIndex === 0);
  if (!overworld) throw new HgssFieldError('no overworld matrix');
  matrices.push(...editedMatrices(overworld, (c) => names.numbered('chunk', c), [['no-antenna-low-water', [tree, lake]], ['low-water', [lake]], ['no-antenna', [tree]]]));
  /** The chunks a map draws: its matrix cells, only those of its own zone where the matrix names zones per cell. */
  const chunksOfZone = (zi: number): number[] => {
    const mx = rawMatrices[headers[zi]!.matrix];
    if (!mx) throw new HgssFieldError(`${names.zone(zi)}: matrix ${headers[zi]!.matrix} outside the matrices`);
    const drawn = mx.chunks.flatMap((c, k) => (c === null || (mx.zones && mx.zones[k] !== zi) ? [] : [c]));
    const edited = headers[zi]!.matrix === 0 ? OVERWORLD_EDITS.flatMap((e) => e.cells.flatMap((c) => (mx.zones![c.x + c.z * mx.width] === zi ? [c.land] : []))) : [];
    return [...drawn, ...edited];
  };
  const chunkKind = new Map<number, 'outdoor' | 'room'>();
  headers.forEach((h, zi) => {
    if (!keep(zi)) return;
    const kind = kindOf(areaData[h.area]!.outdoor);
    for (const c of chunksOfZone(zi)) {
      const had = chunkKind.get(c);
      if (had && had !== kind) unknown('chunk-kind', `chunk ${c}: in ${had} and ${kind} areas (${had} kept)`);
      else chunkKind.set(c, kind);
    }
  });
  // The chunks the kept matrices' cells name (every chunk when every zone is kept).
  const usedChunks = new Set(matrices.flatMap((m) => m.chunks.flatMap((c) => (c === null ? [] : [Number(c.slice(c.lastIndexOf('/') + 1))]))));
  const landMembers = readNarc(fs.file(HGSS_PATHS.land));
  // A door is a build model whose animation list has its door byte (MapPropAnimListFile offset 4; the field's door search,
  // ov01_021E90DC, opens the colliding prop that has it): clips 0 and 1 open and close it.
  const archiveOf = (kind: 'outdoor' | 'room'): BuildArchive => {
    const animeList = readNarc(fs.file(BUILD[kind].list));
    const doors = new Set(animeList.flatMap((l, i) => (l.length >= 8 && l[4] !== 0 ? [i] : [])));
    return { kind, listIdsAt: 8, doors, ...(kind === 'room' ? { pcs: PC_MODELS, posed: GYM_MODELS, borrowed: BORROWED_ANIMATIONS, stopping: STOPPING_MODELS } : {}), files: readNarc(fs.file(BUILD[kind].models)), animeList, matShp: readMatShp(fs.file(BUILD[kind].matShp)) };
  };
  const archives = { outdoor: archiveOf('outdoor'), room: archiveOf('room') };
  const propId = (kind: 'outdoor' | 'room', i: number) => asId(`${ns}:prop/${kind}/${i}`);
  const soundplates = { chunks: 0, bytes: 0 };
  const chunks: Chunk[] = landMembers.flatMap((m, i) => {
    if (!allKept && !usedChunks.has(i)) return [];
    let land;
    try {
      land = readHgssLandData(m);
    } catch (e) {
      throw new HgssFieldError(`land ${i}: ${(e as Error).message}`, { cause: e });
    }
    if (land.soundplate.length) {
      soundplates.chunks++;
      soundplates.bytes += land.soundplate.length;
    }
    const kind = chunkKind.get(i);
    if (!kind && land.props.length) unknown('chunk-unused', `chunk ${i}: no map draws it; its ${land.props.length} props are not placed`);
    if (i % 100 === 0) onProgress('maps', i, landMembers.length);
    return [
      {
        id: names.numbered('chunk', i),
        sourceIndex: i,
        tiles: land.tiles,
        model: asId(`${ns}:MODEL_LAND_${i}`),
        props: !kind
          ? []
          : land.props.flatMap((p) => {
              if (p.model < 0 || p.model >= archives[kind].files.length) throw new HgssFieldError(`land ${i}: prop model ${p.model} outside the ${kind} build models (${archives[kind].files.length})`);
              if (!converts(kind, p.model)) {
                unknown('prop-unsupported', `land ${i}: ${kind} model ${p.model} not placed (skinned display list)`);
                return [];
              }
              return [{ prop: propId(kind, p.model), position: p.position, rotation: p.rotation, scale: p.scale }];
            }),
        terrain: land.terrain,
      },
    ];
  });
  if (soundplates.chunks) unknown('soundplates', `${soundplates.chunks} chunks carry a soundplate payload (${soundplates.bytes} bytes): kept out, its meaning is not read yet`);
  onProgress('maps', landMembers.length, landMembers.length);

  // --- models and textures (assets/index.ts): land chunks, build models, their texture sets ---
  const zoneIndex = (name: string) => {
    const i = names.file.zones.indexOf(name);
    if (i < 0) throw new HgssFieldError(`hgss-names.json has no ${name}`);
    return i;
  };
  const sliced = (zi: number) => keep(zi) && ctx.slice!.zones(names.file.zones[zi]!);
  const slice = new Set<number>();
  if (ctx.slice) {
    for (let zi = 0; zi < headers.length; zi++) if (sliced(zi)) for (const c of chunksOfZone(zi)) slice.add(c);
    // The overworld chunks around the slice's outdoor zones show at their edges.
    for (const name of ctx.slice.around) {
      const zi = zoneIndex(name);
      const world = rawMatrices[headers[zi]!.matrix]!;
      world.chunks.forEach((c, k) => {
        if (c === null || world.zones?.[k] !== zi) return;
        for (let dz = -1; dz <= 1; dz++)
          for (let dx = -1; dx <= 1; dx++) {
            const x = (k % world.width) + dx;
            const z = Math.floor(k / world.width) + dz;
            const n = x >= 0 && z >= 0 && x < world.width && z < world.height ? world.chunks[z * world.width + x] : null;
            if (n !== null && n !== undefined && (allKept || usedChunks.has(n))) slice.add(n);
          }
      });
    }
  }
  const sliceAreas = ctx.slice ? [...new Set(headers.flatMap((h, zi) => (sliced(zi) ? [h.area] : [])))] : null;
  const usedAreas = sliceAreas ?? [...new Set(headers.flatMap((h, zi) => (keep(zi) ? [h.area] : [])))];
  const chunkIds = ctx.slice ? [...slice].sort((a, b) => a - b) : landMembers.flatMap((_, i) => (allKept || usedChunks.has(i) ? [i] : []));
  const mapSetIds = [...new Set(usedAreas.map((a) => areaData[a]!.mapTextureSet))].sort((a, b) => a - b);
  const areaBuild = readNarc(fs.file(HGSS_PATHS.areaBuild));
  const propSetMembers = readNarc(fs.file(HGSS_PATHS.propTextures));
  const propSets = new Map<number, 'outdoor' | 'room'>();
  for (const a of usedAreas) {
    const { propSet, outdoor } = areaData[a]!;
    const had = propSets.get(propSet);
    if (had && had !== kindOf(outdoor)) throw new HgssFieldError(`prop set ${propSet}: used by outdoor and room areas`);
    propSets.set(propSet, kindOf(outdoor));
  }
  const listOf = (set: number): number[] => {
    const b = areaBuild[set];
    if (!b) throw new HgssFieldError(`area_build has no list ${set}`);
    const n = b[0]! | (b[1]! << 8);
    return Array.from({ length: n }, (_, k) => b[2 + k * 2]! | (b[3 + k * 2]! << 8));
  };
  // Asset features seen but not converted, counted per kind (as Platinum's assets/index.ts reports them).
  const assetWarnings = new Map<string, number>();
  const warn = (w: string) => {
    const kind = w.replace(/ \(material .*\)$/, '');
    assetWarnings.set(kind, (assetWarnings.get(kind) ?? 0) + 1);
  };
  // Only the sets an area uses are read (some members are empty placeholders).
  const mapSetMembers = readNarc(fs.file(HGSS_PATHS.mapTextures));
  const mapSets: Tex0[] = [];
  for (const i of mapSetIds) mapSets[i] = must(readTex0(must(mapSetMembers[i], `map texture set ${i}`)), `map texture set ${i}: no TEX0`);
  const land = await importLandAssets({
    ns,
    land: landMembers,
    landModel: (member) => readHgssLandData(member).model,
    mapSets,
    swaps: readNarc(fs.file(HGSS_PATHS.fldtanime)),
    chunkIds,
    mapSetIds,
    staleVertexCounts: STALE_VERTEX_COUNTS,
    unboundTextures: UNBOUND_TEXTURES,
    sliceChunks: ctx.slice ? (setId) => chunkIds.filter((c) => usedAreas.some((a) => areaData[a]!.mapTextureSet === setId && headers.some((h, zi) => h.area === a && keep(zi) && chunksOfZone(zi).includes(c)))) : null,
    assets,
    warn,
    onProgress: (share) => onProgress('models', share, 2),
  });
  onProgress('models', 1, 2);
  const listed = new Map<'outdoor' | 'room', Set<number>>([['outdoor', new Set()], ['room', new Set()]]);
  for (const [set, kind] of propSets) for (const m of listOf(set)) if (converts(kind, m)) listed.get(kind)!.add(m);
  for (const p of ctx.scriptProps ?? []) listed.get(p.kind)!.add(p.model);
  /** An areabm_texset member; a placeholder (no BTX0) leaves the props to their own embedded textures. */
  const propTextureSet = (set: number): Tex0 | null => {
    const b = must(propSetMembers[set], `areabm_texset ${set}`);
    if (String.fromCharCode(...b.subarray(0, 4)) === 'BTX0') return readTex0(b);
    unknown('prop-texture-placeholder', `areabm_texset ${set}: a ${b.length}-byte placeholder, the props use their own textures`);
    return null;
  };
  const build = await importBuildAssets({
    ns,
    anime: readNarc(fs.file(HGSS_PATHS.anime)),
    archives: (['outdoor', 'room'] as const).map((kind) => ({ archive: archives[kind], ids: [...listed.get(kind)!].sort((a, b) => a - b) })),
    propSets: [...propSets].sort((a, b) => a[0] - b[0]).map(([set, kind]) => ({ set, tex0: propTextureSet(set), archive: archives[kind], models: listOf(set).filter((m) => converts(kind, m)) })),
    platinumSpecials: false,
    assets,
    warn,
  });
  writeSetIndexes(assets);
  onProgress('models', 2, 2);
  // Props of the models an area lists (what converts); a slice lists its own zones' only, as Platinum's slice does its own.
  // A whole import of some zones (the add-on) places only the props of the chunks it keeps.
  const placed = new Set(chunks.flatMap((c) => c.props.map((p) => p.prop)));
  const props: Prop[] = (['outdoor', 'room'] as const).flatMap((kind) =>
    archives[kind].files.flatMap((_, i) => {
      if (!converts(kind, i) || (!ctx.slice && !listed.get(kind)!.has(i))) return [];
      if (!allKept && !placed.has(propId(kind, i)) && !listed.get(kind)!.has(i)) return [];
      const model = `MODEL_BUILD_${kind.toUpperCase()}_${i}`;
      const animations = build.propAnimations.get(model);
      const doorType = archives[kind].doors.has(i) ? archives[kind].animeList[i]![4]! : 0;
      return [{ id: propId(kind, i), sourceIndex: i, model: asId(`${ns}:${model}`), ...(animations ? { animations } : {}), ...(doorType ? { doorSounds: doorSoundsOf(doorType, `${kind} build model ${i}`) } : {}) }];
    }),
  );
  // An area whose texture set converted nothing (a slice leaves most out) names none.
  const assetDirs = new Set([...assets.keys()].map((p) => p.slice(0, p.lastIndexOf('/'))));
  for (const a of areas)
    for (const key of ['mapTextures', 'propTextures'] as const) {
      const ref = a[key];
      if (ref && !assetDirs.has(ref.slice(ns.length + 1))) delete a[key];
    }

  // --- tile behaviours: every named one, with the script the facing tile starts (no field moves yet) ---
  const tileBehaviors: TileBehavior[] = names.file.tileBehaviors.flatMap((name, i) => {
    if (!name) return [];
    const short = BEHAVIOUR_NAMES[i] ?? name.replace(/^TILE_BEHAVIOR_/, '');
    const use = ids.tileBehaviors[short];
    return [{ id: names.tileBehavior(i), sourceIndex: i, name: short, ...(use ? { interact: { label: globalLabel(use.script, `tile behaviour ${short}`), facing: use.facing } } : {}) }];
  });
  for (const b of Object.keys(ids.tileBehaviors)) if (!tileBehaviors.some((t) => t.name === b)) throw new HgssFieldError(`tile behaviour ${b} is not in hgss-names.json`);
  unknown('field-moves', 'the facing-tile field moves (Surf, Waterfall, Rock Climb, Headbutt, Whirlpool) are not wired yet');
  for (const [w, n] of assetWarnings) unknown('asset', `${w} ×${n}`);

  return {
    zones,
    matrices,
    chunks,
    areas,
    lights,
    weathers,
    tileBehaviors,
    props,
    cameras,
    landModels: land.models,
    buildModels: build.models,
    objectModels: objectModels.map((o) => o.model),
    textureAnimations: [...land.textureAnimations, ...build.textureAnimations],
    sprites,
    flags,
    vars,
    movements: decoded.movements,
    scripts: decoded.ir,
    needFlag,
    globalLabel,
    propId,
  };
}

/** Overlay 1 GetDoorSE: a door type's opening and closing sounds (none closes types 2 and 3). */
const DOOR_SOUNDS: Record<number, [string, string | null]> = {
  1: ['SEQ_SE_DP_DOOR_OPEN', 'SEQ_SE_DP_DOOR_CLOSE2'],
  2: ['SEQ_SE_DP_DOOR10', null],
  3: ['SEQ_SE_PL_DOOR_OPEN5', null],
  4: ['SEQ_SE_GS_HIKIDO_OPEN', 'SEQ_SE_GS_HIKIDO_CLOSE'],
};

function must<T>(v: T | null | undefined, what: string): T {
  if (v === null || v === undefined) throw new HgssFieldError(`missing ${what}`);
  return v;
}
