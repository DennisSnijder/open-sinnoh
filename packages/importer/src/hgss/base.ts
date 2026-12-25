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
 * The field, the scripts and the texts are the `hgss` add-on's too (field.ts, texts.ts: one reader, two namespaces).
 */
import type { Mart, NewGame, Text, TitleScreen } from '@opensinnoh/contracts';
import { asId, type Id, type PackData, type RegistryRecord } from '@opensinnoh/core';
import { NitroFs, readNarc, romsOfBase, sha1Hex, SUPPORTED_ROMS, type HashedRom } from '@opensinnoh/nds';
import { importFont } from '@opensinnoh/text';
import charmapFile from '../../data/charmap.json' with { type: 'json' };
import namesFile from '../../data/hgss-names.json' with { type: 'json' };
import { charTable, type CharmapFile } from '../names.ts';
import { objectiveTexts } from '../objectives.ts';
import { MODERN_OPTION_TEXTS_EN, type ImportProgress } from '../platinum.ts';
import { importSound } from '../sound.ts';
import { ARM9_RAM, HGSS_PATHS, HGSS_TABLES, HgssRomTables, importHgssField, LOCATION_BANK } from './field.ts';
import { HgssNames, type HgssNamesFile } from './names.ts';
import { importHgssBattleData, type HgssBattleData } from './battle-data.ts';
import { importHgssBattleAnims } from './battle-anim.ts';
import { Sheets } from '../ui2d/sheets.ts';
import { HEARTGOLD_POKEDEX, importPokedex } from '../pokedex.ts';
import { HEARTGOLD_WINDOW_FRAMES, importWindowFrames } from '../ui2d/windows.ts';
import { HEARTGOLD_BACKGROUNDS, importHgssBattleArt } from './battle-art.ts';
import { importHgssIntroArt } from './intro.ts';
import { importHgssTitle } from './title.ts';
import { importHgssTexts } from './texts.ts';
import { HEARTGOLD_COMMANDS } from '@opensinnoh/vm';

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

/** ScrCmd_MartBuy: the tier the badge count reaches (0 → 1, 1–2 → 2, 3–4 → 3, 5–6 → 4, 7 → 5, 8+ → 6), as the fewest badges per tier. */
export const MART_TIER_BADGES = [0, 0, 1, 3, 5, 7, 8];

/**
 * OpenSinnoh's own words for the menus' labels HeartGold has no message for (H4): pocket names it draws as pictures,
 * the bag's close row, three of the Box's questions,
 * the options' descriptions (its options screen has none), the mart's count in the bag (two messages there) and the
 * trainer card's date layout.
 */
const HEARTGOLD_OWN_TEXTS: Record<string, string> = {
  pl_msg_00000395_00001: 'MEDICINE',
  pl_msg_00000395_00003: 'TMs & HMs',
  pl_msg_00000395_00007: 'KEY ITEMS',
  Bag_Text_CloseBag: 'CLOSE BAG',
  Bag_Text_CloseBagDescription: 'Close the Bag.',
  Bag_Text_CannotUseNoFishing: 'Nothing seems to be biting here.',
  BoxText_JumpToBox: 'Go to which Box?',
  BoxText_PickTheme: 'Pick a theme.',
  BoxText_GiveToMon: 'Give it to a Pokémon?',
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
const PLATINUM_ONLY_TEXT = /^(Contest|ContestCommon|ContestResults|Lantern_Contest|Poffin|PoffinCase|PoffinCutscene|RowanIntro|Ribbon_|pl_msg_00000457_|pl_msg_00000464_|pl_msg_00000465_|pl_msg_00000542_|pl_msg_00000543_0001[123]|Bag_Text_(Poffin|Open|Plant|CheckTag)|PartyMenu_Text_PromptCustomBall|PokemonSummary_Text_(Beauty|Coolness|Cuteness|Smartness|Toughness)Enhanced|PokemonSummary_Text_(EatsAnything|FavoriteFood|LabelSheen|LikesIt|NothingChanged|PokemonWontEatMore))/;
/** start_menu.c sStartMenuActions: POKéGEAR's label. */
const START_MENU_POKEGEAR = { bank: 196, msg: 14 };
/** constants/badge.h BADGE_ZEPHYR … BADGE_EARTH. */
const BADGES = ['ZEPHYR', 'HIVE', 'PLAIN', 'FOG', 'STORM', 'MINERAL', 'GLACIER', 'RISING', 'BOULDER', 'CASCADE', 'THUNDER', 'RAINBOW', 'SOUL', 'MARSH', 'VOLCANO', 'EARTH'];
/** sndseq.h SEQ_GS_EYE_J_SHOUNEN: FieldBGM_GetEyesMeetForTrainer's default. */
export const SEQ_GS_EYE_J_SHOUNEN = 1108;

/**
 * The slice's zones: MAP_NEW_BARK and its houses (the new game), and the rooms H4's services replay uses (Cherrygrove's
 * Pokémon Center and mart, Route 34's Day Care).
 */
const SLICE_ZONES = /^MAP_(NEW_BARK|CHERRYGROVE_POKE|ROUTE_34_DAYCARE)/;
const MAP_NEW_BARK = 'MAP_NEW_BARK';
/** Where Oak's intro leaves the player (location_backup.c sLocation_PlayerRoom): the bedroom, (6, 6), facing south. */
const PLAYER_ROOM = { zone: 'MAP_NEW_BARK_PLAYER_HOUSE_2F', x: 6, z: 6 };
/** The PC boxes' default names (msg_0024 messages 6–23; NUM_BOXES 18). */
const BOX_NAMES = { bank: 24, first: 6, count: 18 };
/**
 * Elm's starter balls (scrcmd_c.c ScrCmd_PlaceStarterBallsInElmsLab): room build model 0x8D at three positions on the
 * table (world units).
 */
export const STARTER_BALLS = { model: 0x8d, positions: [[131, 0, 65], [141, 0, 65], [136, 0, 72]] as [number, number, number][] };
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

export const PLAYER_SPRITES = {
  walk: { male: 'SPRITE_HERO', female: 'SPRITE_HEROINE' },
  cycle: { male: 'SPRITE_CYCLEHERO', female: 'SPRITE_CYCLEHEROINE' },
  surf: { male: 'SPRITE_SWIMHERO', female: 'SPRITE_SWIMHEROINE' },
  heal: { male: 'SPRITE_POKEHERO', female: 'SPRITE_POKEHEROINE' },
} as const;

/** The marts (scrcmd_mart.c): the common mart, whose items come with badges (`minBadges` from the tiers), and the special marts by number. */
export async function importHgssMarts(rom: HgssRomTables, ns: string, itemOf: (n: number, where: string) => Id): Promise<Mart[]> {
  const tiers = new DataView((await rom.table('martTiers')).slice().buffer);
  const marts: Mart[] = [{ id: asId(`${ns}:MART_COMMON`), items: Array.from({ length: HGSS_TABLES.martTiers.count }, (_, i) => ({ item: itemOf(tiers.getUint16(i * 4, true), `common mart row ${i}`), minBadges: must(MART_TIER_BADGES[tiers.getUint16(i * 4 + 2, true)], `common mart row ${i}'s tier`) })) }];
  const specials = new DataView((await rom.table('specialMarts')).slice().buffer);
  for (let m = 0; m < HGSS_TABLES.specialMarts.count; m++) {
    const at = specials.getUint32(m * 4, true) - ARM9_RAM;
    const items: Mart['items'] = [];
    for (let k = at; ; k += 2) {
      const n = rom.arm9[k]! | (rom.arm9[k + 1]! << 8);
      if (n === 0xffff) break;
      if (items.length >= 64) throw new HeartGoldImportError(`special mart ${m}: no end within 64 items`);
      items.push({ item: itemOf(n, `special mart ${m}`), minBadges: 0 });
    }
    marts.push({ id: asId(`${ns}:MART_SPECIAL_${m}`), sourceIndex: m, items });
  }
  return marts;
}

/** The eyes-meet music by class (FieldBGM_GetEyesMeetForTrainer: Johto's column), as sequence numbers. */
export async function eyesMeetByClass(rom: HgssRomTables, names: HgssNames): Promise<Map<Id, number>> {
  const eyes = await rom.table('eyesMeet');
  const byClass = new Map<Id, number>();
  for (let i = 0; i < HGSS_TABLES.eyesMeet.count; i++) byClass.set(names.trainerClass(eyes[i * 6]! | (eyes[i * 6 + 1]! << 8)), eyes[i * 6 + 2]! | (eyes[i * 6 + 3]! << 8));
  return byClass;
}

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

  const rom = new HgssRomTables(fs);
  const headers = await rom.headers();
  if (names.file.zones.length !== headers.length) throw new HeartGoldImportError(`${headers.length} map headers, hgss-names.json lists ${names.file.zones.length}`);
  const zoneIndex = (name: string) => {
    const i = names.file.zones.indexOf(name);
    if (i < 0) throw new HeartGoldImportError(`hgss-names.json has no ${name}`);
    return i;
  };
  onProgress('verify', 1, 1);

  // --- text: every bank, then the engine's Platinum-named UI messages ---
  let hgTexts: ReturnType<typeof importHgssTexts>;
  try {
    hgTexts = importHgssTexts(fs, names, onProgress, unknown);
  } catch (e) {
    throw new HeartGoldImportError((e as Error).message, { cause: e });
  }
  const { textBanks, textById, bankText } = hgTexts;
  const texts: Text[] = hgTexts.texts;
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
  onProgress('text', textBanks.length, textBanks.length);

  // --- battle records: species, moves, items, trainers, wild encounters (battle-data.ts) ---
  onProgress('data', 0, 1);
  let battle: HgssBattleData;
  try {
    battle = await importHgssBattleData({ fs, names, textBanks, bankText, unknown });
  } catch (e) {
    throw new HeartGoldImportError(`Pokémon data: ${(e as Error).message}`, { cause: e });
  }
  for (const [p, b] of battle.assets) assets.set(p, b);
  const itemOf = (n: number, where: string): Id => {
    const id = names.item(n);
    if (!battle.items.some((i) => i.id === id)) throw new HeartGoldImportError(`${where}: no item ${n}`);
    return id;
  };
  const marts = await importHgssMarts(rom, ns, itemOf);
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
  const sound = importSound(fs, Array.from({ length: names.file.species.length }, (_, i) => names.species(i)), (done, total) => onProgress('sound', done, total), { path: HGSS_PATHS.sdat, ns });
  const sequenceIds = new Set(sound.sequences.map((q) => q.id));
  const engineSounds: Record<string, Id> = {};
  for (const [key, name] of Object.entries(names.file.engineSounds)) {
    const id = asId(`${ns}:${name}`);
    if (!sequenceIds.has(id)) throw new HeartGoldImportError(`engine sound ${key}: no sequence ${name} in the sound archive`);
    engineSounds[key] = id;
  }
  const seqNumber = (name: string) => must(sound.sequences.find((q) => q.id === `${ns}:${name}`)?.sourceIndex, `sequence ${name}`);
  // The eyes-meet music by class (Johto's column; SEQ_GS_EYE_J_SHOUNEN when the class has no row).
  const eyesByClass = await eyesMeetByClass(rom, names);
  const trainers = battle.trainers.map((t) => ({ ...t, encounterBgm: sound.music(eyesByClass.get(t.class) ?? SEQ_GS_EYE_J_SHOUNEN, `${t.id} eyes-meet music`)! }));

  // --- the field and the scripts (field.ts) ---
  let field: Awaited<ReturnType<typeof importHgssField>>;
  try {
    field = await importHgssField({
      rom,
      names,
      headers,
      keep: () => true,
      slice: options.slice ? { zones: (name) => SLICE_ZONES.test(name), around: [MAP_NEW_BARK] } : null,
      zoneName: (h) => bankText(LOCATION_BANK, h.mapSection),
      battleBackground: (h, zid) => {
        const backdrop = HEARTGOLD_BACKGROUNDS[h.battleBg];
        if (!backdrop) throw new HeartGoldImportError(`${zid}: battle background ${h.battleBg} is not a BattleBg`);
        return asId(`${ns}:BACKGROUND_${backdrop}`);
      },
      encounterTables: battle.encounters.length,
      music: (index, where) => sound.music(index, where),
      sequenceNumber: seqNumber,
      trainerNumbers: battle.trainers.map((t) => t.sourceIndex!),
      unknown,
      onProgress,
      assets,
    });
  } catch (e) {
    if (e instanceof HeartGoldImportError) throw e;
    throw new HeartGoldImportError((e as Error).message, { cause: e });
  }
  const { zones, sprites, props, needFlag, globalLabel } = field;
  const ids = HEARTGOLD_COMMANDS.scriptIds!;

  // --- the message font, the title, the new game ---
  const font = importFont(must(readNarc(fs.file(HGSS_PATHS.font))[MESSAGE_FONT], 'the message font'), chars, { id: asId(`${ns}:FONT_MESSAGE`), atlas: asId(`${ns}:fonts/message.png`) });
  assets.set('fonts/message.png', font.png);
  for (const [p, b] of sound.assets) assets.set(p, b);
  const spriteOf = (name: string): Id => {
    const id = asId(`${ns}:${name}`);
    if (!sprites.some((s) => s.id === id && !('model' in s))) throw new HeartGoldImportError(`player sprite ${name} did not convert`);
    return id;
  };
  const starterBall = field.propId('room', STARTER_BALLS.model);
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
    matrices: field.matrices,
    chunks: field.chunks,
    areas: field.areas,
    lights: field.lights,
    weathers: field.weathers,
    tileBehaviors: field.tileBehaviors,
    props,
    cameras: field.cameras,
    models: [...field.landModels, ...field.buildModels, ...field.objectModels, ...title.models],
    textureAnimations: field.textureAnimations,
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
    flags: field.flags,
    vars: field.vars,
    newGame: [newGame],
    movements: field.movements,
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
    scripts: field.scripts,
    patches: [],
    remove: [],
    provenance: 'rom-derived',
  };
  const counts = Object.fromEntries(Object.entries(registries).map(([k, v]) => [k, v.length]));
  counts.objects = zones.reduce((n, z) => n + z.events.objects.length, 0);
  counts.warps = zones.reduce((n, z) => n + z.events.warps.length, 0);
  counts.assets = assets.size;
  counts.labels = Object.keys(field.scripts.labels).length;
  return { pack, assets, report: { rom: supported.id, counts, unknowns, ms: Date.now() - start } };
}

function must<T>(v: T | null | undefined, what: string): T {
  if (v === null || v === undefined) throw new HeartGoldImportError(`missing ${what}`);
  return v;
}
