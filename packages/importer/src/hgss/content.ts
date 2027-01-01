/**
 * The `hgss` add-on's Johto content (docs/research/johto-expansion.md decision 1): Johto's zones from the player's
 * HeartGold ROM, beside Platinum, in the `hgss:` namespace. Read with the hidden base's readers (field.ts, texts.ts,
 * battle-data.ts, sound.ts: one reader, two namespaces):
 * - the 341 Johto zones (header region bit 0) and the way to Johto's League (`LEAGUE_ZONES`, Kanto's by that bit) with their chunks, models, areas, props, cameras, lights, weathers, tile
 *   behaviours and events; Kanto's zones are left out and the warps into them dropped (in the report);
 * - every script file decoded, its labels and movements, every text bank, the flags and vars;
 * - the trainers and their classes' pictures, the wild encounters by period, the marts, the 69 HGSS-only items (468–536)
 *   with their icons;
 * - the sound archive's sequences, banks, wave archives and players (no cries: Platinum's play);
 * - HeartGold's credits (credits.ts);
 * - the Pokémon Centers' blackout spawns (sSpawnMaps rows with the blackout bit; not Mom's house, spawn 1);
 * - the tables the `hgss` script profile reads (`gameTables`: the trainer approach, Elm's starter balls, the friend's sprites).
 *
 * What names a species, move, ability or an item both games have names Platinum's record (`platinum:SPECIES_CHIKORITA`),
 * by number: both games number them alike (docs/research/johto-expansion.md §1). Item 424 is HM05 in both, Defog in
 * Platinum and Whirlpool in HeartGold: Platinum's keeps the number, and HeartGold's is the item after its last (537).
 */
import type { EncounterTable, GameTables, Item, Mart, Trainer } from '@opensinnoh/contracts';
import { asId, type Id, type RecordPatch, type ScriptIR } from '@opensinnoh/core';
import { readNarc } from '@opensinnoh/nds';
import { hgssCommands } from '@opensinnoh/vm';
import namesFile from '../../data/hgss-names.json' with { type: 'json' };
import platinumNamesFile from '../../data/names.json' with { type: 'json' };
import { BACKGROUNDS } from '../ui2d/battle.ts';
import { Names, type NamesFile } from '../names.ts';
import { GAME_LANGUAGES, type ImportProgress } from '../platinum.ts';
import { importSound } from '../sound.ts';
import { readNpcTrades } from '../side-systems.ts';
import { Sheets } from '../ui2d/sheets.ts';
import { importHgssBadges } from './badges.ts';
import { importHgssTrainerSprites } from './battle-art.ts';
import { importHgssBattleData } from './battle-data.ts';
import { eyesMeetByClass, importHgssMarts, PLAYER_SPRITES, SEQ_GS_EYE_J_SHOUNEN, STARTER_BALLS } from './base.ts';
import { importHgssCredits } from './credits.ts';
import { importFloorTraps } from './embedded.ts';
import type { HgssCode } from './layout.ts';
import { importLegendScenes } from './legend-scenes.ts';
import { HGSS_PATHS, HGSS_TABLES, HgssRomTables, importHgssField, isJohto, LEAGUE_ZONES, LOCATION_BANK } from './field.ts';
import { HgssNames, type HgssNamesFile } from './names.ts';
import { importHgssPlayerPictures } from './player-pictures.ts';
import { importHgssRegionMap } from './region-map.ts';
import { importHgssTexts } from './texts.ts';

/** The add-on's namespace. */
export const HGSS_NS = 'hgss';
/** The first item number HeartGold has and Platinum has not (ITEM_RED_APRICORN). */
const FIRST_HGSS_ITEM = 468;
/** ITEM_HM05, Whirlpool here and Defog in Platinum, whose item keeps the shared number. */
const HM05 = 424;
/** Where Lance gives it (scr_seq_D35R0103). */
const LANCE_GIFT = 'scr_seq_D35R0103/off_8f0';
/** The Lake of Rage's low water (map_matrix.c): on Wednesdays once FLAG_ROCKET_HIDEOUT_CLEARED, VAR_UNK_4037 at 61993. */
const LOW_WATER = { wednesday: 3, flag: 0xca, var: 0x4037, value: 0xf229 };
/** The candles Ecruteak Gym places itself (gymmick/ecruteak.c). */
const ECRUTEAK_CANDLE = 128;
/** Blackthorn Gym's gondolas, small and large (asm overlay_04), which the gym drives. */
const BLACKTHORN_GONDOLAS = [120, 121];
/** ITEM_RED_APRICORN; the types' sprites in the same order (SPRITE_BONGURI_R + type, SPRITE_BONMI_R + type). */
const FIRST_APRICORN = 485;
/** Each map's Rock Smash item odds and type (NARC a/2/5/3), and the types' order in `HGSS_TABLES.rockSmashItems`. */
const ROCK_SMASH_ODDS = '/a/2/5/3';
const ROCK_SMASH_TYPES = [1, 0, 2];
const ROCK_SMASH_SLOTS = 8;
/** The move tutors' learnsets, 8 bytes a species from the first; Headbutt is the last of sTutorMoves (scrcmd_move_tutor.c). */
const TUTOR_LEARNSETS = '/fielddata/wazaoshie/waza_oshie.bin';
const TUTOR_HEADBUTT = 51;
const LAST_SPECIES = 493;
/** The in-game trades and the lent Pokémon (npc_trade.c NPCTrade, 13 of them) and their names' bank (_GetNpcTradeName). */
const NPC_TRADES = { path: '/a/1/1/2', size: 0x54, names: 200 };
const APRICORN_SPRITES = ['R', 'Y', 'B', 'G', 'P', 'W', 'BK'];
/** The Rocket hideout's floor traps (overlay 2 ov02_022460AC). */
const FLOOR_TRAPS = '/a/1/7/4';
/** std_whited_out_to_pokecenter (constants/std_script.h): the blackout's recover script at a Pokémon Center. */
const STD_WHITED_OUT_TO_POKECENTER = 2013;
/** The credits' messages (msg_0440). */
const CREDITS_BANK = 440;
/** GetMomSpawnId: spawn 1, the player's house (not a place a Sinnoh trainer blacks out to). */
const MOM_SPAWN = 1;

/** The zones the `johto` expansion opens (docs/research/johto-expansion.md, J1 to J11): what a slice converts models for. */
export const OPEN_ZONES = /^MAP_(NEW_BARK|CHERRYGROVE|ROUTE_29|ROUTE_30|ROUTE_46|ROUTE_31|DARK_CAVE|VIOLET|SPROUT_TOWER_[123]F|ROUTE_32|UNION_CAVE|ROUTE_33|AZALEA|SLOWPOKE_WELL|ILEX_FOREST|ROUTE_34|ROUTE_36|ROUTE_37|ROUTE_38|ROUTE_39|OLIVINE|ROUTE_40|ROUTE_41|CIANWOOD|ECRUTEAK|BURNED_TOWER|ROUTE_42|MOUNT_MORTAR|MAHOGANY|TEAM_ROCKET_HEADQUARTERS|ROUTE_43|LAKE_OF_RAGE|ROUTE_44|ICE_PATH|WHIRL_ISLANDS|BLACKTHORN|DRAGONS_DEN|ROUTE_45|BELL_TOWER|ROUTE_26|ROUTE_27|TOHJO_FALLS|VICTORY_ROAD|INDIGO_PLATEAU|POKEMON_LEAGUE|HALL_OF_FAME)(_|$)|^MAP_(RUINS_OF_ALPH|ROUTE_35|ROUTE_35_GOLDENROD_GATEHOUSE|BELLCHIME_TOWER|SS_AQUA_OLIVINE_PORT_(INTERIOR|EXTERIOR)|CLIFF_EDGE_GATE|ROUTE_22_POKEMON_LEAGUE_RECEPTION_GATE)$|^MAP_GOLDENROD(_(GYM|BIKE_SHOP|FLOWER_SHOP|POKECENTER_B?1F|RADIO_TOWER_([1-5]F|OBSERVATION_DECK|ELEVATOR)|DEPARTMENT_STORE_([1-6]F|BASEMENT|ELEVATOR)|TUNNEL_(1F|B[12]F|WAREHOUSE)|MAGNET_TRAIN_STATION_1F|BILLS_HOUSE|FRIENDSHIP_CHECKER_HOUSE|NORTHEAST_HOUSE|NAME_RATER_HOUSE))?$/;
/** Its outdoor zones: the overworld chunks around them show at their edges. */
const OPEN_OUTDOORS = ['MAP_NEW_BARK', 'MAP_ROUTE_29', 'MAP_CHERRYGROVE', 'MAP_ROUTE_30', 'MAP_ROUTE_31', 'MAP_VIOLET', 'MAP_ROUTE_32', 'MAP_RUINS_OF_ALPH', 'MAP_ROUTE_33', 'MAP_AZALEA', 'MAP_ROUTE_34', 'MAP_GOLDENROD', 'MAP_ROUTE_35', 'MAP_ROUTE_36', 'MAP_ROUTE_37', 'MAP_ECRUTEAK', 'MAP_ROUTE_38', 'MAP_ROUTE_39', 'MAP_OLIVINE', 'MAP_ROUTE_40', 'MAP_ROUTE_41', 'MAP_CIANWOOD', 'MAP_ROUTE_42', 'MAP_MAHOGANY', 'MAP_ROUTE_43', 'MAP_LAKE_OF_RAGE', 'MAP_ROUTE_44', 'MAP_BLACKTHORN', 'MAP_ROUTE_45', 'MAP_ROUTE_46', 'MAP_ROUTE_27', 'MAP_ROUTE_26', 'MAP_INDIGO_PLATEAU'];

export interface HgssContentOptions {
  /** Convert only the open zones' models (and the overworld around them): what the headless tests need. */
  slice?: boolean;
}

export interface HgssContent {
  registries: Record<string, unknown[]>;
  scripts: ScriptIR;
  patches: RecordPatch[];
  assets: Map<string, Uint8Array>;
  unknowns: Record<string, string[]>;
}

export async function importHgssContent(code: HgssCode, onProgress: ImportProgress, options: HgssContentOptions = {}): Promise<HgssContent> {
  const ns = HGSS_NS;
  const { fs } = code;
  const names = new HgssNames(namesFile as unknown as HgssNamesFile, ns);
  const platinum = new Names(platinumNamesFile as unknown as NamesFile, 'platinum');
  const unknowns: Record<string, string[]> = {};
  const unknown = (kind: string, what: string) => (unknowns[kind] ??= []).push(what);
  const assets = new Map<string, Uint8Array>();
  const rom = new HgssRomTables(code);
  const headers = await rom.headers();
  if (names.file.zones.length !== headers.length) throw new Error(`${headers.length} map headers, hgss-names.json lists ${names.file.zones.length}`);

  const { texts, textBanks, bankText } = importHgssTexts(fs, names, onProgress, unknown);

  // --- battle records, in Platinum's species, moves and items ---
  onProgress('data', 0, 1);
  const battle = await importHgssBattleData({ code, names, textBanks, bankText, unknown });
  const numberOf = (records: readonly { id: Id; sourceIndex?: number }[]) => new Map(records.flatMap((r) => (r.sourceIndex === undefined ? [] : [[r.id, r.sourceIndex] as const])));
  const speciesNumber = numberOf(battle.species);
  const moveNumber = numberOf(battle.moves);
  const itemNumber = numberOf(battle.items);
  const mapped = (map: Map<Id, number>, to: (n: number) => Id, what: string) => (id: Id): Id => {
    const n = map.get(id);
    if (n === undefined) throw new Error(`${what} ${id} has no number`);
    return to(n);
  };
  const speciesOf = mapped(speciesNumber, (n) => platinum.species(n), 'species');
  const moveOf = mapped(moveNumber, (n) => platinum.move(n), 'move');
  /** An item by number: Platinum's when Platinum has it, else the add-on's own. */
  const itemByNumber = (n: number): Id => (n < FIRST_HGSS_ITEM ? platinum.item(n) : names.item(n));
  const itemOf = mapped(itemNumber, itemByNumber, 'item');
  const hm05 = battle.items.find((i) => i.sourceIndex === HM05)!;
  const whirlpoolItem = 1 + Math.max(...itemNumber.values());
  const ownItems: Item[] = [
    ...battle.items.filter((i) => i.sourceIndex! >= FIRST_HGSS_ITEM).map((i) => toPlatinumTypes(i)),
    { ...toPlatinumTypes(hm05), sourceIndex: whirlpoolItem, tm: moveOf(hm05.tm!) },
  ];
  // Whirlpool's HM is no Platinum item: the species that learn it from it are HeartGold's.
  const patches: RecordPatch[] = battle.species.flatMap((s) => {
    if (s.forms?.some((f) => f.tms.includes(hm05.id))) throw new Error(`${s.id}: a form learns Whirlpool`);
    return s.tms.includes(hm05.id) ? [{ registry: 'species', id: speciesOf(s.id), operations: [{ op: 'add', path: '/tms/-', value: hm05.id }] }] : [];
  });
  const ownItemIds = new Set(ownItems.map((i) => i.id));
  const trainersRaw: Trainer[] = battle.trainers.map((t) => ({
    ...t,
    party: t.party.map((m) => ({ ...m, species: speciesOf(m.species), ...(m.moves ? { moves: m.moves.map(moveOf) } : {}), ...(m.item ? { item: itemOf(m.item) } : {}) })),
    items: t.items.map(itemOf),
  }));
  const encounters: EncounterTable[] = battle.encounters.map((e) => {
    const slots = <T extends { species: Id }>(list: T[]) => list.map((s) => ({ ...s, species: speciesOf(s.species) }));
    return {
      ...e,
      land: slots(e.land),
      surf: slots(e.surf),
      oldRod: { ...e.oldRod, slots: slots(e.oldRod.slots) },
      goodRod: { ...e.goodRod, slots: slots(e.goodRod.slots) },
      superRod: { ...e.superRod, slots: slots(e.superRod.slots) },
      ...(e.rockSmash ? { rockSmash: { ...e.rockSmash, slots: slots(e.rockSmash.slots) } } : {}),
      variants: Object.fromEntries(Object.entries(e.variants ?? {}).map(([k, v]) => [k, slots(v)])),
    };
  });
  for (const [p, b] of battle.assets) if (ownItems.some((i) => i.icon === `${ns}:${p}`)) assets.set(p, b);
  const marts: Mart[] = await importHgssMarts(rom, ns, (n, where) => {
    const id = itemByNumber(n);
    if (n >= FIRST_HGSS_ITEM && !ownItemIds.has(id)) throw new Error(`${where}: no item ${n}`);
    return id;
  });
  onProgress('data', 1, 1);

  // --- sound: the archive without cries; the eyes-meet music by class ---
  const sound = importSound(fs, [], (done, total) => onProgress('sound', done, total), { path: HGSS_PATHS.sdat, ns });
  for (const [p, b] of sound.assets) assets.set(p, b);
  const eyesByClass = await eyesMeetByClass(rom, names);
  const trainers = trainersRaw.map((t) => ({ ...t, encounterBgm: sound.music(eyesByClass.get(t.class) ?? SEQ_GS_EYE_J_SHOUNEN, `${t.id} eyes-meet music`)! }));
  const art = importHgssTrainerSprites(fs, names.file.trainerClasses.map((_, i) => names.trainerClass(i)), ns);
  const cardSheets = new Sheets(ns);
  importHgssBadges(fs, cardSheets);
  importHgssPlayerPictures(fs, cardSheets);
  const staffCredits = await importHgssCredits(
    code,
    cardSheets,
    (n) => {
      const id = names.text(CREDITS_BANK, n);
      if (!texts.some((t) => t.id === id)) throw new Error(`credits: no text ${id}`);
      return id;
    },
    (name) => asId(`${ns}:${name}`),
  );
  for (const [p, b] of art.assets) assets.set(p, b);

  // --- the blackout spawns (sSpawnMaps): the Pokémon Centers of Johto ---
  const spawnRows = await rom.table('spawns');
  const spawnView = new DataView(spawnRows.buffer, spawnRows.byteOffset, spawnRows.byteLength);
  const spawnOf = new Map<number, { spawn: number; x: number; z: number }>();
  for (let i = 0; i < HGSS_TABLES.spawns.count; i++) {
    const o = i * HGSS_TABLES.spawns.size;
    const bits = spawnView.getUint16(o, true);
    const zone = spawnView.getUint16(o + 2, true);
    const xz = spawnView.getUint16(o + 4, true);
    if (!(bits & 0x100) || i + 1 === MOM_SPAWN || spawnOf.has(zone)) continue;
    spawnOf.set(zone, { spawn: i + 1, x: xz & 0xff, z: xz >> 8 });
  }

  // --- the field and the scripts: Johto's zones and the way to its League ---
  const league = new Set(
    LEAGUE_ZONES.map((name) => {
      const zi = names.file.zones.indexOf(name);
      if (zi < 0) throw new Error(`hgss-names.json has no ${name}`);
      return zi;
    }),
  );
  const keep = (zi: number) => isJohto(headers[zi]!) || league.has(zi);
  const field = await importHgssField({
    rom,
    names,
    headers,
    keep,
    slice: options.slice ? { zones: (name) => OPEN_ZONES.test(name), around: OPEN_OUTDOORS } : null,
    zoneName: (h) => bankText(LOCATION_BANK, h.mapSection),
    // Platinum's backdrop of the same name (the scene is Platinum's), by HeartGold's BattleBg number.
    battleBackground: (h, zid) => {
      const name = BACKGROUNDS[h.battleBg];
      if (!name) throw new Error(`${zid}: battle background ${h.battleBg} is not a BattleBg`);
      return asId(`platinum:BACKGROUND_${name}`);
    },
    encounterTables: battle.encounters.length,
    music: (index, where) => sound.music(index, where),
    sequenceNumber: (name) => {
      const n = sound.sequences.find((q) => q.id === `${ns}:${name}`)?.sourceIndex;
      if (n === undefined) throw new Error(`no sequence ${name}`);
      return n;
    },
    trainerNumbers: battle.trainers.map((t) => t.sourceIndex!),
    scriptProps: [STARTER_BALLS.model, ECRUTEAK_CANDLE, ...BLACKTHORN_GONDOLAS].map((model) => ({ kind: 'room' as const, model })),
    unknown,
    onProgress,
    assets,
  });
  // Lance's thanks for the hideout give Whirlpool by HeartGold's number.
  const gift = field.scripts.labels[asId(`${ns}:${LANCE_GIFT}`)]!.flatMap((c) => c.args.filter((a) => a.kind === 'int' && a.value === HM05));
  if (gift.length !== 1) throw new Error(`${LANCE_GIFT} gives Whirlpool ${gift.length} times`);
  Object.assign(gift[0]!, { value: whirlpoolItem });
  const traps = importFloorTraps(readNarc(fs.file(FLOOR_TRAPS)), ns, assets, (w) => unknown('asset', w));
  const legends = importLegendScenes(fs, ns, assets);
  // The blackout's recover script is a global script, named once the scripts are decoded.
  const blackOutLabel = field.globalLabel(STD_WHITED_OUT_TO_POKECENTER, 'the blackout at a Pokémon Center');
  for (const z of field.zones) {
    const s = spawnOf.get(z.sourceIndex!);
    if (s) z.blackOut = { ...s, label: blackOutLabel };
  }
  const commands = hgssCommands(ns);
  const starterBall = field.propId('room', STARTER_BALLS.model);
  if (!field.props.some((p) => p.id === starterBall)) throw new Error(`the starter ball (room model ${STARTER_BALLS.model}) is no prop`);
  const sprite = (name: string) => {
    const id = asId(`${ns}:${name}`);
    if (!field.sprites.some((s) => s.id === id && !('model' in s))) throw new Error(`sprite ${name} did not convert`);
    return id;
  };
  const kurtBalls = await rom.table('kurtBalls');
  const ownItem = (n: number, what: string) => {
    const id = itemByNumber(n);
    if (!ownItemIds.has(id)) throw new Error(`${what}: no item ${n}`);
    return id;
  };
  const smashItems = await rom.table('rockSmashItems');
  const smashOdds = readNarc(fs.file(ROCK_SMASH_ODDS));
  const learnsets = fs.file(TUTOR_LEARNSETS);
  const u16 = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8);
  const regionMap = await importHgssRegionMap({
    code,
    sheets: cardSheets,
    spawns: spawnRows,
    zone: (n) => (keep(n) ? names.zone(n) : null),
    text: (bank, n) => {
      const id = names.text(bank, n);
      if (!texts.some((t) => t.id === id)) throw new Error(`region map: no text ${id}`);
      return id;
    },
    flag: field.needFlag,
  });
  for (const [p, b] of cardSheets.assets) assets.set(p, b);
  const tables: GameTables = {
    id: asId(`${ns}:GAME`),
    ...(code.language === 'en' ? {} : { language: GAME_LANGUAGES[code.language] }),
    trainerApproach: field.globalLabel(commands.scriptIds!.trainerApproach, 'the approaching trainer'),
    starterBalls: { prop: starterBall, positions: STARTER_BALLS.positions.map((p) => [...p]) },
    playerSprite: { male: sprite(PLAYER_SPRITES.walk.male), female: sprite(PLAYER_SPRITES.walk.female) },
    apricorns: {
      types: APRICORN_SPRITES.map((s, i) => ({
        item: ownItem(FIRST_APRICORN + i, `Apricorn ${i}`),
        ball: ownItem(kurtBalls[i * 2]! | (kurtBalls[i * 2 + 1]! << 8), `Kurt's ball ${i}`),
        bearing: sprite(`SPRITE_BONGURI_${s}`),
        fruit: sprite(`SPRITE_BONMI_${s}`),
      })),
      trees: [...(await rom.table('apricornTrees'))].map((n) => n - 1),
      tree: sprite('SPRITE_BONGURI'),
    },
    rockSmash: {
      odds: Object.fromEntries(field.zones.flatMap((z) => {
        const m = smashOdds[z.sourceIndex!]!;
        return u16(m, 0) ? [[z.id, { odds: u16(m, 0), type: u16(m, 2) }]] : [];
      })),
      items: ROCK_SMASH_TYPES.map((row) => Array.from({ length: ROCK_SMASH_SLOTS }, (_, i) => platinum.item(u16(smashItems, (row * ROCK_SMASH_SLOTS + i) * 2)))),
    },
    headbuttTutor: [...speciesNumber.values()]
      .filter((n) => n >= 1 && n <= LAST_SPECIES && (learnsets[(n - 1) * 8 + (TUTOR_HEADBUTT >> 3)]! >> (TUTOR_HEADBUTT & 7)) & 1)
      .map((n) => platinum.species(n)),
    lowWater: {
      zones: (['MAP_LAKE_OF_RAGE', 'MAP_ROUTE_43'] as const).map((z) => names.zone(names.file.zones.indexOf(z))),
      day: LOW_WATER.wednesday,
      flag: field.needFlag(LOW_WATER.flag),
      var: names.var(LOW_WATER.var),
      value: LOW_WATER.value,
      clear: names.weather(0),
    },
    legendScenes: legends.tables,
    staffCredits,
    regionMap,
    npcTrades: readNpcTrades({ fs, item: itemByNumber, species: (n) => platinum.species(n), tradeName: (n) => bankText(NPC_TRADES.names, n) }, NPC_TRADES.path, NPC_TRADES.size),
  };

  return {
    registries: {
      zones: field.zones,
      matrices: field.matrices,
      chunks: field.chunks,
      areas: field.areas,
      lights: field.lights,
      weathers: field.weathers,
      tileBehaviors: field.tileBehaviors,
      props: field.props,
      cameras: field.cameras,
      fieldEffects: traps.fieldEffects,
      models: [...field.landModels, ...field.buildModels, ...field.objectModels, ...traps.models, ...legends.models],
      textureAnimations: [...field.textureAnimations, ...traps.textureAnimations],
      sprites: field.sprites,
      texts,
      textBanks,
      items: ownItems,
      marts,
      trainers,
      encounters,
      trainerSprites: art.trainerSprites,
      ui2d: [...art.ui2d, ...cardSheets.records],
      flags: field.flags,
      vars: field.vars,
      movements: field.movements,
      sequences: sound.sequences,
      soundBanks: sound.soundBanks,
      waveArchives: sound.waveArchives,
      soundPlayers: sound.soundPlayers,
      gameTables: [tables],
    },
    scripts: field.scripts,
    patches,
    assets,
    unknowns,
  };
}

/** An HGSS-only item with Platinum's types (Natural Gift's): the battle vocabulary is Platinum's by name. */
function toPlatinumTypes(item: Item): Item {
  return item.naturalGift ? { ...item, naturalGift: { ...item.naturalGift, type: asId(`platinum:${item.naturalGift.type.slice(item.naturalGift.type.indexOf(':') + 1)}`) } } : item;
}
