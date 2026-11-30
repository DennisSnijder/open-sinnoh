/**
 * The HeartGold base pack (docs/research/heartgold-1.md, milestone H1): the player's HeartGold US 1.0 ROM as the base
 * game `heartgold`. H1 imports the field: every map header, matrix, land chunk, area, light, camera, prop, event and
 * overworld sprite, the text banks, the sound archive and the message font, and a `NewGame` record that starts outdoors
 * in New Bark Town. H2 adds the scripts: every script file decoded with HeartGold's command table (vm `decodeScripts`,
 * `HEARTGOLD_COMMANDS`) into the pack's labels and movements, and the events that start them: objects, background and
 * coordinate events, the level scripts (on load, transition, resume, the frame table) and the facing tile's behaviours,
 * resolved by script id as script_manager.c does. Hidden items and the facing-tile field moves wait for their tables.
 * No Platinum systems: the record has none of their
 * tables. Readers are Platinum's where the formats match (matrices, events, BDHC, textures, text, SDAT); the changed ones
 * are in hgss/formats.ts.
 *
 * Fixed tables are read by offset and checked by SHA-1 (measured on HeartGold US 1.0): the map headers in the
 * decompressed ARM9; the camera table, the object resource table, the billboard infos and the frame sequences' members
 * in overlay 1. The area's light kind maps to an arealight member in code (AreaDataManager_GetAreaLightArchiveID).
 */
import type { Area, BgEvent, Camera, Chunk, CoordEvent, Flag, Light, Mart, Matrix, NewGame, ObjectEvent, Prop, Text, TextBank, TileBehavior, TitleScreen, Var, WarpEvent, Weather, Zone } from '@opensinnoh/contracts';
import { asId, type Id, type PackData, type RegistryRecord } from '@opensinnoh/core';
import { readTex0, type Tex0 } from '@opensinnoh/g3d';
import { decodeMessageBank, NitroFs, readNarc, romsOfBase, sha1Hex, SUPPORTED_ROMS, type HashedRom } from '@opensinnoh/nds';
import { importFont } from '@opensinnoh/text';
import charmapFile from '../../data/charmap.json' with { type: 'json' };
import namesFile from '../../data/hgss-names.json' with { type: 'json' };
import { importBuildAssets, importLandAssets, writeSetIndexes, type BuildArchive } from '../assets/index.ts';
import { lightRecord } from '../formats/area-light.ts';
import { readZoneEvents } from '../formats/events.ts';
import { readMapMatrix } from '../formats/map.ts';
import { decodeText } from '../formats/text.ts';
import { charTable, type CharmapFile } from '../names.ts';
import { objectiveTexts } from '../objectives.ts';
import { MODERN_OPTION_TEXTS_EN, type ImportProgress } from '../platinum.ts';
import { readMatShp } from '../assets/index.ts';
import { importSound } from '../sound.ts';
import { readBillboardInfos, readHgssAreaData, readHgssCameras, readHgssLandData, readHgssZoneHeaders, readObjectResources, readSequenceMembers, type HgssAreaData } from './formats.ts';
import { HgssNames, type HgssNamesFile } from './names.ts';
import { importHgssBattleData, type HgssBattleData } from './battle-data.ts';
import { importHgssBattleAnims } from './battle-anim.ts';
import { Sheets } from '../ui2d/sheets.ts';
import { HEARTGOLD_POKEDEX, importPokedex } from '../pokedex.ts';
import { HEARTGOLD_WINDOW_FRAMES, importWindowFrames } from '../ui2d/windows.ts';
import { importHgssSprites } from './sprites.ts';
import { HEARTGOLD_BACKGROUNDS, importHgssBattleArt } from './battle-art.ts';
import { importHgssIntroArt } from './intro.ts';
import { importHgssTitle } from './title.ts';
import { decodeInitScripts, decodeScripts, HEARTGOLD_COMMANDS, resolveScriptId } from '@opensinnoh/vm';

export class HeartGoldImportError extends Error {}

/** The base pack's id and its records' namespace. */
export const HEARTGOLD_PACK = 'heartgold';
export const HEARTGOLD_MANIFEST = { id: HEARTGOLD_PACK, name: 'Pokémon HeartGold (imported from your ROM)', version: '0.1.0', engine: '^1.0.0', dependencies: {}, loadAfter: [] } satisfies PackData['manifest'];

export interface HeartGoldImportOptions {
  /** Convert only New Bark Town's chunk models, prop models and texture sets (faster; other zones lack models). */
  slice?: boolean;
}

/** Counts and anything the importer could not map exactly. */
export interface HeartGoldImportReport {
  rom: string;
  counts: Record<string, number>;
  unknowns: Record<string, string[]>;
  ms: number;
}

/** Fixed tables: `where` the ARM9 (decompressed) or an overlay, at a decompressed offset or a RAM address. */
const TABLES = {
  /** sMapHeaders (src/data/map_headers.h): 540 × 24 bytes. */
  mapHeaders: { where: 'arm9', offset: 0xf6be0, count: 540, size: 24, sha1: '4c0f77d192eb7132c3861ac5b83795db4585ff4d' },
  /** FieldCamera_Create's camera table (overlay 1 ov01_02206478): 17 × 36 bytes. */
  cameras: { where: 1, ram: 0x02206478, count: 17, size: 36, sha1: '62d7897356f71a9c1a406e8bb0e4f8dcb0f9d086' },
  /** The object resource table (overlay 1 ov01_022074A8): {sprite, mmodel, billboard info} until sprite 0xFFFF. */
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
} as const;
/** The decompressed ARM9's RAM address (its load address). */
const ARM9_RAM = 0x02000000;
/** ScrCmd_MartBuy: the tier the badge count reaches (0 → 1, 1–2 → 2, 3–4 → 3, 5–6 → 4, 7 → 5, 8+ → 6), as the fewest badges per tier. */
const MART_TIER_BADGES = [0, 0, 1, 3, 5, 7, 8];

/**
 * OpenSinnoh's own words for the menus' labels HeartGold has no message for (H4): pocket names it draws as pictures,
 * the bag's close row, the options' descriptions (its options screen has none), the mart's count in the bag (two
 * messages there) and the trainer card's date layout.
 */
const HEARTGOLD_OWN_TEXTS: Record<string, string> = {
  pl_msg_00000395_00001: 'MEDICINE',
  pl_msg_00000395_00003: 'TMs & HMs',
  pl_msg_00000395_00007: 'KEY ITEMS',
  Bag_Text_CloseBag: 'CLOSE BAG',
  Bag_Text_CloseBagDescription: 'Close the Bag.',
  Bag_Text_CannotUseNoFishing: 'Nothing seems to be biting here.',
  OptionsMenu_Text_TextSpeedDescription: 'How fast messages are printed.',
  OptionsMenu_Text_BattleSceneDescription: 'Show or skip the move animations\nin battle.',
  OptionsMenu_Text_BattleStyleDescription: 'SHIFT asks whether to switch when\na foe’s next Pokémon comes out.',
  OptionsMenu_Text_SoundModeDescription: 'Stereo or mono sound.',
  OptionsMenu_Text_ButtonModeDescription: 'How the buttons are assigned.',
  OptionsMenu_Text_ButtonModeStartIs_x: 'START = X',
  OptionsMenu_Text_MessageBoxStyleDescription: 'The message window’s frame.',
  OptionsMenu_Text_CloseDescription: 'Back to the game.',
  pl_msg_00000543_00020: 'In Bag: {var 0}',
  TrainerCard_Text_Format_MMDD20YY: '{var 3} {var 4}, 20{var 2}',
};
/** The menus' messages for Platinum's own systems, which HeartGold has none of (reported apart from the empty ones). */
const PLATINUM_ONLY_TEXT = /^(Contest|ContestCommon|ContestResults|Lantern_Contest|Poffin|PoffinCase|PoffinCutscene|RowanIntro|Ribbon_|pl_msg_00000457_|pl_msg_00000464_|pl_msg_00000465_|pl_msg_00000542_|pl_msg_00000543_0001[123]|Bag_Text_(Poffin|Open|Plant)|PartyMenu_Text_PromptCustomBall|PokemonSummary_Text_(Beauty|Coolness|Cuteness|Smartness|Toughness)Enhanced|PokemonSummary_Text_(EatsAnything|FavoriteFood|LabelSheen|LikesIt|NothingChanged|PokemonWontEatMore))/;
/** start_menu.c sStartMenuActions: POKéGEAR's label. */
const START_MENU_POKEGEAR = { bank: 196, msg: 14 };
/** constants/badge.h BADGE_ZEPHYR … BADGE_EARTH. */
const BADGES = ['ZEPHYR', 'HIVE', 'PLAIN', 'FOG', 'STORM', 'MINERAL', 'GLACIER', 'RISING', 'BOULDER', 'CASCADE', 'THUNDER', 'RAINBOW', 'SOUL', 'MARSH', 'VOLCANO', 'EARTH'];
/** The PCs (ScrCmd_500's ov02_0224BF58 looks for room build models 0x21 and 0x8A around the player): their on and off clips. */
const PC_MODELS: ReadonlySet<number> = new Set([0x21, 0x8a]);
/**
 * Behaviours the decomp leaves numbered that the shared field reads by Platinum's name: 0x80 is the counter the facing
 * object is talked to across (FieldSystem_GetFacingObject's sub_0205B700), Platinum's TABLE.
 */
const BEHAVIOUR_NAMES: Readonly<Record<number, string>> = { 0x80: 'TABLE' };
/** Overlay 1 GetDoorSE: a door type's opening and closing sounds (none closes types 2 and 3). */
const DOOR_SOUNDS: Record<number, [string, string | null]> = {
  1: ['SEQ_SE_DP_DOOR_OPEN', 'SEQ_SE_DP_DOOR_CLOSE2'],
  2: ['SEQ_SE_DP_DOOR10', null],
  3: ['SEQ_SE_PL_DOOR_OPEN5', null],
  4: ['SEQ_SE_GS_HIKIDO_OPEN', 'SEQ_SE_GS_HIKIDO_CLOSE'],
};
/** sndseq.h SEQ_GS_EYE_J_SHOUNEN: FieldBGM_GetEyesMeetForTrainer's default. */
const SEQ_GS_EYE_J_SHOUNEN = 1108;

/** The runtime paths (pokeheartgold include/filesystem_files_def.h NARC ids; hgss-import.md §1). */
const PATHS = {
  matrices: '/a/0/4/1',
  events: '/a/0/3/2',
  areas: '/a/0/4/2',
  areaBuild: '/a/0/4/3',
  mapTextures: '/a/0/4/4',
  propTextures: '/a/0/7/0',
  land: '/a/0/6/5',
  anime: '/a/1/0/6',
  mmodel: '/a/0/8/1',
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
/** Room build models whose display lists use skinning (SBC 0x09), which the model codec does not read: not converted, their placements dropped (measured: the only two). */
const UNSUPPORTED_ROOM_MODELS = new Set([146, 147]);
const converts = (kind: 'outdoor' | 'room', i: number) => kind === 'outdoor' || !UNSUPPORTED_ROOM_MODELS.has(i);
/**
 * The slice's zones: MAP_NEW_BARK and its houses (the new game), and the rooms H4's services replay uses (Cherrygrove's
 * Pokémon Center and mart, Route 34's Day Care).
 */
const SLICE_ZONES = /^MAP_(NEW_BARK|CHERRYGROVE_POKE|ROUTE_34_DAYCARE)/;
const MAP_NEW_BARK = 'MAP_NEW_BARK';
/** Where Oak's intro leaves the player (location_backup.c sLocation_PlayerRoom): the bedroom, (6, 6), facing south. */
const PLAYER_ROOM = { zone: 'MAP_NEW_BARK_PLAYER_HOUSE_2F', x: 6, z: 6 };
/** The location names (msg_0279, indexed by map section; message_format.c). */
const LOCATION_BANK = 279;
/** The PC boxes' default names (msg_0024 messages 6–23; NUM_BOXES 18). */
const BOX_NAMES = { bank: 24, first: 6, count: 18 };
/**
 * Elm's starter balls (scrcmd_c.c ScrCmd_PlaceStarterBallsInElmsLab): room build model 0x8D at three positions on the
 * table (world units).
 */
const STARTER_BALLS = { model: 0x8d, positions: [[131, 0, 65], [141, 0, 65], [136, 0, 72]] as [number, number, number][] };
/** Background event types (BgEvent.type): 2 is a hidden item (script_manager.c AllocAndFetchNearbyHiddenItems). */
const BG_KINDS: BgEvent['kind'][] = ['interact', 'sign', 'hidden-item'];
const BG_HIDDEN_ITEM = 2;
/** BgEvent.dir, as on Platinum. */
const BG_DIRS: BgEvent['facing'][] = ['up', 'right', 'left', 'down', 'any', 'horizontal', 'vertical'];
/** FONT_MESSAGE in /a/0/1/6 (include/font.h). */
const MESSAGE_FONT = 1;
/** Bag pockets (include/constants/items.h POCKET_* order, NUM_BAG_* sizes); counts, limits and sorting as Platinum's bag. */
const POCKETS: NewGame['pockets'] = [
  { name: 'items', size: 165, max: 999, sorted: false },
  { name: 'medicine', size: 40, max: 999, sorted: false },
  { name: 'balls', size: 24, max: 999, sorted: false },
  { name: 'tmhms', size: 101, max: 99, sorted: true },
  { name: 'berries', size: 64, max: 999, sorted: true },
  { name: 'mail', size: 12, max: 999, sorted: false },
  { name: 'battle_items', size: 30, max: 999, sorted: false },
  { name: 'key_items', size: 50, max: 999, sorted: false },
];
/** The default names (OpenSinnoh's): the player's when the naming keyboard is left empty; the rival is named in Elm's lab. */
const DEFAULT_NAMES = { player: 'Ethan', rival: 'Silver' };
/** pokeheartgold enum MapType: 1 city/town, 2 route, 3 cave, 4 interior, 5 Pokémon Center (unused). */
const MAP_TYPES: Record<number, Zone['mapType']> = { 1: 'town', 2: 'outdoors', 3: 'cave', 4: 'indoors', 5: 'indoors' };
const OBJECT_DIRS: ObjectEvent['facing'][] = ['up', 'down', 'left', 'right'];
/** Map-local flags (MAPTEMP_FLAG_BASE 1, NUM_MAPTEMP_FLAGS 64), map vars below 0x4020 (VAR_OBJ_0). */
const MAP_FLAGS = { first: 1, last: 0x40 };
const VAR_OBJ_0 = 0x4020;
/** constants/flags.h TRAINER_FLAG_BASE: trainer n's defeated flag is this + n. */
const TRAINER_FLAG_BASE = 0x550;
/** A warp to "where you came from" (the saved dynamic warp), as on Platinum. */
const MAP_DYNAMIC = 4095;
const SPRITE_VAR_0 = 100;
/** The follower sets start at this mmodel member (MMODEL_FOLLOWER_MON_*): their sprites are the follower art's. */
const FOLLOWER_MMODELS = 297;

const PLAYER_SPRITES = {
  walk: { male: 'SPRITE_HERO', female: 'SPRITE_HEROINE' },
  cycle: { male: 'SPRITE_CYCLEHERO', female: 'SPRITE_CYCLEHEROINE' },
  surf: { male: 'SPRITE_SWIMHERO', female: 'SPRITE_SWIMHEROINE' },
  heal: { male: 'SPRITE_POKEHERO', female: 'SPRITE_POKEHEROINE' },
} as const;

export async function importHeartGold(
  romBytes: Uint8Array | HashedRom,
  onProgress: ImportProgress = () => {},
  options: HeartGoldImportOptions = {},
): Promise<{ pack: PackData; assets: Map<string, Uint8Array>; report: HeartGoldImportReport }> {
  const start = Date.now();
  onProgress('verify', 0, 1);
  const sha1 = romBytes instanceof Uint8Array ? await sha1Hex(romBytes) : romBytes.sha1;
  const supported = SUPPORTED_ROMS[sha1];
  if (supported?.base !== 'heartgold') {
    const known = romsOfBase('heartgold').map(([h, r]) => `${r.name} (SHA1 ${h})`);
    throw new HeartGoldImportError(`Unsupported ROM: SHA1 ${sha1}. The HeartGold game needs an untrimmed dump of ${known.join(' or ')}.`);
  }
  const fs = new NitroFs(romBytes);
  if (fs.header.gameCode !== supported.gameCode || fs.header.version !== supported.revision) throw new HeartGoldImportError(`${supported.name}: header says ${fs.header.gameCode} revision ${fs.header.version}`);
  const ns = HEARTGOLD_PACK;
  const names = new HgssNames(namesFile as unknown as HgssNamesFile, ns);
  const chars = charTable(charmapFile as CharmapFile);
  const unknowns: Record<string, string[]> = {};
  const unknown = (kind: string, what: string) => (unknowns[kind] ??= []).push(what);
  const assets = new Map<string, Uint8Array>();

  const arm9 = fs.arm9Code();
  const ov1 = fs.overlays().find((o) => o.id === 1);
  if (!ov1) throw new HeartGoldImportError('no overlay 1');
  const ov1Code = fs.overlayCode(1);
  const table = async (key: keyof typeof TABLES): Promise<Uint8Array> => {
    const t = TABLES[key];
    const [code, at] = t.where === 'arm9' ? [arm9, t.offset] : [ov1Code, t.ram - ov1.ramAddress];
    const bytes = code.subarray(at, at + t.count * t.size);
    const got = await sha1Hex(bytes);
    if (got !== t.sha1) throw new HeartGoldImportError(`ROM table ${key} at ${t.where}:0x${at.toString(16)} has SHA1 ${got}, expected ${t.sha1}`);
    return bytes;
  };
  const headers = readHgssZoneHeaders(await table('mapHeaders'), TABLES.mapHeaders.count);
  if (names.file.zones.length !== headers.length) throw new HeartGoldImportError(`${headers.length} map headers, hgss-names.json lists ${names.file.zones.length}`);
  const zoneIndex = (name: string) => {
    const i = names.file.zones.indexOf(name);
    if (i < 0) throw new HeartGoldImportError(`hgss-names.json has no ${name}`);
    return i;
  };
  onProgress('verify', 1, 1);

  // --- text: every bank, then the engine's Platinum-named UI messages ---
  const bankMembers = readNarc(fs.file(PATHS.text));
  if (bankMembers.length !== names.file.textBanks.length) throw new HeartGoldImportError(`msg has ${bankMembers.length} members, hgss-names.json lists ${names.file.textBanks.length}`);
  const texts: Text[] = [];
  const textBanks: TextBank[] = [];
  const textById = new Map<Id, string>();
  const textStats = { unknownChars: new Map<number, number>() };
  bankMembers.forEach((member, b) => {
    const ids: Id[] = [];
    decodeMessageBank(member).forEach((codes, m) => {
      let text: string;
      try {
        text = decodeText(codes, chars, textStats);
      } catch (e) {
        throw new HeartGoldImportError(`text bank ${b} message ${m}: ${(e as Error).message}`, { cause: e });
      }
      // HeartGold's month name (STRVAR_34 16, a group the decoder keeps raw) is a template slot, as Platinum's.
      text = text.replace(/\{raw 3410 (\d+),0\}/g, '{var $1}');
      const id = names.text(b, m);
      ids.push(id);
      textById.set(id, text);
      texts.push({ id, text });
    });
    textBanks.push({ id: asId(`${ns}:${names.file.textBanks[b]!.stem}`), sourceIndex: b, messages: ids });
    if (b % 50 === 0) onProgress('text', b, bankMembers.length);
  });
  for (const [c, n] of textStats.unknownChars) unknown('char', `0x${c.toString(16)} ×${n}`);
  const bankText = (bank: number, msg: number) => {
    const t = textById.get(names.text(bank, msg));
    if (t === undefined) throw new HeartGoldImportError(`text bank ${bank} has no message ${msg}`);
    return t;
  };
  // The menus name Platinum's messages in the base namespace (packages/menus strings.ts): HeartGold's message with the
  // same English text, OpenSinnoh's own option and objective words, else an empty text (in the report).
  // A message HeartGold words with its slots in another order takes the menu's arguments by `uiTextSlots`.
  const own: Record<string, string> = { ...MODERN_OPTION_TEXTS_EN, ...objectiveTexts('en'), ...HEARTGOLD_OWN_TEXTS };
  for (const [name, text] of Object.entries(own)) texts.push({ id: asId(`${ns}:${name}`), text });
  for (const [name, hg] of Object.entries(names.file.uiTexts)) {
    if (name in own) continue;
    if (hg === null) unknown(PLATINUM_ONLY_TEXT.test(name) ? 'ui-text-platinum-only' : 'ui-text-empty', name);
    const slots = names.file.uiTextSlots[name];
    const text = hg === null ? '' : must(textById.get(asId(`${ns}:${hg}`)), `UI text ${name}: no ${hg}`);
    texts.push({ id: asId(`${ns}:${name}`), text: slots ? text.replace(/\{var (\d+)\}/g, (_, n: string) => `{var ${must(slots[Number(n)], `UI text ${name}: slot ${n}`)}}`) : text });
  }
  onProgress('text', bankMembers.length, bankMembers.length);

  // --- battle records: species, moves, items, trainers, wild encounters (battle-data.ts) ---
  onProgress('data', 0, 1);
  let battle: HgssBattleData;
  try {
    battle = await importHgssBattleData({ fs, names, textBanks, bankText, unknown });
  } catch (e) {
    throw new HeartGoldImportError(`Pokémon data: ${(e as Error).message}`, { cause: e });
  }
  for (const [p, b] of battle.assets) assets.set(p, b);
  // The marts (scrcmd_mart.c): the common mart, whose items come with badges (`minBadges` from the tiers), and the
  // special marts by number (`sourceIndex`), from the ARM9's tables.
  const itemOf = (n: number, where: string): Id => {
    const id = names.item(n);
    if (!battle.items.some((i) => i.id === id)) throw new HeartGoldImportError(`${where}: no item ${n}`);
    return id;
  };
  const tiers = new DataView((await table('martTiers')).slice().buffer);
  const marts: Mart[] = [{ id: asId(`${ns}:MART_COMMON`), items: Array.from({ length: TABLES.martTiers.count }, (_, i) => ({ item: itemOf(tiers.getUint16(i * 4, true), `common mart row ${i}`), minBadges: must(MART_TIER_BADGES[tiers.getUint16(i * 4 + 2, true)], `common mart row ${i}'s tier`) })) }];
  const specials = new DataView((await table('specialMarts')).slice().buffer);
  for (let m = 0; m < TABLES.specialMarts.count; m++) {
    const at = specials.getUint32(m * 4, true) - ARM9_RAM;
    const items: Mart['items'] = [];
    for (let k = at; ; k += 2) {
      const n = arm9[k]! | (arm9[k + 1]! << 8);
      if (n === 0xffff) break;
      if (items.length >= 64) throw new HeartGoldImportError(`special mart ${m}: no end within 64 items`);
      items.push({ item: itemOf(n, `special mart ${m}`), minBadges: 0 });
    }
    marts.push({ id: asId(`${ns}:MART_SPECIAL_${m}`), sourceIndex: m, items });
  }
  // The Pokédex: entries on the species (texts, height and weight, shape, size against the player, footprints); its
  // order is the species' `regionalDex` (johtozukan). No area lists yet (its zukan_enc is read with the Pokégear's map).
  const dex = importPokedex(fs, (bank, msg) => (bankText(bank, msg), names.text(bank, msg)), HEARTGOLD_POKEDEX);
  for (const [p, b] of dex.assets) assets.set(p, b);
  for (const s of battle.species) {
    const entry = s.sourceIndex !== undefined ? dex.entries.get(s.sourceIndex) : undefined;
    if (entry) s.dex = entry;
  }
  // Move animations: the scripts, the particle files (textures as ui2d sheets) and the VM's tables (battle-anim.ts).
  const animSheets = new Sheets(ns);
  let anims: Awaited<ReturnType<typeof importHgssBattleAnims>>;
  try {
    anims = await importHgssBattleAnims(fs, new Map(battle.moves.map((m) => [m.sourceIndex!, m.id])), animSheets, unknown);
  } catch (e) {
    throw new HeartGoldImportError(`battle animations: ${(e as Error).message}`, { cause: e });
  }
  for (const [p, b] of animSheets.assets) assets.set(p, b);
  // The battle scene's art: backgrounds, platforms, healthboxes, the touch screen's buttons, Pokémon and trainers (battle-art.ts).
  let battleArt: Awaited<ReturnType<typeof importHgssBattleArt>>;
  try {
    battleArt = await importHgssBattleArt(fs, Array.from({ length: names.file.species.length }, (_, i) => names.species(i)), names.file.trainerClasses.map((_, i) => names.trainerClass(i)));
  } catch (e) {
    throw new HeartGoldImportError(`battle art: ${(e as Error).message}`, { cause: e });
  }
  for (const [p, b] of battleArt.assets) assets.set(p, b);
  onProgress('data', 1, 1);

  // --- sound: the whole archive and a cry per species (banks 1–493, as Platinum's); zone music by id. The sequences
  // keep HeartGold's own numbers (`sourceIndex`: what its scripts and move animations name); the engine's own sounds,
  // named by Platinum's numbers, go through the new game's table (`NewGame.sounds`, hgss-names.json `engineSounds`).
  const sound = importSound(fs, Array.from({ length: names.file.species.length }, (_, i) => names.species(i)), (done, total) => onProgress('sound', done, total), { path: PATHS.sdat, ns });
  const sequenceIds = new Set(sound.sequences.map((q) => q.id));
  const engineSounds: Record<string, Id> = {};
  for (const [key, name] of Object.entries(names.file.engineSounds)) {
    const id = asId(`${ns}:${name}`);
    if (!sequenceIds.has(id)) throw new HeartGoldImportError(`engine sound ${key}: no sequence ${name} in the sound archive`);
    engineSounds[key] = id;
  }
  // A door's sounds by its type (the animation list's door byte; overlay 1 GetDoorSE), as HeartGold's own numbers.
  const seqNumber = (name: string) => must(sound.sequences.find((q) => q.id === `${ns}:${name}`)?.sourceIndex, `sequence ${name}`);
  const doorSoundsOf = (type: number, where: string): { open: number; close: number } => {
    const names = DOOR_SOUNDS[type];
    if (!names) throw new HeartGoldImportError(`${where}: door type ${type} has no sounds (GetDoorSE knows 1–4)`);
    return { open: seqNumber(names[0]), close: names[1] ? seqNumber(names[1]) : 0 };
  };
  // The eyes-meet music by class (FieldBGM_GetEyesMeetForTrainer: Johto's column; SEQ_GS_EYE_J_SHOUNEN when the class has no row).
  const eyes = await table('eyesMeet');
  const eyesByClass = new Map<Id, number>();
  for (let i = 0; i < TABLES.eyesMeet.count; i++) eyesByClass.set(names.trainerClass(eyes[i * 6]! | (eyes[i * 6 + 1]! << 8)), eyes[i * 6 + 2]! | (eyes[i * 6 + 3]! << 8));
  const trainers = battle.trainers.map((t) => ({ ...t, encounterBgm: sound.music(eyesByClass.get(t.class) ?? SEQ_GS_EYE_J_SHOUNEN, `${t.id} eyes-meet music`)! }));

  // --- areas, lights, cameras ---
  const areaData: HgssAreaData[] = readNarc(fs.file(PATHS.areas)).map((m, i) => {
    try {
      return readHgssAreaData(m);
    } catch (e) {
      throw new HeartGoldImportError(`area ${i}: ${(e as Error).message}`, { cause: e });
    }
  });
  const lightMembers = readNarc(fs.file(PATHS.arealight));
  // AreaDataManager's outdoor lighting (ov01_021FBA00: a light kind other than 0) is arealight 0 and 3, as on Platinum.
  const lights: Light[] = lightMembers.map((m, i) => lightRecord(m, names.numbered('light', i), i, i === 0 || i === 3));
  const kindOf = (outdoor: boolean): 'outdoor' | 'room' => (outdoor ? 'outdoor' : 'room');
  const areas: Area[] = areaData.map((a, i) => {
    if (a.light >= lights.length) throw new HeartGoldImportError(`area ${i}: light ${a.light} outside arealight (${lights.length})`);
    if (a.propAnimations !== null) unknown('area-prop-animations', `area ${i}: prop animation file ${a.propAnimations} not read`);
    return {
      id: names.numbered('area', i),
      sourceIndex: i,
      light: names.numbered('light', a.light),
      mapTextures: asId(`${ns}:textures/map/${a.mapTextureSet}`),
      propTextures: asId(`${ns}:textures/build/${a.propSet}`),
    };
  });
  const cameras: Camera[] = readHgssCameras(await table('cameras'), TABLES.cameras.count).map((c, i) => {
    if (c.offset.some((v) => v !== 0)) unknown('camera-offset', `camera ${i}: target offset ${c.offset.join(', ')} not applied`);
    return { id: names.numbered('camera', i), sourceIndex: i, distance: c.distance, angle: c.angle, projection: c.projection, fovY: c.fovYHalf * 2, near: c.near, far: c.far };
  });

  // --- sprites (hgss/sprites.ts): every overworld set but the followers', and every sprite an object names ---
  const resources = readObjectResources(await table('objectResources'));
  const eventMembers = readNarc(fs.file(PATHS.events));
  const events = headers.map((h, zi) => {
    const raw = eventMembers[h.events];
    if (!raw) throw new HeartGoldImportError(`map ${zi}: no event member ${h.events}`);
    try {
      return readZoneEvents(raw);
    } catch (e) {
      throw new HeartGoldImportError(`map ${zi} events ${h.events}: ${(e as Error).message}`, { cause: e });
    }
  });
  const spriteIds = new Set(resources.filter((r) => r.mmodel < FOLLOWER_MMODELS).map((r) => r.sprite));
  for (const ev of events) for (const o of ev.objects) if (o.gfx < SPRITE_VAR_0 || o.gfx >= SPRITE_VAR_0 + 16) spriteIds.add(o.gfx);
  const mm = readNarc(fs.file(PATHS.mmodel));
  const spriteImport = importHgssSprites(
    mm,
    { resources, billboards: readBillboardInfos(await table('billboardInfos')), sequences: readSequenceMembers(await table('sequenceMembers')), overlay: { code: ov1Code, ram: ov1.ramAddress } },
    spriteIds,
    ns,
    (s) => names.sprite(s),
    unknown,
  );
  for (const [p, b] of spriteImport.assets) assets.set(p, b);
  const sprites = spriteImport.sprites;
  onProgress('sprites', 1, 1);

  // --- zones ---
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
  for (const tr of battle.trainers) needFlag(TRAINER_FLAG_BASE + tr.sourceIndex!);
  for (const [i] of names.varNames) needVar(i);
  // --- scripts: every script file (map files with their map's bank), names from hgss-names.json ---
  onProgress('scripts', 0, 1);
  const scriptMembers = readNarc(fs.file(PATHS.scripts));
  if (scriptMembers.length !== HEARTGOLD_COMMANDS.scriptFiles.length || HEARTGOLD_COMMANDS.scriptFiles.some((f, m) => f !== names.file.scripts[m])) throw new HeartGoldImportError('the vm command table and hgss-names.json disagree on scr_seq file names');
  const mapTextBanks = new Map<number, number>();
  for (const h of headers) if (!mapTextBanks.has(h.scripts)) mapTextBanks.set(h.scripts, h.textBank);
  const decoded = decodeScripts({ members: scriptMembers, mapTextBanks, table: HEARTGOLD_COMMANDS, names: { text: (b, m) => names.text(b, m), flag: needFlag, var: needVar } });
  onProgress('scripts', 1, 1);
  // Script ids resolve as on the DS (script_manager.c LoadScriptsAndMessagesByMapId): a global range's file, else the
  // map's own file (id − 1). An id whose entry the file does not have is reported and dropped.
  const ids = HEARTGOLD_COMMANDS.scriptIds!;
  const labelFor = (scriptId: number, mapMember: number | null, where: string): Id | undefined => {
    if (scriptId === 0) return undefined;
    const ref = resolveScriptId(scriptId, mapMember, HEARTGOLD_COMMANDS);
    const label = asId(HEARTGOLD_COMMANDS.entryLabel(HEARTGOLD_COMMANDS.scriptFiles[ref.member]!, ref.entry));
    if (decoded.ir.labels[label]) return label;
    unknown('dangling-script', `${where}: script ${scriptId} → ${label} (dropped)`);
    return undefined;
  };
  const globalLabel = (scriptId: number, what: string): Id => {
    const label = labelFor(scriptId, null, what);
    if (!label) throw new HeartGoldImportError(`${what}: script ${scriptId} has no label`);
    return label;
  };
  const weatherValues = new Set<number>();
  const zones: Zone[] = headers.map((h, zi) => {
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
      if (!facing) throw new HeartGoldImportError(`${where('bg', i)}: facing ${b.facing}`);
      bgs.push({ label, kind: BG_KINDS[b.type] ?? 'other', sourceType: b.type, x: b.x, z: b.z, y: b.y, facing });
    });
    const coords: CoordEvent[] = ev.coords.flatMap((c, i) => {
      const label = labelFor(c.script, h.scripts, where('coord', i));
      if (!label) return c.script === 0 ? (unknown('coord-no-script', where('coord', i)), []) : [];
      return [{ label, x: c.x, z: c.z, width: c.width, length: c.length, y: c.y, var: needVar(c.var), value: c.value }];
    });
    const init = decodeInitScripts(must(scriptMembers[h.initScripts], `${zid} level scripts ${h.initScripts}`), h.scripts, { var: needVar }, HEARTGOLD_COMMANDS);
    for (const k of ['onLoad', 'onTransition', 'onResume'] as const) if (init[k] && !decoded.ir.labels[init[k]]) throw new HeartGoldImportError(`${zid} ${k}: ${init[k]} is no label`);
    const onFrame = init.onFrame.map((row, i) => {
      if (typeof row.value !== 'number') throw new HeartGoldImportError(`${zid} onFrame ${i}: compares with a var`);
      if (!decoded.ir.labels[row.label]) throw new HeartGoldImportError(`${zid} onFrame ${i}: ${row.label} is no label`);
      return { var: row.var, value: row.value, label: row.label };
    });
    const objects: ObjectEvent[] = ev.objects.map((o, i) => {
      const facing = OBJECT_DIRS[o.dir];
      if (!facing) throw new HeartGoldImportError(`${zid} object ${i}: direction ${o.dir}`);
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
    const warps: WarpEvent[] = ev.warps.map((w, i) => {
      if (w.destZone === MAP_DYNAMIC) return { x: w.x, z: w.z, toZone: 'dynamic' as const, toWarp: w.destWarp };
      if (w.destZone >= headers.length) throw new HeartGoldImportError(`${zid} warp ${i}: destination map ${w.destZone}`);
      return { x: w.x, z: w.z, toZone: names.zone(w.destZone), toWarp: w.destWarp };
    });
    const mapType = MAP_TYPES[h.mapType] ?? 'other';
    if (!MAP_TYPES[h.mapType]) unknown('map-type', `${zid}: ${h.mapType} imported as other`);
    if (h.camera >= cameras.length) throw new HeartGoldImportError(`${zid}: camera ${h.camera} outside the table`);
    if (h.area >= areas.length) throw new HeartGoldImportError(`${zid}: area ${h.area} outside area data`);
    weatherValues.add(h.weather);
    if (h.encounters !== null && h.encounters >= battle.encounters.length) throw new HeartGoldImportError(`${zid}: encounter table ${h.encounters} outside g_enc_data`);
    const backdrop = HEARTGOLD_BACKGROUNDS[h.battleBg];
    if (!backdrop) throw new HeartGoldImportError(`${zid}: battle background ${h.battleBg} is not a BattleBg`);
    return {
      id: zid,
      sourceIndex: zi,
      name: bankText(LOCATION_BANK, h.mapSection),
      matrix: names.numbered('matrix', h.matrix),
      area: names.numbered('area', h.area),
      camera: names.numbered('camera', h.camera),
      mapType,
      follow: h.follow,
      weather: names.weather(h.weather),
      music: { day: sound.music(h.music.day, `${zid} day music`), night: sound.music(h.music.night, `${zid} night music`) },
      flags: { bike: h.bike, running: h.running, escapeRope: h.escapeRope, fly: h.fly },
      battleBackground: asId(`${ns}:BACKGROUND_${backdrop}`),
      ...(h.encounters !== null ? { encounters: names.encounters(h.encounters) } : {}),
      mapScripts: { ...(init.onLoad ? { onLoad: init.onLoad } : {}), ...(init.onTransition ? { onTransition: init.onTransition } : {}), ...(init.onResume ? { onResume: init.onResume } : {}), onFrame },
      events: { bgs, objects, warps, coords },
    };
  });
  onProgress('zones', zones.length, zones.length);
  const weathers: Weather[] = [...weatherValues].sort((a, b) => a - b).map((v) => {
    const name = names.weatherNames.get(v)?.replace(/^WEATHER_/, '') ?? String(v);
    if (v !== 0) unknown('weather-effects', `weather ${v} (${name}): its effects are not read yet`);
    return { id: names.weather(v), sourceIndex: v, name };
  });

  // --- maps: matrices, then which build archive each chunk's props index (its zones' areas) ---
  const matrixMembers = readNarc(fs.file(PATHS.matrices));
  const rawMatrices = matrixMembers.map((m, i) => {
    try {
      return readMapMatrix(m);
    } catch (e) {
      throw new HeartGoldImportError(`matrix ${i}: ${(e as Error).message}`, { cause: e });
    }
  });
  const matrices: Matrix[] = rawMatrices.map((mx, i) => ({
    id: names.numbered('matrix', i),
    sourceIndex: i,
    width: mx.width,
    height: mx.height,
    chunks: mx.chunks.map((c) => (c === null ? null : names.numbered('chunk', c))),
    ...(mx.zones
      ? {
          zones: mx.zones.map((z) => {
            if (z < headers.length) return names.zone(z);
            unknown('matrix-zone', `matrix ${i}: cell zone ${z} imported as null`);
            return null;
          }),
        }
      : {}),
    ...(mx.altitudes ? { altitudes: mx.altitudes } : {}),
  }));
  /** The chunks a map draws: its matrix cells, only those of its own zone where the matrix names zones per cell. */
  const chunksOfZone = (zi: number): number[] => {
    const mx = rawMatrices[headers[zi]!.matrix];
    if (!mx) throw new HeartGoldImportError(`${names.zone(zi)}: matrix ${headers[zi]!.matrix} outside the matrices`);
    return mx.chunks.flatMap((c, k) => (c === null || (mx.zones && mx.zones[k] !== zi) ? [] : [c]));
  };
  const chunkKind = new Map<number, 'outdoor' | 'room'>();
  headers.forEach((h, zi) => {
    const kind = kindOf(areaData[h.area]!.outdoor);
    for (const c of chunksOfZone(zi)) {
      const had = chunkKind.get(c);
      if (had && had !== kind) unknown('chunk-kind', `chunk ${c}: in ${had} and ${kind} areas (${had} kept)`);
      else chunkKind.set(c, kind);
    }
  });
  const landMembers = readNarc(fs.file(PATHS.land));
  // A door is a build model whose animation list has its door byte (MapPropAnimListFile offset 4; the field's door search,
  // ov01_021E90DC, opens the colliding prop that has it): clips 0 and 1 open and close it.
  const archiveOf = (kind: 'outdoor' | 'room'): BuildArchive => {
    const animeList = readNarc(fs.file(BUILD[kind].list));
    const doors = new Set(animeList.flatMap((l, i) => (l.length >= 8 && l[4] !== 0 ? [i] : [])));
    return { kind, listIdsAt: 8, doors, ...(kind === 'room' ? { pcs: PC_MODELS } : {}), files: readNarc(fs.file(BUILD[kind].models)), animeList, matShp: readMatShp(fs.file(BUILD[kind].matShp)) };
  };
  const archives = { outdoor: archiveOf('outdoor'), room: archiveOf('room') };
  const propId = (kind: 'outdoor' | 'room', i: number) => asId(`${ns}:prop/${kind}/${i}`);
  const soundplates = { chunks: 0, bytes: 0 };
  const chunks: Chunk[] = landMembers.map((m, i) => {
    let land;
    try {
      land = readHgssLandData(m);
    } catch (e) {
      throw new HeartGoldImportError(`land ${i}: ${(e as Error).message}`, { cause: e });
    }
    if (land.soundplate.length) {
      soundplates.chunks++;
      soundplates.bytes += land.soundplate.length;
    }
    const kind = chunkKind.get(i);
    if (!kind && land.props.length) unknown('chunk-unused', `chunk ${i}: no map draws it; its ${land.props.length} props are not placed`);
    if (i % 100 === 0) onProgress('maps', i, landMembers.length);
    return {
      id: names.numbered('chunk', i),
      sourceIndex: i,
      tiles: land.tiles,
      model: asId(`${ns}:MODEL_LAND_${i}`),
      props: !kind
        ? []
        : land.props.flatMap((p) => {
            if (p.model < 0 || p.model >= archives[kind].files.length) throw new HeartGoldImportError(`land ${i}: prop model ${p.model} outside the ${kind} build models (${archives[kind].files.length})`);
            if (!converts(kind, p.model)) {
              unknown('prop-unsupported', `land ${i}: ${kind} model ${p.model} not placed (skinned display list)`);
              return [];
            }
            return [{ prop: propId(kind, p.model), position: p.position, rotation: p.rotation, scale: p.scale }];
          }),
      terrain: land.terrain,
    };
  });
  if (soundplates.chunks) unknown('soundplates', `${soundplates.chunks} chunks carry a soundplate payload (${soundplates.bytes} bytes): kept out, its meaning is not read yet`);
  onProgress('maps', landMembers.length, landMembers.length);
  
  // --- models and textures (assets/index.ts): land chunks, build models, their texture sets ---
  const slice = new Set<number>();
  if (options.slice) {
    const newBark = names.file.zones.flatMap((n, i) => (SLICE_ZONES.test(n) ? [i] : []));
    for (const zi of newBark) for (const c of chunksOfZone(zi)) slice.add(c);
    // The overworld chunks around New Bark show at its edges.
    const world = rawMatrices[headers[zoneIndex(MAP_NEW_BARK)]!.matrix]!;
    world.chunks.forEach((c, k) => {
      if (c === null || world.zones?.[k] !== zoneIndex(MAP_NEW_BARK)) return;
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          const x = (k % world.width) + dx;
          const z = Math.floor(k / world.width) + dz;
          const n = x >= 0 && z >= 0 && x < world.width && z < world.height ? world.chunks[z * world.width + x] : null;
          if (n !== null && n !== undefined) slice.add(n);
        }
    });
  }
  const sliceAreas = options.slice ? [...new Set(headers.flatMap((h, zi) => (SLICE_ZONES.test(names.file.zones[zi]!) ? [h.area] : [])))] : null;
  const usedAreas = sliceAreas ?? [...new Set(headers.map((h) => h.area))];
  const chunkIds = options.slice ? [...slice].sort((a, b) => a - b) : landMembers.map((_, i) => i);
  const mapSetIds = [...new Set(usedAreas.map((a) => areaData[a]!.mapTextureSet))].sort((a, b) => a - b);
  const areaBuild = readNarc(fs.file(PATHS.areaBuild));
  const propSetMembers = readNarc(fs.file(PATHS.propTextures));
  const propSets = new Map<number, 'outdoor' | 'room'>();
  for (const a of usedAreas) {
    const { propSet, outdoor } = areaData[a]!;
    const had = propSets.get(propSet);
    if (had && had !== kindOf(outdoor)) throw new HeartGoldImportError(`prop set ${propSet}: used by outdoor and room areas`);
    propSets.set(propSet, kindOf(outdoor));
  }
  const listOf = (set: number): number[] => {
    const b = areaBuild[set];
    if (!b) throw new HeartGoldImportError(`area_build has no list ${set}`);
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
  const mapSetMembers = readNarc(fs.file(PATHS.mapTextures));
  const mapSets: Tex0[] = [];
  for (const i of mapSetIds) mapSets[i] = must(readTex0(must(mapSetMembers[i], `map texture set ${i}`)), `map texture set ${i}: no TEX0`);
  const land = importLandAssets({
    ns,
    land: landMembers,
    landModel: (member) => readHgssLandData(member).model,
    mapSets,
    swaps: readNarc(fs.file(PATHS.fldtanime)),
    chunkIds,
    mapSetIds,
    staleVertexCounts: STALE_VERTEX_COUNTS,
    sliceChunks: options.slice ? (setId) => chunkIds.filter((c) => usedAreas.some((a) => areaData[a]!.mapTextureSet === setId && headers.some((h, zi) => h.area === a && chunksOfZone(zi).includes(c)))) : null,
    assets,
    warn,
  });
  onProgress('models', 1, 2);
  const listed = new Map<'outdoor' | 'room', Set<number>>([['outdoor', new Set()], ['room', new Set()]]);
  for (const [set, kind] of propSets) for (const m of listOf(set)) if (converts(kind, m)) listed.get(kind)!.add(m);
  /** An areabm_texset member; a placeholder (no BTX0) leaves the props to their own embedded textures. */
  const propTextureSet = (set: number): Tex0 | null => {
    const b = must(propSetMembers[set], `areabm_texset ${set}`);
    if (String.fromCharCode(...b.subarray(0, 4)) === 'BTX0') return readTex0(b);
    unknown('prop-texture-placeholder', `areabm_texset ${set}: a ${b.length}-byte placeholder, the props use their own textures`);
    return null;
  };
  const build = importBuildAssets({
    ns,
    anime: readNarc(fs.file(PATHS.anime)),
    archives: (['outdoor', 'room'] as const).map((kind) => ({ archive: archives[kind], ids: [...listed.get(kind)!].sort((a, b) => a - b) })),
    propSets: [...propSets].sort((a, b) => a[0] - b[0]).map(([set, kind]) => ({ set, tex0: propTextureSet(set), archive: archives[kind], models: listOf(set).filter((m) => converts(kind, m)) })),
    platinumSpecials: false,
    assets,
    warn,
  });
  writeSetIndexes(assets);
  onProgress('models', 2, 2);
  const props: Prop[] = (['outdoor', 'room'] as const).flatMap((kind) =>
    archives[kind].files.flatMap((_, i) => {
      // Props of the models an area lists (what converts); a slice lists New Bark's only, as Platinum's slice does its own.
      if (!converts(kind, i) || (!options.slice && !listed.get(kind)!.has(i))) return [];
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
  for (const b of Object.keys(ids.tileBehaviors)) if (!tileBehaviors.some((t) => t.name === b)) throw new HeartGoldImportError(`tile behaviour ${b} is not in hgss-names.json`);
  unknown('field-moves', 'the facing-tile field moves (Surf, Waterfall, Rock Climb, Headbutt, Whirlpool) are not wired yet');

  // --- the message font, the title, the new game ---
  const font = importFont(must(readNarc(fs.file(PATHS.font))[MESSAGE_FONT], 'the message font'), chars, { id: asId(`${ns}:FONT_MESSAGE`), atlas: asId(`${ns}:fonts/message.png`) });
  assets.set('fonts/message.png', font.png);
  for (const [p, b] of sound.assets) assets.set(p, b);
  const spriteOf = (name: string): Id => {
    const id = asId(`${ns}:${name}`);
    if (!sprites.some((s) => s.id === id && !('model' in s))) throw new HeartGoldImportError(`player sprite ${name} did not convert`);
    return id;
  };
  const starterBall = propId('room', STARTER_BALLS.model);
  if (!props.some((p) => p.id === starterBall)) throw new HeartGoldImportError(`the starter ball (room model ${STARTER_BALLS.model}) is no prop of Elm's lab`);
  // The new game starts in the player's bedroom, where Oak's intro leaves the player.
  const room = zoneIndex(PLAYER_ROOM.zone);
  const flagNamed = (name: string): Id => {
    const i = [...names.flagNames].find(([, n]) => n === name)?.[0];
    if (i === undefined) throw new HeartGoldImportError(`hgss-names.json has no flag ${name}`);
    return needFlag(i);
  };
  const newGame: NewGame = {
    id: asId(`${ns}:NEW_GAME`),
    zone: names.zone(room),
    x: PLAYER_ROOM.x,
    z: PLAYER_ROOM.z,
    facing: 'down',
    money: 3000,
    label: globalLabel(ids.newGame, 'the new game'),
    trainerApproach: globalLabel(ids.trainerApproach, 'the approaching trainer'),
    repelWoreOff: globalLabel(ids.repelWoreOff, 'Repel wore off'),
    hatchEgg: globalLabel(ids.hatchEgg, 'hatch egg'),
    names: { ...DEFAULT_NAMES },
    gender: 'male',
    intro: 'oak',
    sounds: engineSounds,
    playerSprite: { male: spriteOf(PLAYER_SPRITES.walk.male), female: spriteOf(PLAYER_SPRITES.walk.female) },
    playerCycleSprite: { male: spriteOf(PLAYER_SPRITES.cycle.male), female: spriteOf(PLAYER_SPRITES.cycle.female) },
    playerSurfSprite: { male: spriteOf(PLAYER_SPRITES.surf.male), female: spriteOf(PLAYER_SPRITES.surf.female) },
    // SetAvatarBits PLAYER_TRANSITION_HEAL: the player handing over the Pokémon at the counter.
    playerHealSprite: { male: spriteOf(PLAYER_SPRITES.heal.male), female: spriteOf(PLAYER_SPRITES.heal.female) },
    messageFont: font.record.id,
    pockets: POCKETS.map((p) => ({ ...p })),
    boxNames: Array.from({ length: BOX_NAMES.count }, (_, b) => {
      bankText(BOX_NAMES.bank, BOX_NAMES.first + b);
      return names.text(BOX_NAMES.bank, BOX_NAMES.first + b);
    }),
    pokeBall: battle.pokeBall,
    premierBall: battle.premierBall,
    pokedexUnknown: dex.unknown,
    // start_menu.c: BAG, the trainer card, SAVE and OPTIONS once their FLAG_GOT_* is set (CheckGotMenuIconI), POKéGEAR
    // with FLAG_GOT_POKEGEAR, named by msg_0196_00014.
    startMenu: {
      bag: flagNamed('FLAG_GOT_BAG'),
      trainerCard: flagNamed('FLAG_GOT_TRAINER_CARD'),
      save: flagNamed('FLAG_GOT_SAVE_BUTTON'),
      options: flagNamed('FLAG_GOT_OPTIONS_BUTTON'),
      pokegear: { flag: flagNamed('FLAG_GOT_POKEGEAR'), label: (bankText(START_MENU_POKEGEAR.bank, START_MENU_POKEGEAR.msg), names.text(START_MENU_POKEGEAR.bank, START_MENU_POKEGEAR.msg)) },
    },
    // The trainer card's stars (sub_020691E8): the game cleared, and flags 0xF1 and 0x184 (unnamed in the decomp).
    cardStarFlags: [flagNamed('FLAG_GAME_CLEAR'), flagNamed('FLAG_UNK_0F1'), flagNamed('FLAG_UNK_184')],
    // constants/badge.h: Johto's eight, then Kanto's.
    badges: BADGES.map((b) => asId(`${ns}:BADGE_${b}`)),
    starterBalls: { prop: starterBall, positions: STARTER_BALLS.positions.map((p) => [...p]) },
  };
  // --- the title and Oak's intro ---
  const title = importHgssTitle(fs, ns);
  for (const [p, b] of title.assets) assets.set(p, b);
  if (!sound.sequences.some((q) => q.id === title.titleScreen.music)) throw new HeartGoldImportError(`the title's music ${title.titleScreen.music} is not in the sound archive`);
  const sheets = new Sheets(ns);
  importHgssIntroArt(fs, sheets);
  // The window frames (gs_winframe): the message boxes (the options' FRAME, the battle textbox) and the standard frames.
  importWindowFrames(fs, sheets, HEARTGOLD_WINDOW_FRAMES);
  for (const [p, b] of sheets.assets) assets.set(p, b);
  const titleScreen: TitleScreen = title.titleScreen;

  const registries = {
    zones,
    matrices,
    chunks,
    areas,
    lights,
    weathers,
    tileBehaviors,
    props,
    cameras,
    models: [...land.models, ...build.models, ...title.models],
    textureAnimations: [...land.textureAnimations, ...build.textureAnimations],
    sprites,
    fonts: [font.record],
    texts,
    textBanks: [...textBanks, ...battle.textBanks],
    species: battle.species,
    moves: battle.moves,
    abilities: battle.abilities,
    types: battle.types,
    natures: battle.natures,
    growthRates: battle.growthRates,
    items: battle.items,
    marts,
    trainers,
    encounters: battle.encounters,
    aiScripts: battle.aiScripts,
    ui2d: [...animSheets.records, ...battleArt.ui2d, ...sheets.records],
    pokemonSprites: battleArt.pokemonSprites,
    trainerSprites: battleArt.trainerSprites,
    battleBackgrounds: battleArt.battleBackgrounds,
    battleTerrains: battleArt.battleTerrains,
    battleAnimations: anims.battleAnimations,
    particleSystems: anims.particleSystems,
    battleAnimData: anims.battleAnimData,
    flags,
    vars,
    newGame: [newGame],
    movements: decoded.movements,
    titleScreens: [titleScreen],
    sequences: sound.sequences,
    soundBanks: sound.soundBanks,
    waveArchives: sound.waveArchives,
    soundPlayers: sound.soundPlayers,
    cries: sound.cries,
  };
  const pack: PackData = {
    manifest: { ...HEARTGOLD_MANIFEST, dependencies: {}, loadAfter: [] },
    registries: registries as unknown as Record<string, RegistryRecord[]>,
    scripts: decoded.ir,
    patches: [],
    remove: [],
    provenance: 'rom-derived',
  };
  for (const [w, n] of assetWarnings) unknown('asset', `${w} ×${n}`);
  const counts = Object.fromEntries(Object.entries(registries).map(([k, v]) => [k, v.length]));
  counts.objects = zones.reduce((n, z) => n + z.events.objects.length, 0);
  counts.warps = zones.reduce((n, z) => n + z.events.warps.length, 0);
  counts.assets = assets.size;
  counts.labels = Object.keys(decoded.ir.labels).length;
  return { pack, assets, report: { rom: supported.id, counts, unknowns, ms: Date.now() - start } };
}

function must<T>(v: T | null | undefined, what: string): T {
  if (v === null || v === undefined) throw new HeartGoldImportError(`missing ${what}`);
  return v;
}
