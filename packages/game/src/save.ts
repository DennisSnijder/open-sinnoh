/** Save boundary: strict envelope validation, pack-set match and id resolution. */
import { pokeBallOf, ACCESSORIES, MAIL, DRESS_UP_PHOTOS, newTvState, TV, TV_SAVED_TYPES, tvSegmentId, type DressUpPhoto, type TvState, JOURNAL_LOCATION_EVENTS, JOURNAL_PAGES, CONTEST_RANKS, CONTEST_TYPES, BERRY_STAGES, newFashionCase, newSealCase, SEALS, type SealCase, POFFIN_CASE_SIZE, POFFIN_TYPES, type FashionCase, BOX_SIZE, COINS_MAX, DW_PLATFORM_FLAGS, DW_PUZZLE_FLAGS, GAME_RECORDS, HALL_OF_FAME_ENTRIES, HALL_OF_FAME_TOTAL_MAX, DEFAULT_DEVICE_OPTIONS, ITEM_WHEEL_SIZE, DEFAULT_WALLPAPERS, DELIVERY_SLOTS, EXTRA_WALLPAPERS, TABLET_NAME_LENGTH, markSeen, MONEY_MAX, newPoketchState, newRoamerState, ROAMING_SLOTS, PLAY_HOURS_MAX, POKETCH_COLORS, POKETCH_APP_STATE_CHARS, POKETCH_DEFAULT_MARKERS, POKETCH_HISTORY_MAX, POKETCH_PEDOMETER_MAX, isBasePoketchApp, seenFormOf, setupPidIvs, trainerIdFor, type GameState, type Labels, type MysteryGiftState, WONDER_CARD_SLOTS, type ObjectState, type PoketchState, type Registries, type RegistryName, type SaveEnvelope } from '@opensinnoh/contracts';
import { addItem, CONDITIONS, copyPlain, createPokemon, MAX_CONDITION, zeroCondition, DAYCARE_SLOTS, DEFAULT_CLOCK, Dex, emptyBag, emptyDaycare, HONEY_SLATHER_MINUTES, HONEY_TREES, isDate, PARTY_SIZE, POISON_STEPS, RADAR_BATTERY_STEPS, RADAR_CHAIN_MAX, RADAR_RECORDS, STATS, UNDERGROUND_LIMITS, type Id, type Pokemon, type UndergroundState } from '@opensinnoh/core';
import { BADGE_POLISH, newBerryPatches } from '@opensinnoh/services';
import { arr, bool, collectRefs, dict, id, int, json, lit, nullable, num, obj, ref, str, opt, tagged, tuple, union, validate, ValidationError, type Schema } from './schema.ts';

const facing = lit('up', 'down', 'left', 'right');
const prng = obj({ seed: int(0, 0xffffffff) });
const objectStateV1 = {
  localId: int(0, 0xff),
  x: int(),
  z: int(),
  y: num,
  facing,
  movementType: int(0),
};
const objectState = {
  ...objectStateV1,
  zone: ref('zones'),
  wander: opt(obj({ originX: int(), originZ: int(), rng: prng })),
  cloneOf: opt(ref('zones')),
  passThrough: opt(bool),
};

const stateV1Fields = {
  schemaVersion: lit(1),
  packs: arr(obj({ id: str(/^[a-z][a-z0-9-]*$/), version: str(/^\d+\.\d+\.\d+$/) })),
  names: obj({ player: str(), rival: str(), extra: opt(dict(str(/^[a-z0-9-]+:[a-z0-9_]+$/), str())) }),
  gender: lit('male', 'female'),
  flags: dict(ref('flags'), bool),
  vars: dict(ref('vars'), int(0, 0xffff)),
  party: arr(obj({ species: ref('species'), level: int(1, 100), heldItem: opt(ref('items')) })),
  money: int(0),
  items: dict(ref('items'), int(1)),
  player: obj({ zone: ref('zones'), x: int(), z: int(), y: num, facing }),
  objects: arr(obj(objectStateV1)),
  hasPartner: bool,
  runningShoes: bool,
  follower: nullable(obj({ ...objectStateV1, sprite: ref('sprites'), label: opt(ref('labels')) })),
  rng: prng,
  tick: int(0),
};

/** v0.1 saves (contracts < 0.7). Only read to migrate. */
export const GAME_STATE_V1_SCHEMA: Schema = obj(stateV1Fields);

const stateV2Fields = {
  ...stateV1Fields,
  schemaVersion: lit(2),
  party: arr(obj({ species: ref('species'), level: int(1, 100), heldItem: opt(ref('items')), moves: opt(arr(id)) })),
  objects: arr(obj(objectState)),
  follower: nullable(obj({ ...objectState, sprite: ref('sprites'), label: opt(ref('labels')) })),
  encounterRng: prng,
  badges: arr(id),
  pokedex: obj({ obtained: bool, national: bool }),
  poketch: obj({ enabled: bool, apps: arr(id), current: nullable(id) }),
  playerState: lit('walk', 'cycle', 'surf'),
};

/** Saves of contracts 0.7.0–0.7.3. Only read to migrate. */
export const GAME_STATE_V2_SCHEMA: Schema = obj(stateV2Fields);

const stateV3Fields = { ...stateV2Fields, schemaVersion: lit(3), seed: int(0, 0xffffffff) };

/** Saves of contracts 0.7.4–0.7.5. Only read to migrate. */
export const GAME_STATE_V3_SCHEMA: Schema = obj(stateV3Fields);

const stateV4Fields = {
  ...stateV3Fields,
  schemaVersion: lit(4),
  cyclingGear: lit(0, 1),
  weather: ref('weathers'),
  specialLocation: nullable(obj({ zone: ref('zones'), warp: int(-1), x: int(), z: int(), facing })),
};

/** Saves of contracts 0.8. Only read to migrate. */
export const GAME_STATE_V4_SCHEMA: Schema = obj(stateV4Fields);

const stats = (max: number) => obj(Object.fromEntries(STATS.map((s) => [s, int(0, max)])));
const pokemonV5Fields: Record<string, Schema> = {
    species: ref('species'),
    form: int(0, 63),
    nickname: nullable(str()),
    isEgg: bool,
    pid: int(0, 0xffffffff),
    otId: int(0, 0xffffffff),
    otName: str(),
    otGender: lit('male', 'female'),
    level: int(1, 100),
    exp: int(0),
    ivs: stats(31),
    evs: stats(255),
    ability: nullable(ref('abilities')),
    moves: arr(ref('moves')),
    pp: arr(int(0, 255)),
    ppUps: arr(int(0, 3)),
    heldItem: nullable(ref('items')),
    stats: stats(0xffff),
    hp: int(0, 0xffff),
    status: lit('none', 'sleep', 'poison', 'toxic', 'burn', 'freeze', 'paralysis'),
    friendship: int(0, 255),
    pokerus: int(0, 255),
    ball: ref('items'),
    met: obj({ zone: nullable(ref('zones')), level: int(0, 100), date: nullable(str(/^\d{4}-\d{2}-\d{2}$/)), egg: opt(obj({ zone: nullable(ref('zones')), date: nullable(str(/^\d{4}-\d{2}-\d{2}$/)) })) }),
};
const pokemonCheck = (v: Record<string, unknown>) => {
  const n = (v.moves as unknown[]).length;
  if (n > 4 || (v.pp as unknown[]).length !== n || (v.ppUps as unknown[]).length !== n) return 'moves, pp and ppUps must be parallel (at most 4)';
  return (v.hp as number) > (v.stats as { hp: number }).hp ? 'hp is above the max HP' : undefined;
};
/** core `Pokemon` of contracts 0.9–0.19 (schemas v5–v10). Only read to migrate. */
const POKEMON_V5_SCHEMA: Schema = obj(pokemonV5Fields, pokemonCheck);
/** Decomp RIBBON_MAX: ribbon ids 0..79. */
const RIBBONS = 80;
/**
 * core `Pokemon` (contracts 0.20: markings and ribbons; 0.28: the fateful-encounter bit, written by v17 and
 * never present before it). Moves, PP and PP Ups are parallel; caught ⊆ seen is not checked (data, not structure).
 */
const pokemonV11Fields: Record<string, Schema> = { ...pokemonV5Fields, language: opt(lit(1, 2, 3, 4, 5, 7, 8)), markings: int(0, 63), ribbons: arr(int(0, RIBBONS - 1)), fatefulEncounter: opt(bool) };
const pokemonV11Check = (v: Record<string, unknown>) => {
  const ribbons = v.ribbons as number[];
  if (v.fatefulEncounter === false) return 'fatefulEncounter is true or absent';
  return pokemonCheck(v) ?? (ribbons.some((r, i) => i > 0 && r <= ribbons[i - 1]!) ? 'ribbons must be ascending and unique' : undefined);
};
/** core `Pokemon` of schemas v11–v18 (no condition). Only read to migrate. */
const POKEMON_V11_SCHEMA: Schema = obj(pokemonV11Fields, pokemonV11Check);
/** contracts `BallSeal`: a seal id 1–80 at a u8 place. */
const ballSealSchema: Schema = obj({ seal: int(1, SEALS.count), x: int(0, 255), y: int(0, 255) });
const ballSealsSchema: Schema = arr(ballSealSchema);
/** core `Mail` (schema v25). */
const sentenceSchema: Schema = nullable(obj({ template: ref('texts'), words: arr(ref('texts')) }, (v) => ((v.words as unknown[]).length > MAIL.words ? `a sentence has at most ${MAIL.words} words` : undefined)));
const mailSchema: Schema = obj(
  {
    item: ref('items'),
    writer: obj({ name: str(), id: int(0, 0xffffffff), gender: lit('male', 'female') }),
    icons: arr(obj({ species: ref('species'), form: int(0, 63), egg: opt(lit(true)) })),
    sentences: tuple(sentenceSchema, sentenceSchema, sentenceSchema),
  },
  (v) => ((v.icons as unknown[]).length > MAIL.icons ? `mail shows at most ${MAIL.icons} Pokémon` : undefined),
);
/**
 * core `Pokemon` (schema v19: the contest condition, decomp MON_DATA_COOL … MON_DATA_SHEEN; v22: the optional Ball
 * Capsule, id 1–12 and at most 8 seals; v25: the optional mail; no earlier save has either).
 */
export const POKEMON_SCHEMA: Schema = obj(
  {
    ...pokemonV11Fields,
    condition: obj(Object.fromEntries(CONDITIONS.map((c) => [c, int(0, MAX_CONDITION)]))),
    capsule: opt(obj({ id: int(1, SEALS.capsules), seals: ballSealsSchema }, (v) => ((v.seals as unknown[]).length > SEALS.perCapsule ? `a capsule holds at most ${SEALS.perCapsule} seals` : undefined))),
    mail: opt(mailSchema),
  },
  (v) => pokemonV11Check(v) ?? (v.mail !== undefined && (v.mail as { item: unknown }).item !== v.heldItem ? 'mail must be on the held item' : undefined),
);

// v5 replaces `items` with `bag`.
const stateV4Kept: Record<string, Schema> = Object.fromEntries(Object.entries(stateV4Fields).filter(([k]) => k !== 'items'));

const stateV5Fields: Record<string, Schema> = {
    ...stateV4Kept,
    schemaVersion: lit(5),
    trainerId: int(0, 0xffffffff),
    party: arr(POKEMON_V5_SCHEMA),
    boxes: arr(obj({ name: str(), wallpaper: int(0, 255), slots: arr(nullable(POKEMON_V5_SCHEMA)) })),
    currentBox: int(0),
    money: int(0, MONEY_MAX),
    bag: dict(str(/^[a-z][a-z0-9_]*$/), arr(obj({ item: ref('items'), count: int(1, 999) }))),
    pokedex: obj({ obtained: bool, national: bool, seen: arr(ref('species')), caught: arr(ref('species')) }),
};
const stateV5Check = (v: Record<string, unknown>) => {
    if ((v.party as unknown[]).length > PARTY_SIZE) return `party has ${(v.party as unknown[]).length} members (at most ${PARTY_SIZE})`;
    const boxes = v.boxes as { slots: unknown[] }[];
    if (boxes.some((b) => b.slots.length !== BOX_SIZE)) return `every box has ${BOX_SIZE} slots`;
    return (v.currentBox as number) < boxes.length ? undefined : 'currentBox is not a box';
};

/** Saves of contracts 0.9–0.11 (the Pokémon model). Only read to migrate. */
export const GAME_STATE_V5_SCHEMA: Schema = obj(stateV5Fields, stateV5Check);

const stateV6Fields: Record<string, Schema> = {
  ...stateV5Fields,
  schemaVersion: lit(6),
  previousZone: nullable(ref('zones')),
  platformLift: nullable(obj({ lift: int(0, 9), floor: lit('bottom', 'top'), notUsedWhenEntered: bool })),
  blackOut: opt(ref('zones')),
};

/** Saves of contracts 0.13. Only read to migrate. */
export const GAME_STATE_V6_SCHEMA: Schema = obj(stateV6Fields, stateV5Check);

const date = str(/^\d{4}-\d{2}-\d{2}$/);
const count = int(0, 0xffffffff);
const stateV7Fields: Record<string, Schema> = {
    ...stateV6Fields,
    schemaVersion: lit(7),
    startDate: nullable(date),
    playTime: obj({ hours: int(0, PLAY_HOURS_MAX), minutes: int(0, 59), seconds: int(0, 59) }),
    coins: int(0, COINS_MAX),
    registeredItem: nullable(ref('items')),
    wallpapersUnlocked: int(0, (1 << EXTRA_WALLPAPERS) - 1),
    repel: int(0, 255),
    records: obj({ score: count, hallOfFame: nullable(date), timesLinked: count, linkBattleWins: count, linkBattleLosses: count, linkTrades: count }),
    signature: nullable(str(/^[0-9a-f]{3072}$/)),
    options: obj({ sound: int(0, 1), battleScene: int(0, 1), battleStyle: int(0, 1), buttonMode: int(0, 2), frame: int(0, 19) }),
};
const stateV7Check = (v: Record<string, unknown>) =>
  stateV5Check(v) ?? ((v.boxes as { wallpaper: number }[]).some((b) => b.wallpaper >= DEFAULT_WALLPAPERS + EXTRA_WALLPAPERS) ? 'a box wallpaper is out of range' : undefined);

/** Saves of contracts 0.15–0.16. Only read to migrate. */
export const GAME_STATE_V7_SCHEMA: Schema = obj(stateV7Fields, stateV7Check);

/** core `ClockTime`. */
const clockTime: Schema = obj({ date, hour: int(0, 23), minute: int(0, 59), second: int(0, 59) }, (v) => (isDate(v.date as string) ? undefined : 'not a calendar date'));

const stateV8Fields: Record<string, Schema> = { ...stateV7Fields, schemaVersion: lit(8), gameTime: obj({ now: clockTime, penaltyMinutes: int(0, 24 * 60), dailyRandom: opt(int(0, 0xffffffff)), marshDaily: opt(int(0, 0xffffffff)), swarmDaily: opt(int(0, 0xffffffff)) }) };

/** Saves of contracts 0.17–0.18 (the clock). Only read to migrate. */
export const GAME_STATE_V8_SCHEMA: Schema = obj(stateV8Fields, stateV7Check);

/** core `Daycare` (schema v10): two slots, the waiting egg's PID, the u8 step counter. */
const daycareOf = (pokemon: Schema): Schema =>
  obj(
    { mons: arr(nullable(obj({ mon: pokemon, steps: int(0, 0xffffffff) }))), offspring: int(0, 0xffffffff), stepCounter: int(0, 255) },
    (v) => {
      const mons = v.mons as ({ mon: { isEgg: boolean } } | null)[];
      if (mons.length !== DAYCARE_SLOTS) return `the daycare has ${DAYCARE_SLOTS} slots`;
      if (!mons[0] && mons[1]) return 'the daycare fills slot 0 first';
      return mons.some((m) => m?.mon.isEgg) ? 'an egg in the daycare' : undefined;
    },
  );

const stateV10Fields: Record<string, Schema> = { ...stateV8Fields, schemaVersion: lit(10), daycare: daycareOf(POKEMON_V5_SCHEMA) };

/** Saves of contracts 0.19 (daycare). Only read to migrate. */
export const GAME_STATE_V10_SCHEMA: Schema = obj(stateV10Fields, stateV7Check);

const seenForm = obj({ form: int(0, 63), gender: lit('male', 'female', 'none') });
const stateV11Fields: Record<string, Schema> = {
  ...stateV10Fields,
  schemaVersion: lit(11),
  party: arr(POKEMON_V11_SCHEMA),
  boxes: arr(obj({ name: str(), wallpaper: int(0, 255), slots: arr(nullable(POKEMON_V11_SCHEMA)) })),
  // 0.65.0: formDetection (optional; older saves have it off, as the DS's).
  pokedex: obj({ obtained: bool, national: bool, seen: arr(ref('species')), caught: arr(ref('species')), forms: dict(ref('species'), arr(seenForm)), formDetection: opt(lit(true)) }),
  daycare: daycareOf(POKEMON_V11_SCHEMA),
};

/** Saves of the Pokédex and summary additions (seen forms, markings, ribbons) before the Pokétch. Only read to migrate. */
export const GAME_STATE_V11_SCHEMA: Schema = obj(stateV11Fields, stateV7Check);

const point = obj({ x: int(0, 255), y: int(0, 255) });
/** contracts `PoketchState` (v12). */
const poketchSchema: Schema = obj(
  {
    enabled: bool,
    apps: arr(id),
    current: nullable(id),
    color: int(0, POKETCH_COLORS - 1),
    steps: int(0, POKETCH_PEDOMETER_MAX),
    alarm: obj({ on: bool, hour: int(0, 23), minute: int(0, 59) }),
    calendar: obj({ month: int(1, 12), marks: int(0, 0x7fffffff) }),
    markers: arr(point),
    dotArt: nullable(str(/^[0-9a-f]{240}$/)),
    history: arr(obj({ species: ref('species'), form: int(0, 63) })),
    // 0.54.0: mod apps' state (same schema; older saves hold none).
    appState: opt(dict(id, json)),
    // 0.55.0: mod apps turned off, with why (same schema).
    appsOff: opt(dict(id, str(/^[^]{1,4000}$/))),
  },
  (v) => {
    if ((v.markers as unknown[]).length !== POKETCH_DEFAULT_MARKERS.length) return `markers has ${(v.markers as unknown[]).length} entries (${POKETCH_DEFAULT_MARKERS.length})`;
    if ((v.history as unknown[]).length > POKETCH_HISTORY_MAX) return `history has more than ${POKETCH_HISTORY_MAX} entries`;
    // A mod app (0.54.0) is checked against the loaded packs once the pack-set rule has run (`checkSave`).
    const apps = v.apps as Id[];
    const bad = apps.find((a) => !isBasePoketchApp(a) && a.includes(':POKETCH_APPID_'));
    if (bad) return `unknown Pokétch app id ${bad}`;
    if (new Set(apps).size !== apps.length) return 'apps has duplicates';
    const states = Object.keys((v.appState ?? {}) as object);
    const stray = states.find((a) => !apps.includes(a as Id) || isBasePoketchApp(a as Id));
    if (stray) return `appState has ${stray}, which is not a registered mod app`;
    const big = Object.entries((v.appState ?? {}) as Record<string, unknown>).find(([, s]) => JSON.stringify(s).length > POKETCH_APP_STATE_CHARS);
    if (big) return `appState of ${big[0]} is over ${POKETCH_APP_STATE_CHARS} characters of JSON`;
    const off = Object.keys((v.appsOff ?? {}) as object).find((a) => !apps.includes(a as Id) || isBasePoketchApp(a as Id));
    if (off) return `appsOff has ${off}, which is not a registered mod app`;
    return v.current === null || apps.includes(v.current as Id) ? undefined : 'current is not a registered app';
  },
);

const stateV12Fields: Record<string, Schema> = { ...stateV11Fields, schemaVersion: lit(12), poketch: poketchSchema };

/** Saves of the Pokétch (v12) before the game records' counts. Only read to migrate. */
export const GAME_STATE_V12_SCHEMA: Schema = obj(stateV12Fields, stateV7Check);

/** contracts `GameRecords` (v13): `counts` by RECORD_* id, each within its kind's high limit (the trainer score is `score`). */
const recordsSchema: Schema = obj(
  {
    score: count,
    hallOfFame: nullable(date),
    timesLinked: count,
    linkBattleWins: count,
    linkBattleLosses: count,
    linkTrades: count,
    counts: dict(str(/^(0|[1-9][0-9]{0,2})$/), int(0, GAME_RECORDS.u32High)),
  },
  (v) => {
    for (const [k, n] of Object.entries(v.counts as Record<string, number>)) {
      const i = Number(k);
      if (i >= GAME_RECORDS.count || i === GAME_RECORDS.trainerScore) return `counts: ${k} is not a counted record id`;
      if (i >= GAME_RECORDS.u32 && n > GAME_RECORDS.u16High) return `counts: u16 record ${k} is ${n}`;
    }
    return undefined;
  },
);

const stateV13Fields: Record<string, Schema> = { ...stateV12Fields, schemaVersion: lit(13), records: recordsSchema };

/** Saves of v13 before the map features. Only read to migrate. */
export const GAME_STATE_V13_SCHEMA: Schema = obj(stateV13Fields, stateV7Check);

const tile = obj({ x: int(0, 0xffff), z: int(0, 0xffff) });
/** contracts `MapFeatures` (v14; decomp PersistedMapFeatures). */
const mapFeaturesSchema: Schema = nullable(
  tagged('kind', {
    'eterna-gym': obj({ kind: lit('eterna-gym'), clock: int(0, 4) }),
    'hearthome-gym': obj({ kind: lit('hearthome-gym'), initialized: bool, correctDoor: int(0, 8), clueX: int(0, 0xffff), clueZ: int(0, 0xffff) }),
    'veilstone-gym': obj({ kind: lit('veilstone-gym'), initialized: bool, bags: arr(tile), stacks: arr(nullable(tile)) }),
    'pastoria-gym': obj({ kind: lit('pastoria-gym'), pressedButton: int(0, 2) }),
    'canalave-gym': obj({ kind: lit('canalave-gym'), platformStates: int(0, 0xffffff) }),
    'sunyshore-gym': obj({ kind: lit('sunyshore-gym'), roomID: int(0, 2), rotationState: int(0, 3) }),
    // 0.29.1 (decomp GreatMarshTramState); same schema v17: older saves hold none.
    'great-marsh': obj({ kind: lit('great-marsh'), tram: int(0, 2) }),
    // 0.37.0 (decomp VillaPersistedData, a dummy int); in the v21 schema, older saves hold none.
    villa: obj({ kind: lit('villa') }),
    // 0.27.18 (decomp DistWorldPersistedData); same schema v15: older saves hold none.
    'distortion-world': obj({
      kind: lit('distortion-world'),
      valid: bool,
      hiddenGhostGroups: int(0, 0xffffff),
      support: nullable(int(0, 14)),
      cameraAngle: tuple(int(0, 0xffff), int(0, 0xffff), int(0, 0xffff)),
      platformFlags: int(0, (1 << DW_PLATFORM_FLAGS) - 1),
      puzzleFlags: int(0, (1 << DW_PUZZLE_FLAGS) - 1),
      movingDir: facing,
      platforms: arr(obj({ zone: ref('zones'), index: int(0, 0xffff), x: int(), y: int(), z: int(), path: int(0, 0xffff) })),
    }),
  }),
);

const stateV14Fields: Record<string, Schema> = { ...stateV13Fields, schemaVersion: lit(14), mapFeatures: mapFeaturesSchema };

/** Saves of v14 (the gym puzzles) before the roamers. Only read to migrate. */
export const GAME_STATE_V14_SCHEMA: Schema = obj(stateV14Fields, stateV7Check);

/** contracts `RoamerState` (v15; decomp SpecialEncounter roamers, roamerRouteIndexes, recentRoutes; RI_MAX = 29 routes). */
const roamerSchema: Schema = obj(
  {
    slots: arr(nullable(obj({ species: ref('species'), level: int(1, 100), pid: int(0, 0xffffffff), ivs: stats(31), hp: int(0, 0xffff), status: pokemonV5Fields.status! }))),
    routes: arr(int(0, 28)),
    current: nullable(ref('zones')),
    previous: nullable(ref('zones')),
  },
  (v) => ((v.slots as unknown[]).length !== ROAMING_SLOTS || (v.routes as unknown[]).length !== ROAMING_SLOTS ? `slots and routes must have ${ROAMING_SLOTS} entries` : undefined),
);

const stateV15Fields: Record<string, Schema> = { ...stateV14Fields, schemaVersion: lit(15), roamers: roamerSchema, fieldRng: opt(prng), escapeLocation: opt(obj({ zone: ref('zones'), x: int(), z: int(), facing })), partyFollower: opt(nullable(obj({ x: int(), z: int(), facing, waiting: bool }))) };

/** Saves of the roamers (v15) before the Hall of Fame. Only read to migrate. */
export const GAME_STATE_V15_SCHEMA: Schema = obj(stateV15Fields, stateV7Check);

/** contracts `HallOfFameMon` (v16; decomp HallOfFamePokemon: up to 4 moves). */
const hallOfFameMon: Schema = obj({ species: ref('species'), form: int(0, 63), level: int(1, 100), pid: int(0, 0xffffffff), otId: int(0, 0xffffffff), nickname: nullable(str()), otName: str(), moves: arr(ref('moves')) }, (v) =>
  (v.moves as unknown[]).length > 4 ? 'at most 4 moves' : undefined,
);
/** contracts `GameState.hallOfFame` (v16): at most HALL_OF_FAME_ENTRIES teams of 1–6, no more entries than the total. */
const hallOfFameSchema: Schema = obj({ total: int(0, HALL_OF_FAME_TOTAL_MAX), entries: arr(obj({ date, party: arr(hallOfFameMon) })) }, (v) => {
  const entries = v.entries as { party: unknown[] }[];
  if (entries.length > HALL_OF_FAME_ENTRIES) return `more than ${HALL_OF_FAME_ENTRIES} entries`;
  if (entries.length > Math.min(v.total as number, HALL_OF_FAME_ENTRIES)) return 'more entries than the total';
  return entries.some((e) => e.party.length < 1 || e.party.length > PARTY_SIZE) ? `an entry's team has 1–${PARTY_SIZE} Pokémon` : undefined;
});

const stateV16Fields: Record<string, Schema> = { ...stateV15Fields, schemaVersion: lit(16), hallOfFame: hallOfFameSchema };

/** Saves of the Hall of Fame (v16) before the fateful-encounter bit and the tablet name. Only read to migrate. */
export const GAME_STATE_V16_SCHEMA: Schema = obj(stateV16Fields, stateV7Check);

const stateV17Fields: Record<string, Schema> = {
  ...stateV16Fields,
  schemaVersion: lit(17),
  tabletName: opt(str(new RegExp(`^.{1,${TABLET_NAME_LENGTH}}$`, 'u'))),
  // 0.29.1, same schema v17: the Safari Game's balls, steps and catches (decomp u16 fields).
  safari: opt(obj({ balls: int(0, 0xffff), steps: int(0, 0xffff), caught: int(0, 0xffff) })),
};
/** Saves of v17 before the berry patches. Only read to migrate. */
export const GAME_STATE_V17_SCHEMA: Schema = obj(stateV17Fields, stateV7Check);

/** The state version this build writes (older ones are migrated on load). */
export const SAVE_SCHEMA_VERSION = 26;

/** Decomp BerryPatch (0.29.0): an empty patch has no berry, stage none and no yield. */
const berryPatchSchema: Schema = obj(
  {
    berry: nullable(ref('items')),
    stage: lit(...BERRY_STAGES),
    stageMinutes: int(0, 0xffff),
    moistureMinutes: int(0, 59),
    replants: int(0, 15),
    yield: int(0, 0xffff),
    moisture: int(0, 100),
    yieldRating: int(0, 5),
    mulch: nullable(ref('items')),
    growing: bool,
  },
  (v) => ((v.stage === 'none') !== (v.berry === null) ? 'a patch has a berry exactly when it has a stage' : undefined),
);

const giftId = lit('darkrai', 'shaymin', 'arceus', 'rotom', 'regigigas');
/** 0.30.0, same schema v18: Mystery Gift (decomp MysteryGift: received flags, WONDER_CARD_SLOTS cards, DELIVERY_SLOTS gifts). */
const mysteryGiftSchema: Schema = obj(
  {
    unlocked: bool,
    received: arr(giftId),
    cards: arr(nullable(obj({ gift: giftId, received: str() }))),
    deliveries: arr(nullable(obj({ gift: giftId, card: int(0, WONDER_CARD_SLOTS - 1) }))),
  },
  (v) => {
    const mg = v as unknown as MysteryGiftState;
    if (mg.cards.length !== WONDER_CARD_SLOTS || mg.deliveries.length !== DELIVERY_SLOTS) return 'the Mystery Gift slots have the wrong count';
    if (new Set(mg.received).size !== mg.received.length) return 'a Mystery Gift is received twice';
    if (mg.cards.some((c) => c && !isDate(c.received))) return 'a Wonder Card has a bad date';
    if (mg.deliveries.some((d) => d && mg.cards[d.card]?.gift !== d.gift)) return "a Mystery Gift's card is missing";
    return undefined;
  },
);

/** The current state's own checks: v7's, and the item wheel's size and duplicates (0.31.0). */
const stateCheck = (v: Record<string, unknown>) => {
  const wheel = v.registeredWheel as Id[] | undefined;
  if (wheel && wheel.length > ITEM_WHEEL_SIZE) return `the item wheel holds ${wheel.length} items (at most ${ITEM_WHEEL_SIZE})`;
  if (wheel && new Set(wheel).size !== wheel.length) return 'an item is on the item wheel twice';
  return stateV7Check(v);
};

/**
 * 0.31.0, same schema v18: the special encounters (decomp SpecialEncounter; core `SpecialEncounterState`): 21 honey
 * trees, the last slathered (21: none), the Poké Radar's charge (0–50) and three records, swarms, the Trophy Garden.
 */
const encountersSchema: Schema = obj(
  {
    honeyTrees: arr(obj({ minutes: int(0, HONEY_SLATHER_MINUTES), slot: int(0, 5), table: int(0, 2), group: int(0, 3), shakes: int(0, 3) })),
    lastHoneyTree: int(0, HONEY_TREES),
    radarCharge: int(0, RADAR_BATTERY_STEPS),
    radarRecords: arr(obj({ species: nullable(ref('species')), count: int(0, RADAR_CHAIN_MAX) })),
    swarms: bool,
    trophyGarden: tuple(nullable(int(0, 15)), nullable(int(0, 15))),
  },
  (v) => ((v.honeyTrees as unknown[]).length !== HONEY_TREES ? `the honey trees must be ${HONEY_TREES}` : (v.radarRecords as unknown[]).length !== RADAR_RECORDS ? `the Poké Radar records must be ${RADAR_RECORDS}` : undefined),
);

/** contracts `FactoryState` (0.37.0): decomp BattleFactorySave, BattleFactoryStreakFlags, the factory's stats. */
const factoryMonRow = obj({ set: int(0, 0xffff), pid: int(0, 0xffffffff), ivs: int(0, 31) });
const factorySchema: Schema = obj(
  {
    active: arr(bool),
    streaks: arr(obj({ record: int(0, 9999), latest: int(0, 9999), recordTrades: int(0, 9999), latestTrades: int(0, 9999) })),
    save: obj({ saved: bool, challengeType: int(0, 3), openLevel: bool, battle: int(0, 6), trainers: arr(int(0, 0xffff)), player: arr(factoryMonRow), opponent: arr(factoryMonRow) }),
  },
  (v) => {
    const f = v as { active: unknown[]; streaks: unknown[]; save: { trainers: unknown[]; player: unknown[]; opponent: unknown[] } };
    if (f.active.length !== 8 || f.streaks.length !== 8) return 'frontier.factory: 8 streak flags and 8 streaks';
    return f.save.trainers.length !== 14 || f.save.player.length !== 4 || f.save.opponent.length !== 4 ? 'frontier.factory.save: 14 trainers and 4 Pokémon a side' : undefined;
  },
);
/** contracts `HallState` (0.37.0): decomp BattleHallSave, BattleHallStreakFlags, the hall's stats, BattleHallWinRecords. */
const hallSchema: Schema = obj(
  {
    active: arr(bool),
    streaks: arr(obj({ current: int(0, 9999), latest: int(0, 9999), species: nullable(ref('species')) })),
    ranks: arr(arr(int(0, 10))),
    save: obj({ saved: bool, challengeType: int(0, 3), battle: int(0, 9), slots: arr(int(0, 5)), trainers: arr(int(0, 0xffff)), opponents: arr(int(0, 0xffff)) }),
    records: arr(dict(ref('species'), int(1, 9999))),
  },
  (v) => {
    const h = v as { active: unknown[]; streaks: unknown[]; ranks: unknown[][]; save: { slots: unknown[]; trainers: unknown[]; opponents: unknown[] }; records: unknown[] };
    if (h.active.length !== 4 || h.streaks.length !== 3 || h.records.length !== 3) return 'frontier.hall: 4 streak flags, 3 streaks and 3 record tables';
    if (h.ranks.length !== 3 || h.ranks.some((r) => r.length !== 18)) return 'frontier.hall.ranks: 18 ranks for each of 3 challenge types';
    return h.save.slots.length !== 2 || h.save.trainers.length !== 20 || h.save.opponents.length !== 20 ? 'frontier.hall.save: 2 slots, 20 trainers, 20 opponents' : undefined;
  },
);

/** contracts `CastleState` (0.39.0): decomp BattleCastleSave, BattleCastlePersistentSave, the castle's stats. */
const statusSchema = str(/^(none|sleep|poison|toxic|burn|freeze|paralysis)$/);
const castleSchema: Schema = obj(
  {
    active: arr(bool),
    heardIntro: bool,
    streaks: arr(obj({ record: int(0, 9999), latest: int(0, 9999), cp: int(0, 9999), recordCp: int(0, 9999), spentCp: int(0, 9999) })),
    ranks: arr(arr(int(1, 3))),
    save: obj({
      saved: bool,
      challengeType: int(0, 3),
      battle: int(0, 6),
      slots: arr(int(0, 5)),
      trainers: arr(int(0, 0xffff)),
      hp: arr(int(0, 0xffff)),
      pp: arr(arr(int(0, 255))),
      status: arr(statusSchema),
      items: arr(nullable(ref('items'))),
      sets: arr(int(0, 0xffff)),
    }),
  },
  (v) => {
    const c = v as { active: unknown[]; streaks: unknown[]; ranks: unknown[][]; save: { slots: unknown[]; trainers: unknown[]; hp: unknown[]; pp: unknown[][]; status: unknown[]; items: unknown[]; sets: unknown[] } };
    if (c.active.length !== 4 || c.streaks.length !== 3 || c.ranks.length !== 3 || c.ranks.some((r) => r.length !== 3)) return 'frontier.castle: 4 streak flags, 3 streaks, 3 × 3 ranks';
    const s = c.save;
    if (s.slots.length !== 3 || s.trainers.length !== 14 || s.sets.length !== 14) return 'frontier.castle.save: 3 slots, 14 trainers, 14 sets';
    return s.hp.length !== 4 || s.pp.length !== 4 || s.pp.some((p) => p.length !== 4) || s.status.length !== 4 || s.items.length !== 4 ? 'frontier.castle.save: HP, 4 PP, status and item for 4 Pokémon' : undefined;
  },
);
/** contracts `ArcadeState` (0.39.0): decomp BattleArcadeSave, BattleArcadeStreakFlags, the arcade's stats. */
const arcadeSchema: Schema = obj(
  {
    active: arr(bool),
    streaks: arr(obj({ record: int(0, 9999), latest: int(0, 9999) })),
    save: obj({ saved: bool, challengeType: int(0, 3), battle: int(0, 6), speed: int(0, 7), randomCursor: bool, slots: arr(int(0, 5)), items: arr(nullable(ref('items'))), trainers: arr(int(0, 0xffff)), sets: arr(int(0, 0xffff)) }),
  },
  (v) => {
    const a = v as { active: unknown[]; streaks: unknown[]; save: { slots: unknown[]; items: unknown[]; trainers: unknown[]; sets: unknown[] } };
    if (a.active.length !== 4 || a.streaks.length !== 3) return 'frontier.arcade: 4 streak flags and 3 streaks';
    return a.save.slots.length !== 3 || a.save.items.length !== 4 || a.save.trainers.length !== 14 || a.save.sets.length !== 14 ? 'frontier.arcade.save: 3 slots, 4 items, 14 trainers, 14 sets' : undefined;
  },
);

/** contracts `FrontierState` (0.34.0): the tower's saved part (decomp WifiBattleTowerRecord, WifiBattleTowerSave, tower stats). */
const frontierSchema: Schema = obj(
  {
    bp: int(0, 9999),
    towerRng: opt(int(0, 0xffffffff)),
    towerFlags: int(0, 0xffff),
    towerRooms: arr(int(0, 0xffff)),
    towerStreaks: arr(obj({ record: int(0, 9999), latest: int(0, 9999) })),
    towerSave: obj({
      inProgress: bool,
      mode: int(0, 6),
      nextOpponent: int(0, 255),
      slots: arr(int(0, 255)),
      trainers: arr(int(0, 0xffff)),
      seed: int(0, 0xffffffff),
      partner: int(0, 7),
      partnerParty: opt(obj({ otId: int(0, 0xffffffff), sets: arr(int(0, 0xffff)), pids: arr(int(0, 0xffffffff)), reserved: bool })),
    }),
    // 0.37.0, optional (no schema bump): the Factory's and the Hall's saved parts.
    factory: opt(factorySchema),
    hall: opt(hallSchema),
    // 0.39.0, optional (no schema bump): the Castle's and the Arcade's.
    castle: opt(castleSchema),
    arcade: opt(arcadeSchema),
  },
  (v) => {
    const f = v as { towerRooms: unknown[]; towerStreaks: unknown[]; towerSave: { slots: unknown[]; trainers: unknown[] } };
    if (f.towerRooms.length !== 6 || f.towerStreaks.length !== 5) return 'frontier: 6 tower rooms and 5 tower streaks';
    return f.towerSave.slots.length !== 4 || f.towerSave.trainers.length !== 14 ? 'frontier.towerSave: 4 slots and 14 trainers' : undefined;
  },
);

const stateV18Fields: Record<string, Schema> = { ...stateV17Fields, schemaVersion: lit(18), berryPatches: arr(berryPatchSchema), mysteryGift: opt(mysteryGiftSchema), encounters: opt(encountersSchema) };
/** Saves of the berry patches, Mystery Gift and the special encounters (v18) before the contest condition and the Poffin and Fashion Cases. Only read to migrate. */
export const GAME_STATE_V18_SCHEMA: Schema = obj(stateV18Fields, stateV7Check);

/** contracts `Poffin` (decomp Poffin): a type and five flavours and the smoothness (u8). */
const poffinSchema: Schema = obj({ type: int(0, POFFIN_TYPES - 1), flavors: tuple(int(0, 255), int(0, 255), int(0, 255), int(0, 255), int(0, 255)), smoothness: int(0, 255) });
/** contracts `FashionCase` (decomp FashionCase): a count per accessory (9 or 1 at most), the backdrops once each. */
const fashionCaseSchema: Schema = obj({ accessories: arr(int(0, ACCESSORIES.maxNonUnique)), backdrops: arr(int(0, ACCESSORIES.backdrops - 1)) }, (v) => {
  const fc = v as unknown as FashionCase;
  if (fc.accessories.length !== ACCESSORIES.count) return `accessories has ${fc.accessories.length} entries (${ACCESSORIES.count})`;
  if (fc.accessories.some((n, i) => i >= ACCESSORIES.nonUnique && n > ACCESSORIES.maxUnique)) return 'a unique accessory is held more than once';
  return new Set(fc.backdrops).size === fc.backdrops.length ? undefined : 'a backdrop is held twice';
});

/**
 * 0.33.0, same schema v19: the Underground (contracts `UndergroundState`): inventories within their limits, sizes 1–99,
 * spheres of the five types, mining ids, the spots and buried spheres on Underground tiles.
 */
const L = UNDERGROUND_LIMITS;
const ugTile = { x: int(0, L.max.x), z: int(0, L.max.z) };
const undergroundV19Fields: Record<string, Schema> = {
    seed: int(0, 0xffffffff),
    respawn: bool,
    mined: bool,
    spheres: arr(obj({ type: int(1, 5), size: int(1, L.sphereSize) })),
    treasures: arr(int(11, 59)),
    traps: arr(int(1, 33)),
    goods: arr(int(1, 138)),
    goodsPc: arr(int(1, 138)),
    buried: arr(obj({ ...ugTile, type: int(1, 5), size: int(1, L.sphereSize), growth: int(0, L.sphereSize) })),
    spots: arr(obj(ugTile)),
    spawnedTraps: arr(nullable(obj({ trap: int(1, 33), ...ugTile }))),
    plates: int(0, 0xffff),
    records: obj({ spheresDug: int(0, 999999), fossilsDug: int(0, 999999), otherDug: int(0, 999999) }),
    steps: int(0, 99),
    vendorTalks: arr(int(0, 19)),
};
const undergroundV19Check = (v: Record<string, unknown>) => {
  const u = v as unknown as UndergroundState;
  const over = (['spheres', 'treasures', 'traps', 'goods', 'goodsPc', 'buried', 'spots'] as const).find((k) => u[k].length > { spheres: L.spheres, treasures: L.treasures, traps: L.traps, goods: L.goods, goodsPc: L.goodsPc, buried: L.buried, spots: L.spots }[k]);
  if (over) return `underground.${over} is over its limit`;
  return u.spawnedTraps.length !== L.spawnedTraps ? `underground.spawnedTraps must have ${L.spawnedTraps} slots` : undefined;
};
/** The Underground of saves v19–v20 (no laid traps, no base). Only read to migrate. */
const undergroundV19Schema: Schema = obj(undergroundV19Fields, undergroundV19Check);
/** core `SecretBase`: the entrance on an Underground tile, 15 goods and 16 boulders on the base's tiles. */
const baseTile = { x: int(0, 31), z: int(0, 31) };
const secretBaseSchema: Schema = obj(
  {
    entrance: obj({ ...ugTile, dir: lit('up', 'down', 'left', 'right') }),
    goods: arr(nullable(obj({ good: int(1, 138), ...baseTile, slot: int(0, L.goodsPc - 1) }))),
    boulders: arr(nullable(obj(baseTile))),
  },
  (v) => ((v.goods as unknown[]).length !== L.placedGoods || (v.boulders as unknown[]).length !== L.boulders ? `underground.base must have ${L.placedGoods} goods and ${L.boulders} boulder slots` : undefined),
);
/**
 * 0.37.0, schema v21: the Underground with the player's laid traps (`placedTraps`), the secret base (`base`) and the
 * records of traps set off and base moves; every placed good's PC slot holds a good.
 */
const undergroundSchema: Schema = obj(
  {
    ...undergroundV19Fields,
    records: obj({ spheresDug: int(0, 999999), fossilsDug: int(0, 999999), otherDug: int(0, 999999), trapsTriggered: int(0, 999999), baseMoves: int(0, 999999) }),
    placedTraps: arr(obj({ trap: int(1, 31), ...ugTile })),
    base: nullable(secretBaseSchema),
  },
  (v) => {
    const u = v as unknown as UndergroundState;
    const old = undergroundV19Check(v);
    if (old) return old;
    if (u.placedTraps.length > L.placedTraps) return 'underground.placedTraps is over its limit';
    const slots = (u.base?.goods ?? []).flatMap((g) => (g ? [g.slot] : []));
    if (slots.some((s) => s >= u.goodsPc.length)) return 'underground.base has a good whose PC slot is empty';
    return new Set(slots).size === slots.length ? undefined : 'underground.base shows one PC slot twice';
  },
);

const stateV19Fields: Record<string, Schema> = {
    ...stateV18Fields,
    underground: opt(undergroundV19Schema),
    schemaVersion: lit(SAVE_SCHEMA_VERSION),
    party: arr(POKEMON_SCHEMA),
    boxes: arr(obj({ name: str(), wallpaper: int(0, 255), slots: arr(nullable(POKEMON_SCHEMA)) })),
    daycare: daycareOf(POKEMON_SCHEMA),
    poffins: arr(poffinSchema),
    fashionCase: fashionCaseSchema,
    // 0.32.1, optional (no schema bump): the repeat-Repel prompt's item and the registered-item wheel.
    repelItem: opt(ref('items')),
    registeredWheel: opt(arr(ref('items'))),
    // 0.34.0, optional (no schema bump): the Battle Frontier's saved part.
    frontier: opt(frontierSchema),
};
const stateV19Check = (v: Record<string, unknown>) => stateCheck(v) ?? ((v.poffins as unknown[]).length > POFFIN_CASE_SIZE ? `more than ${POFFIN_CASE_SIZE} Poffins` : undefined);
/** Saves of Poffins, the Fashion Case, the Underground and the frontier (v19) before the contest photos. Only read to migrate. */
export const GAME_STATE_V19_SCHEMA: Schema = obj({ ...stateV19Fields, schemaVersion: lit(19) }, stateV19Check);

/** contracts `ContestDressUp`: up to 20 placed accessories, the Pokémon's priority and the backdrop. */
const dressUpSchema: Schema = obj({
  accessories: arr(obj({ accessory: int(0, ACCESSORIES.count - 1), x: int(0, 255), y: int(0, 255), priority: int(-128, 127) })),
  monPriority: int(-128, 127),
  backdrop: int(0, ACCESSORIES.backdrops - 1),
}, (v) => ((v.accessories as unknown[]).length > 20 ? 'more than 20 accessories' : undefined));
/** contracts `ContestPhoto` (schema v20). */
const contestPhotoSchema: Schema = obj({
  mon: obj({ species: ref('species'), form: int(0, 255), pid: int(0, 0xffffffff), otId: int(0, 0xffffffff), nickname: nullable(str()) }),
  trainerName: str(),
  rank: int(0, CONTEST_RANKS.length - 1),
  dressUp: dressUpSchema,
});

const stateV20Fields: Record<string, Schema> = { ...stateV19Fields, contestPhotos: arr(nullable(contestPhotoSchema)) };
const stateV20Check = (v: Record<string, unknown>) => stateV19Check(v) ?? ((v.contestPhotos as unknown[]).length !== CONTEST_TYPES.length ? `contestPhotos must have ${CONTEST_TYPES.length} slots` : undefined);
/** Saves of the contest photos (v20) before the Underground's traps and base. Only read to migrate. */
export const GAME_STATE_V20_SCHEMA: Schema = obj({ ...stateV20Fields, schemaVersion: lit(20) }, stateV20Check);

const stateV21Fields: Record<string, Schema> = { ...stateV20Fields, underground: opt(undergroundSchema) };
/** Saves of the Underground's traps and base (v21) before the Seal Case. Only read to migrate. */
export const GAME_STATE_V21_SCHEMA: Schema = obj({ ...stateV21Fields, schemaVersion: lit(21) }, stateV20Check);

/** contracts `SealCase` (schema v22): 80 loose counts (0–99), 12 capsules of at most 8 seals. */
const sealCaseSchema: Schema = obj({ counts: arr(int(0, SEALS.max)), capsules: arr(ballSealsSchema) }, (v) => {
  const c = v as unknown as SealCase;
  if (c.counts.length !== SEALS.count || c.capsules.length !== SEALS.capsules) return `sealCase must have ${SEALS.count} counts and ${SEALS.capsules} capsules`;
  return c.capsules.some((cap) => cap.length > SEALS.perCapsule) ? `a capsule holds at most ${SEALS.perCapsule} seals` : undefined;
});
/** v22: only party Pokémon have a Ball Capsule, each capsule on one at most (decomp: SET refuses a second holder). */
const stateV22Check = (v: Record<string, unknown>) => {
  const old = stateV20Check(v);
  if (old) return old;
  const st = v as unknown as GameState;
  const stored = [...st.boxes.flatMap((b) => b.slots), ...st.daycare.mons.map((d) => d?.mon ?? null)];
  if (stored.some((m) => m?.capsule)) return 'a Pokémon in a box or the Day-Care has a Ball Capsule';
  const ids = st.party.flatMap((m) => (m.capsule ? [m.capsule.id] : []));
  return new Set(ids).size === ids.length ? undefined : 'two party Pokémon hold the same Ball Capsule';
};
/** contracts `JournalPage` (schema v22; decomp JournalEntry without the online events). */
const journalPageSchema: Schema = obj({
  date: obj({ year: int(0, 99), month: int(1, 12), day: int(1, 31), weekday: int(0, 6) }),
  zone: ref('zones'),
  events: arr(obj({ type: int(1, 40), value: int(0, 0xffff), trainer: int(0, 0x3ff) })),
  mon: nullable(obj({ result: lit('caught', 'defeated'), variant: int(0, 2), timeOfDay: int(0, 15), gender: int(0, 2), species: ref('species') })),
  trainer: nullable(obj({ trainer: ref('trainers'), zone: ref('zones') })),
}, (v) => ((v.events as unknown[]).length > JOURNAL_LOCATION_EVENTS ? `more than ${JOURNAL_LOCATION_EVENTS} location events` : undefined));

const stateV22Fields: Record<string, Schema> = { ...stateV21Fields, sealCase: sealCaseSchema, journal: arr(journalPageSchema) };
const stateV22FullCheck = (v: Record<string, unknown>) => stateV22Check(v) ?? ((v.journal as unknown[]).length > JOURNAL_PAGES ? `more than ${JOURNAL_PAGES} journal pages` : undefined);
/** Saves of the Seal Case and the journal (v22) before the TV. Only read to migrate. */
export const GAME_STATE_V22_SCHEMA: Schema = obj({ ...stateV22Fields, schemaVersion: lit(22) }, stateV22FullCheck);

const word = int(0, 0xffff);
const amityFind = nullable(union(obj({ item: ref('items') }), obj({ accessory: int(0, ACCESSORIES.count - 1) })));
const segment = (kind: string, fields: Record<string, Schema>) => obj({ kind: lit(kind), ...fields });
/** contracts `TvSegmentData` (schema v23), by kind. */
const tvSegmentSchema: Schema = tagged('kind', {
  'catch-success': segment('catch-success', { species: ref('species'), ball: ref('items'), balls: int(1, 999), nickname: nullable(str()) }),
  'catch-failure': segment('catch-failure', { balls: int(3, 999), fainted: bool }),
  fishing: segment('fishing', { rod: ref('items'), species: nullable(ref('species')) }),
  'hidden-item': segment('hidden-item', { item: ref('items'), location: int(0, 0xffff) }),
  shopping: segment('shopping', { item: ref('items'), amount: int(10, 999) }),
  egg: segment('egg', { species: ref('species'), location: int(0, 0xffff) }),
  'name-change': segment('name-change', { species: ref('species'), nickname: str() }),
  'ug-treasure': segment('ug-treasure', { item: int(0, 0xffff), amount: int(0, 0xffff) }),
  safari: segment('safari', { species: ref('species'), caught: int(1, 0xff) }),
  storage: segment('storage', { species: ref('species'), male: bool }),
  berries: segment('berries', { berry: ref('items'), amount: int(0, 0xffff) }),
  'no-berries': segment('no-berries', { berry: ref('items') }),
  'seal-club': segment('seal-club', { species: ref('species'), seal: int(0, 0xff) }),
  'villa-empty': segment('villa-empty', {}),
  villa: segment('villa', { furniture: int(0, 0xff) }),
  'tower-streak': segment('tower-streak', { species: ref('species'), streak: int(0, 0xffffffff), single: bool }),
  size: segment('size', { species: ref('species'), size: int(0, 0xffffffff) }),
  slots: segment('slots', { before: int(0, 0xffffffff), after: int(0, 0xffffffff), spent: int(0, 0xffffffff) }),
  ribbons: segment('ribbons', { species: ref('species'), nickname: nullable(str()), ribbon: int(0, 0xff), count: int(0, 0xff) }),
  traps: segment('traps', { trap: int(0, 0xffff), count: int(0, 999) }),
  bp: segment('bp', { total: int(30, 9999) }),
  'tower-corner': segment('tower-corner', { win: bool, streak: int(0, 0xffff), word }),
  'your-pokemon': segment('your-pokemon', { species: ref('species'), nickname: nullable(str()), word }),
  poketch: segment('poketch', { app: nullable(id), word }),
  contest: segment('contest', { species: ref('species'), type: int(0, CONTEST_TYPES.length - 1), rank: int(0, CONTEST_RANKS.length - 1), placement: int(1, 4), word }),
  photo: segment('photo', { species: ref('species'), word }),
  personality: segment('personality', { type: int(1, 17) }),
  poffin: segment('poffin', { poffin: int(0, POFFIN_TYPES - 1), word }),
  amity: segment('amity', { species: ref('species'), nature: int(0, 24), found: amityFind, word }),
  'frontier-single': segment('frontier-single', { species: ref('species'), nickname: nullable(str()), word }),
  'in-your-face': segment('in-your-face', { question: lit(1, 2, 3, 4), word }),
});
const tvListSchema: Schema = arr(nullable(obj({ data: tvSegmentSchema, plays: int(0, TV.plays) })));
const TV_LISTS = Object.values(TV_SAVED_TYPES);
/** contracts `TvState` (schema v23). */
const tvSchema: Schema = obj(
  {
    played: arr(int(1, 0xff)),
    slotMinutes: int(0, TV.slotMinutes),
    finished: bool,
    interviews: tvListSchema,
    sightings: tvListSchema,
    records: tvListSchema,
    pending: obj({
      contest: nullable(obj({ species: ref('species'), type: int(0, CONTEST_TYPES.length - 1), rank: int(0, CONTEST_RANKS.length - 1), placement: int(1, 4) })),
      amity: nullable(obj({ species: ref('species'), nature: int(0, 24), found: amityFind })),
      poffin: nullable(int(0, POFFIN_TYPES - 1)),
      tower: nullable(obj({ win: bool, streak: int(0, 0xffff) })),
      safari: nullable(ref('species')),
      hall: nullable(obj({ species: ref('species'), nickname: nullable(str()) })),
      bp: int(0, 9999),
    }),
  },
  (v) => {
    const tv = v as unknown as TvState;
    if (tv.played.length > TV.played) return `tv.played holds more than ${TV.played}`;
    const wrong = TV_LISTS.find((k) => tv[k].length !== TV.slots || tv[k].some((r) => r && TV_SAVED_TYPES[tvSegmentId(r.data).type] !== k));
    return wrong ? `tv.${wrong} must hold ${TV.slots} slots of its own type` : undefined;
  },
);
/** contracts `DressUpPhoto` (schema v23). */
const dressUpPhotoSchema: Schema = obj(
  {
    mon: obj({ species: ref('species'), form: int(0, 255), pid: int(0, 0xffffffff), otId: int(0, 0xffffffff), nickname: nullable(str()), x: int(0, 255), y: int(0, 255) }),
    trainerName: str(),
    trainerGender: lit('male', 'female'),
    dressUp: dressUpSchema,
    title: nullable(word),
  },
  (v) => ((v as unknown as DressUpPhoto).dressUp.accessories.length > DRESS_UP_PHOTOS.accessories ? `a gallery photo keeps at most ${DRESS_UP_PHOTOS.accessories} accessories` : undefined),
);

const stateV23Fields: Record<string, Schema> = {
  ...stateV22Fields,
  tv: tvSchema,
  dressUpPhotos: arr(nullable(dressUpPhotoSchema)),
  // 0.47.1, same schema v23: the trainer appearance (decomp TrainerInfo appearance, a u8); older saves hold none.
  appearance: opt(int(0, 0xff)),
};
const stateV23Check = (v: Record<string, unknown>) => stateV22FullCheck(v) ?? ((v.dressUpPhotos as unknown[]).length !== DRESS_UP_PHOTOS.count ? `dressUpPhotos must have ${DRESS_UP_PHOTOS.count} slots` : undefined);
/** Saves of the TV and the gallery (v23) before the tough words. Only read to migrate. */
export const GAME_STATE_V23_SCHEMA: Schema = obj({ ...stateV23Fields, schemaVersion: lit(23) }, stateV23Check);

const stateV24Fields: Record<string, Schema> = {
  ...stateV23Fields,
  unlockedToughWords: int(0, 0xffffffff),
  // 0.60.0, same schema v24: HeartGold's Pokégear (NUM_PHONE_CONTACTS 75).
  // 0.70.0, same schema: the flute played last.
  flute: opt(lit('black', 'white')),
  pokegear: opt(obj({ cards: int(0, 3), contacts: arr(int(0, 74)) }, (v) => (new Set(v.contacts as number[]).size !== (v.contacts as number[]).length ? 'a phone contact is registered twice' : undefined))),
};
/** Saves of the tough words (v24; decomp unlockedToughWordBits, a u32) before mail. Only read to migrate. */
export const GAME_STATE_V24_SCHEMA: Schema = obj({ ...stateV24Fields, schemaVersion: lit(24) }, stateV23Check);

const stateV25Fields: Record<string, Schema> = { ...stateV24Fields, mailbox: arr(mailSchema) };
const stateV25Check = (v: Record<string, unknown>) => stateV23Check(v) ?? ((v.mailbox as unknown[]).length > MAIL.mailbox ? `more than ${MAIL.mailbox} mails in the mailbox` : undefined);
/** Saves of the PC's mailbox (v25; and the mail Pokémon hold) before the poison's steps. Only read to migrate. */
export const GAME_STATE_V25_SCHEMA: Schema = obj({ ...stateV25Fields, schemaVersion: lit(25) }, stateV25Check);

/** v26: the poison's step count. */
export const GAME_STATE_SCHEMA: Schema = obj({ ...stateV25Fields, schemaVersion: lit(SAVE_SCHEMA_VERSION), poisonSteps: int(0, POISON_STEPS - 1), badgePolish: opt(dict(id, int(0, BADGE_POLISH.max))) }, stateV25Check);

const envelope = (state: Schema): Schema =>
  obj({
    format: lit('lantern-nds-save'),
    version: lit(1),
    savedAt: str(),
    state,
  });

export const SAVE_SCHEMA: Schema = envelope(GAME_STATE_SCHEMA);
const OLD_SAVE_SCHEMAS: Record<number, Schema> = {
  1: envelope(GAME_STATE_V1_SCHEMA),
  2: envelope(GAME_STATE_V2_SCHEMA),
  3: envelope(GAME_STATE_V3_SCHEMA),
  4: envelope(GAME_STATE_V4_SCHEMA),
  5: envelope(GAME_STATE_V5_SCHEMA),
  6: envelope(GAME_STATE_V6_SCHEMA),
  7: envelope(GAME_STATE_V7_SCHEMA),
  8: envelope(GAME_STATE_V8_SCHEMA),
  10: envelope(GAME_STATE_V10_SCHEMA),
  11: envelope(GAME_STATE_V11_SCHEMA),
  12: envelope(GAME_STATE_V12_SCHEMA),
  13: envelope(GAME_STATE_V13_SCHEMA),
  14: envelope(GAME_STATE_V14_SCHEMA),
  15: envelope(GAME_STATE_V15_SCHEMA),
  16: envelope(GAME_STATE_V16_SCHEMA),
  17: envelope(GAME_STATE_V17_SCHEMA),
  18: envelope(GAME_STATE_V18_SCHEMA),
  19: envelope(GAME_STATE_V19_SCHEMA),
  20: envelope(GAME_STATE_V20_SCHEMA),
  21: envelope(GAME_STATE_V21_SCHEMA),
  22: envelope(GAME_STATE_V22_SCHEMA),
  23: envelope(GAME_STATE_V23_SCHEMA),
  24: envelope(GAME_STATE_V24_SCHEMA),
  25: envelope(GAME_STATE_V25_SCHEMA),
};

/**
 * Seed of the wild-encounter stream, derived from the game seed (or, for migrated saves, the main
 * stream's state) so it never shares values with the main stream.
 */
export function encounterSeed(seed: number): number {
  let x = (seed ^ 0x454e4352) >>> 0; // "ENCR"
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

/** A v1–v4 party member (contracts < 0.9 `Monster`). */
interface MonsterV4 {
  species: Id;
  level: number;
  heldItem?: Id;
  moves?: Id[];
}
/** The fields v7 added. */
type V7Fields = 'startDate' | 'playTime' | 'coins' | 'registeredItem' | 'wallpapersUnlocked' | 'repel' | 'records' | 'signature' | 'options';
/** A Pokémon of schemas v5–v10 (no markings, no ribbons). */
type PokemonV10 = Omit<Pokemon, 'markings' | 'ribbons'>;
/** A Pokémon of schemas v11–v18 (no condition). */
type PokemonV18 = Omit<Pokemon, 'condition'>;
/** v18 (berries, Mystery Gift): no condition, no Poffin Case, no Fashion Case. */
/** v20 (the contest photos): the Underground without laid traps, a base or their records. */
type UndergroundV20 = Omit<UndergroundState, 'placedTraps' | 'base' | 'records'> & { records: Omit<UndergroundState['records'], 'trapsTriggered' | 'baseMoves'> };
/** v25 (mail): no poison steps. */
type StateV25 = Omit<GameState, 'schemaVersion' | 'poisonSteps'> & { schemaVersion: 25 };
/** v24 (the tough words): no mailbox. */
type StateV24 = Omit<StateV25, 'schemaVersion' | 'mailbox'> & { schemaVersion: 24 };
/** v23 (the TV, the gallery): no unlocked tough words. */
type StateV23 = Omit<StateV24, 'schemaVersion' | 'unlockedToughWords'> & { schemaVersion: 23 };
/** v22 (the Seal Case, the journal): no TV, no gallery photos. */
type StateV22 = Omit<StateV23, 'schemaVersion' | 'tv' | 'dressUpPhotos'> & { schemaVersion: 22 };
/** v21 (the Underground's traps and base): no Seal Case. */
type StateV21 = Omit<StateV22, 'schemaVersion' | 'sealCase' | 'journal'> & { schemaVersion: 21 };
type StateV20 = Omit<StateV21, 'schemaVersion' | 'underground'> & { schemaVersion: 20; underground?: UndergroundV20 };
/** v19 (Poffins, the Fashion Case, the Underground): no contest photos. */
type StateV19 = Omit<StateV20, 'schemaVersion' | 'contestPhotos' | 'contest'> & { schemaVersion: 19 };
type StateV18 = Omit<StateV19, 'schemaVersion' | 'party' | 'boxes' | 'daycare' | 'poffins' | 'fashionCase'> & {
  schemaVersion: 18;
  party: PokemonV18[];
  boxes: { name: string; wallpaper: number; slots: (PokemonV18 | null)[] }[];
  daycare: { mons: ({ mon: PokemonV18; steps: number } | null)[]; offspring: number; stepCounter: number };
};
/** v17: no berry patches. */
type StateV17 = Omit<StateV18, 'schemaVersion' | 'berryPatches'> & { schemaVersion: 17 };
/** v16 (the Hall of Fame): no tablet name, and no Pokémon carries the fateful-encounter bit. */
type StateV16 = Omit<StateV17, 'schemaVersion' | 'tabletName' | 'safari'> & { schemaVersion: 16 };
/** v15 (the roamers): no Hall of Fame. */
type StateV15 = Omit<StateV16, 'schemaVersion' | 'hallOfFame'> & { schemaVersion: 15 };
/** v14 (the gym puzzles): no roamers. */
type StateV14 = Omit<StateV15, 'schemaVersion' | 'roamers'> & { schemaVersion: 14 };
/** v13: no map features. */
type StateV13 = Omit<StateV14, 'schemaVersion' | 'mapFeatures'> & { schemaVersion: 13 };
/** v12 (the Pokétch): records without `counts`. */
type StateV12 = Omit<StateV13, 'schemaVersion' | 'records'> & { schemaVersion: 12; records: Omit<GameState['records'], 'counts'> };
/** v11: the v8 Pokétch (enabled, apps, current). */
type StateV11 = Omit<StateV12, 'schemaVersion' | 'poketch'> & { schemaVersion: 11; poketch: Pick<PoketchState, 'enabled' | 'apps' | 'current'> };
type StateV10 = Omit<StateV11, 'schemaVersion' | 'party' | 'boxes' | 'pokedex' | 'daycare'> & {
  schemaVersion: 10;
  party: PokemonV10[];
  boxes: { name: string; wallpaper: number; slots: (PokemonV10 | null)[] }[];
  pokedex: Omit<GameState['pokedex'], 'forms'>;
  daycare: { mons: ({ mon: PokemonV10; steps: number } | null)[]; offspring: number; stepCounter: number };
};
type StateV8 = Omit<StateV10, 'schemaVersion' | 'daycare'> & { schemaVersion: 8 };
type StateV7 = Omit<StateV8, 'schemaVersion' | 'gameTime'> & { schemaVersion: 7 };
type StateV6 = Omit<StateV7, 'schemaVersion' | V7Fields> & { schemaVersion: 6 };
type StateV5 = Omit<StateV6, 'schemaVersion' | 'previousZone' | 'platformLift'> & { schemaVersion: 5 };
type StateV4 = Omit<StateV5, 'schemaVersion' | 'trainerId' | 'party' | 'boxes' | 'currentBox' | 'bag' | 'pokedex'> & {
  schemaVersion: 4;
  party: MonsterV4[];
  items: Record<Id, number>;
  pokedex: { obtained: boolean; national: boolean };
};
type StateV3 = Omit<StateV4, 'schemaVersion' | 'cyclingGear' | 'weather' | 'specialLocation'> & { schemaVersion: 3 };
type StateV2 = Omit<StateV3, 'schemaVersion' | 'seed'> & { schemaVersion: 2 };
type StateV1 = Omit<StateV2, 'schemaVersion' | 'objects' | 'follower' | 'encounterRng' | 'badges' | 'pokedex' | 'poketch' | 'playerState'> & {
  schemaVersion: 1;
  objects: Omit<ObjectState, 'zone' | 'wander'>[];
  follower: (Omit<ObjectState, 'zone' | 'wander'> & { sprite: Id; label?: Id }) | null;
};

/**
 * v1 → v2: objects (and the follower) belong to the player's zone, new progress fields start empty, and
 * the encounter stream is derived from the main stream's saved state.
 */
export function migrateStateV1(v1: StateV1): StateV2 {
  const zone = v1.player.zone;
  return {
    ...v1,
    schemaVersion: 2,
    objects: v1.objects.map((o) => ({ zone, ...o })),
    follower: v1.follower ? { zone, ...v1.follower } : null,
    encounterRng: { seed: encounterSeed(v1.rng.seed) },
    badges: [],
    pokedex: { obtained: false, national: false },
    poketch: { enabled: false, apps: [], current: null },
    playerState: 'walk',
  };
}

/** v2 → v3: the new-game seed is not known any more; the main stream's saved state stands in for it. */
export function migrateStateV2(v2: StateV2): StateV3 {
  return { ...v2, schemaVersion: 3, seed: v2.rng.seed };
}

/**
 * v3 → v4: the weather is the player's zone's header weather (`registries.zones`; a yearly value is
 * resolved by the world on the next map change), gear 0, no special location.
 */
export function migrateStateV3(v3: StateV3, registries: Registries): StateV4 {
  const zone = registries.zones.get(v3.player.zone);
  if (!zone) throw new SaveError(`invalid save: state.player.zone: unknown zones ${v3.player.zone}`);
  return { ...v3, schemaVersion: 4, cyclingGear: 0, weather: zone.weather, specialLocation: null };
}

/**
 * v4 → v5 (the Pokémon model): party members become real Pokémon (PID and IVs from the seed per slot,
 * the player as OT, the pack's ball, the kept moves or the default ones), items move into their bag
 * pockets (in item order), boxes start empty with their default names, the trainer id and Pokédex sets
 * are derived (party species seen and caught).
 */
export function migrateStateV4(v4: StateV4, registries: Registries): StateV5 {
  const record = [...registries.newGame.values()][0];
  if (!record) throw new SaveError('invalid save: the packs have no newGame record');
  const { party, items, pokedex, ...rest } = v4;
  const dex = new Dex(registries);
  const trainerId = trainerIdFor(v4.seed);
  const trainer = { otId: trainerId, otName: v4.names.player, otGender: v4.gender };
  const mons = party.map((m, slot) =>
    createPokemon(dex, { species: m.species, level: m.level, ...setupPidIvs(v4.seed, slot), ...trainer, ball: pokeBallOf(registries), heldItem: m.heldItem ?? null, ...(m.moves ? { moves: m.moves } : {}) }),
  );
  const bag = emptyBag(record.pockets);
  const order = (id: Id) => registries.items.get(id)?.sourceIndex ?? 0;
  for (const [item, count] of Object.entries(items).sort(([a], [b]) => order(a as Id) - order(b as Id))) {
    const rec = registries.items.get(item as Id);
    const pocket = record.pockets.find((p) => p.name === rec?.pocket);
    if (!rec || !pocket) throw new SaveError(`invalid save: state.items.${item}: no bag pocket`);
    if (!addItem(bag, pocket, rec.id, Math.min(count, pocket.max), order)) throw new SaveError(`invalid save: state.items.${item}: does not fit the bag`);
  }
  const species = [...new Set(party.map((m) => m.species))];
  const boxes = record.boxNames.map((text, i) => {
    const name = registries.texts.get(text);
    if (!name) throw new SaveError(`newGame box name: unknown text ${text}`);
    return { name: name.text, wallpaper: i % DEFAULT_WALLPAPERS, slots: Array.from({ length: BOX_SIZE }, () => null) };
  });
  return { ...rest, schemaVersion: 5, trainerId, party: mons, boxes, currentBox: 0, bag, pokedex: { ...pokedex, seen: species, caught: species } };
}

/** v5 → v6: no previous zone is known and no platform lift was entered yet. */
export function migrateStateV5(v5: StateV5): StateV6 {
  return { ...v5, schemaVersion: 6, previousZone: null, platformLift: null };
}

/**
 * v6 → v7: the play time from the tick counter, no start date (the card shows the blank date), no
 * coins, no registered item, no extra wallpapers, no Repel steps, empty records, no signature, and the
 * DS option defaults (the device kept them before; text speed stays a device option).
 */
export function migrateStateV6(v6: StateV6): StateV7 {
  const seconds = Math.min(Math.floor(v6.tick / 30), PLAY_HOURS_MAX * 3600 + 59 * 60 + 59);
  return {
    ...v6,
    schemaVersion: 7,
    startDate: null,
    playTime: { hours: Math.floor(seconds / 3600), minutes: Math.floor(seconds / 60) % 60, seconds: seconds % 60 },
    coins: 0,
    registeredItem: null,
    wallpapersUnlocked: 0,
    repel: 0,
    records: { score: 0, hallOfFame: null, timesLinked: 0, linkBattleWins: 0, linkBattleLosses: 0, linkTrades: 0 },
    signature: null,
    options: { sound: DEFAULT_DEVICE_OPTIONS.sound, battleScene: DEFAULT_DEVICE_OPTIONS.battleScene, battleStyle: DEFAULT_DEVICE_OPTIONS.battleStyle, buttonMode: DEFAULT_DEVICE_OPTIONS.buttonMode, frame: DEFAULT_DEVICE_OPTIONS.frame },
  };
}

/**
 * v7 → v8: the saved clock is not known; it starts at DEFAULT_CLOCK with no penalty. The load moves it to
 * the game clock (as after any time away).
 */
export function migrateStateV7(v7: StateV7): StateV8 {
  return { ...v7, schemaVersion: 8, gameTime: { now: { ...DEFAULT_CLOCK }, penaltyMinutes: 0 } };
}

/**
 * v8 → v10 (daycare; v9 was a draft number, never released): an empty daycare. Eggs
 * keep their friendship, which is now their egg cycles (earlier eggs had the species' base friendship).
 */
export function migrateStateV8(v8: StateV8): StateV10 {
  return { ...v8, schemaVersion: 10, daycare: emptyDaycare() };
}

/**
 * v10 → v11: Pokémon get no markings and no ribbons; the Pokédex's seen forms and genders
 * are not known, so each caught species gets those of the Pokémon owned now (party, then boxes; the DS
 * recorded them at the catch), and seen-only species none.
 */
export function migrateStateV10(v10: StateV10, registries: Registries): StateV11 {
  const upgrade = (m: PokemonV10): PokemonV18 => ({ ...m, markings: 0, ribbons: [] });
  const party = v10.party.map(upgrade);
  const boxes = v10.boxes.map((b) => ({ ...b, slots: b.slots.map((m) => (m ? upgrade(m) : null)) }));
  const daycare = { ...v10.daycare, mons: v10.daycare.mons.map((d) => (d ? { ...d, mon: upgrade(d.mon) } : null)) };
  const state: StateV11 = { ...v10, schemaVersion: 11, party, boxes, daycare, pokedex: { ...v10.pokedex, forms: {} } };
  const caught = new Set(v10.pokedex.caught);
  for (const mon of [...party, ...boxes.flatMap((b) => b.slots)]) if (mon && !mon.isEgg && caught.has(mon.species)) markSeen(state, mon.species, seenFormOf(registries, mon));
  return state;
}

/**
 * v11 → v12 (the Pokétch; it only touches `poketch`): the apps and the current app are kept; the rest is a
 * new Pokétch's (decomp Poketch_Init: no steps, green, alarm off, the default markers, no dot art, no
 * history). The current app, if any, must be registered (the card used to show the first app otherwise).
 */
export function migrateStateV11(v11: StateV11): StateV12 {
  const { enabled, apps, current } = v11.poketch;
  return { ...v11, schemaVersion: 12, poketch: { ...newPoketchState(), enabled, apps: [...apps], current: current !== null && apps.includes(current) ? current : (apps[0] ?? null) } };
}

/** v12 → v13: no game record was counted yet. */
export function migrateStateV12(v12: StateV12): StateV13 {
  return { ...v12, schemaVersion: 13, records: { ...v12.records, counts: {} } };
}

/**
 * v13 → v14 (the map features): a save in a gym room gets that gym's freshly selected slot, as if its
 * onTransition had just run (Eterna's clock is rebuilt from its saved var; Veilstone and Hearthome start their
 * puzzle again); elsewhere none.
 */
export function migrateStateV13(v13: StateV13, registries: Registries): StateV14 {
  const gyms = [...registries.newGame.values()][0]?.gyms;
  const zone = v13.player.zone;
  const mapFeatures: GameState['mapFeatures'] =
    !gyms ? null
    : zone === gyms.eterna.zone ? { kind: 'eterna-gym', clock: 0 }
    : zone === gyms.veilstone.zone ? { kind: 'veilstone-gym', initialized: false, bags: [], stacks: [] }
    : gyms.hearthome.rooms.some((r) => r.zone === zone) ? { kind: 'hearthome-gym', initialized: false, correctDoor: 0, clueX: 0, clueZ: 0 }
    : null;
  return { ...v13, schemaVersion: 14, mapFeatures };
}

/** v14 → v15 (the roamers): none was ever activated (activate_roaming_pokemon was a stub). */
export function migrateStateV14(v14: StateV14): StateV15 {
  return { ...v14, schemaVersion: 15, roamers: newRoamerState() };
}

/** v15 → v16 (the Hall of Fame): no entry (clear_game was a stub). */
export function migrateStateV15(v15: StateV15): StateV16 {
  return { ...v15, schemaVersion: 16, hallOfFame: { total: 0, entries: [] } };
}

/**
 * v16 → v17 (the fateful-encounter bit and Route 224's tablet): nothing to add. No Pokémon was fateful
 * (`start_fateful_encounter` was a stub and no distribution existed) and no tablet was written
 * (`open_shaymin_tablet_naming_screen` was a stub), so both stay absent.
 */
export function migrateStateV16(v16: StateV16): StateV17 {
  return { ...v16, schemaVersion: 17 };
}

/**
 * v17 → v18 (the berry patches): every patch as a new game has it (decomp BerryPatches_Init): the berry soil was
 * inert before, so nothing was planted or picked. Packs without berry tables have none.
 */
export function migrateStateV17(v17: StateV17, registries: Registries): StateV18 {
  const tables = [...registries.newGame.values()][0]?.berries;
  return { ...v17, schemaVersion: 18, berryPatches: tables ? newBerryPatches(tables) : [] };
}

/**
 * v18 → v19 (Poffins, the Fashion Case): every Pokémon's condition is 0, as on a DS Pokémon that never ate a Poffin
 * (nothing raised it before; NPC trades kept none), the Poffin Case is empty and the Fashion Case holds nothing
 * (`give_poffin` and `add_accessory` were logged stubs).
 */
export function migrateStateV18(v18: StateV18): StateV19 {
  const upgrade = (m: PokemonV18): Pokemon => ({ ...m, condition: zeroCondition() });
  return {
    ...v18,
    schemaVersion: 19,
    party: v18.party.map(upgrade),
    boxes: v18.boxes.map((b) => ({ ...b, slots: b.slots.map((m) => (m ? upgrade(m) : null)) })),
    daycare: { ...v18.daycare, mons: v18.daycare.mons.map((d) => (d ? { ...d, mon: upgrade(d.mon) } : null)) },
    poffins: [],
    fashionCase: newFashionCase(),
  };
}

/** v19 → v20 (the contest photos): none, as no contest could be won before (`end_contest` was a logged stub). */
export function migrateStateV19(v19: StateV19): StateV20 {
  return { ...v19, schemaVersion: 20, contestPhotos: CONTEST_TYPES.map(() => null) };
}

/**
 * v20 → v21 (the Underground's traps and secret base): no laid traps, no base and none set off or moved, as neither could
 * be laid or dug before (both were logged stubs).
 */
export function migrateStateV20(v20: StateV20): StateV21 {
  const { underground, ...rest } = v20;
  if (!underground) return { ...rest, schemaVersion: 21 };
  return { ...rest, schemaVersion: 21, underground: { ...underground, records: { ...underground.records, trapsTriggered: 0, baseMoves: 0 }, placedTraps: [], base: null } };
}

/**
 * v21 → v22 (the Seal Case, the journal): an empty case and no capsule on any Pokémon, as no seal could be had before
 * (the seal ops were logged stubs); an empty journal (`give_journal` was a logged stub). A save that owns the journal
 * (FLAG_JOURNAL_ACQUIRED) gets today's page at the load (Journal_GetSavedPage), as the DS opens one.
 */
export function migrateStateV21(v21: StateV21): StateV22 {
  return { ...v21, schemaVersion: 22, sealCase: newSealCase(), journal: [] };
}

/**
 * v22 → v23 (the TV, the gallery): an empty TV (no segment could be recorded before: every recorder was a logged stub) whose
 * slot ends at the next minute, and no gallery photo (the gallery's dress-up was a logged stub).
 */
export function migrateStateV22(v22: StateV22): StateV23 {
  return { ...v22, schemaVersion: 23, tv: newTvState(), dressUpPhotos: Array.from({ length: DRESS_UP_PHOTOS.count }, () => null) };
}

/**
 * v23 → v24 (the tough words): none unlocked, as at a new game (decomp EasyChatWords_Init); the Snowpoint expert's
 * commands were logged stubs, so no word could be unlocked before.
 */
export function migrateStateV23(v23: StateV23): StateV24 {
  return { ...v23, schemaVersion: 24, unlockedToughWords: 0 };
}

/**
 * v24 → v25 (mail): an empty mailbox. Mail given to a Pokémon before was never written on, so it stays what it was, a held
 * item without a message.
 */
export function migrateStateV24(v24: StateV24): StateV25 {
  return { ...v24, schemaVersion: 25, mailbox: [] };
}

/** v25 → v26 (field poison): the steps count from 0, as at a new game. */
export function migrateStateV25(v25: StateV25): GameState {
  return { ...v25, schemaVersion: 26, poisonSteps: 0 };
}

export class SaveError extends Error {}
/** The file is not an OpenSinnoh save at all (not JSON, or JSON of another kind). The message is for the player. */
export class NotASaveError extends SaveError {}
/** A save written by a newer version of the game than this one. The message is for the player. */
export class NewerSaveError extends SaveError {}
/**
 * A well-formed save this pack set cannot take (`validateSave`'s pack-set rule): another base pack or version, a mod
 * at another major version, or a mod the save still uses turned off.
 */
export class PackMismatchError extends SaveError {
  constructor(
    message: string,
    /** `id@version` of the packs the save needs and this run does not have (or has at another version). */
    readonly needed: readonly string[] = [],
    /** `id@version` of the packs this run has and the save cannot take (a base pack, or a mod at another major version). */
    readonly extra: readonly string[] = [],
    /** Where the save still uses a mod that is off (`state.player.zone (x:ZONE)`), the first few. */
    readonly uses: readonly string[] = [],
  ) {
    super(message);
  }
}

/** What a save keeps and drops when it loads with other mods (`savePackChange`). */
export interface PackChange {
  /** `id@version` of the mods turned on since the save (their flags and vars start at their initial values). */
  added: string[];
  /** `id@version` of the mods turned off (nothing in the save refers to them). */
  removed: string[];
  /** `id@old→new` of the mods at another version within their major. */
  updated: string[];
  /** The removed mods' flags and vars the save had set, dropped. */
  dropped: number;
}

/** A loaded pack as the pack-set rule sees it (core `LoadedPacks.order`): a mod has a `base`, an add-on is `addon`. */
type SavedPack = { id: string; version: string; cosmetic?: true; base?: string; addon?: true };

const major = (version: string) => version.slice(0, version.indexOf('.'));
const namespaceOf = (id: string) => id.slice(0, id.indexOf(':'));
/** How many places a refusal names. */
const USES_SHOWN = 3;

/**
 * The pack-set rule (docs/decisions.md, Saves): the base pack(s) as saved, exactly; a mod or an add-on may be added (its
 * flags and vars start at their initial values), updated within its major version, or removed. A removed or updated mod's namespace is
 * adapted to what the packs have now: its flags and vars they lack are dropped, saved objects whose event is gone (a
 * patched-in NPC) with them, its Pokétch apps they lack (with their state) and a TV interview naming one, and a previous
 * zone they lack becomes the player's (`GameState.previousZone`, the roamers' recent zones). Anything else of that
 * namespace the save still names and the packs lack (the player standing in its zone, a Pokémon or item of it) refuses
 * the change: a removed mod stays on, an updated one keeps its old version. Edits `state` (packs, flags, vars, objects,
 * apps) to the new set and says what changed; throws `PackMismatchError` otherwise. Cosmetic packs are not part of a
 * save's identity. `state` is a current-schema state.
 */
export function savePackChange(state: GameState, registries: Registries, packs: readonly SavedPack[], labels?: Labels): PackChange {
  const cosmetic = new Set(packs.filter((p) => p.cosmetic).map((p) => p.id));
  const current = packs.filter((p) => !p.cosmetic);
  const saved = state.packs.filter((p) => !cosmetic.has(p.id));
  const savedVersion = new Map(saved.map((p) => [p.id, p.version]));
  const loaded = new Set(current.map((p) => p.id));
  const at = (p: { id: string; version: string }) => `${p.id}@${p.version}`;
  const change: PackChange = { added: [], removed: [], updated: [], dropped: 0 };
  const needed: string[] = [];
  const extra: string[] = [];
  const updated: { id: string; version: string }[] = [];
  // Mods and add-ons come and go (docs/research/johto-expansion.md decision 1); a base game is the save's.
  const optional = (p: SavedPack) => p.base !== undefined || p.addon === true;
  for (const p of current) {
    const v = savedVersion.get(p.id);
    if (v === undefined) {
      if (!optional(p)) extra.push(at(p));
      else change.added.push(at(p));
    } else if (v !== p.version) {
      if (!optional(p) || major(v) !== major(p.version)) {
        needed.push(`${p.id}@${v}`);
        extra.push(at(p));
      } else {
        change.updated.push(`${p.id}@${v}→${p.version}`);
        updated.push({ id: p.id, version: v });
      }
    }
  }
  const removed = saved.filter((p) => !loaded.has(p.id));
  const message = () => `save was made with packs [${saved.map(at).join(', ')}], but [${current.map(at).join(', ')}] are loaded`;
  if (needed.length || extra.length) throw new PackMismatchError(message(), [...needed, ...removed.map(at)], extra);
  const changed = new Set([...removed, ...updated].map((p) => p.id));
  if (changed.size) {
    /** An id of a removed or updated mod that the packs no longer have. */
    const gone = (id: Id | null): id is Id => id !== null && changed.has(namespaceOf(id));
    const lacks = (to: RegistryName | 'labels', id: Id) => gone(id) && (to === 'labels' ? !(labels?.has(id) ?? false) : !registries[to].has(id));
    const flags = Object.fromEntries(Object.entries(state.flags).filter(([k]) => !lacks('flags', k as Id)));
    const vars = Object.fromEntries(Object.entries(state.vars).filter(([k]) => !lacks('vars', k as Id)));
    const names = Object.entries(state.names.extra ?? {}).filter(([k]) => !removed.some((m) => m.id === namespaceOf(k)));
    if (names.length) state.names.extra = Object.fromEntries(names);
    else delete state.names.extra;
    change.dropped = Object.keys(state.flags).length - Object.keys(flags).length + Object.keys(state.vars).length - Object.keys(vars).length;
    state.flags = flags;
    state.vars = vars;
    // An object a mod patched into a base zone has no event without it: its saved place goes too.
    state.objects = state.objects.filter((o) => (registries.distortionRooms.get(o.zone)?.objects ?? registries.zones.get(o.zone)?.events.objects ?? []).some((e) => e.localId === o.localId));
    // Where the player came from, when that is a mod's zone the packs lack (just out of it): the previous location (decomp
    // FieldOverworldState previous, which only get_previous_map_id and Route 206's Cycling Road gate check read, and
    // the next map change overwrites) becomes the zone the player stands in, as the clear's continue sets it; the
    // roamers' recent zones none (a roamer avoids the player's previous route, and no mod zone is a roaming route).
    if (lacks('zones', state.previousZone as Id)) state.previousZone = state.player.zone;
    if (state.roamers.previous !== null && lacks('zones', state.roamers.previous)) state.roamers.previous = null;
    if (state.roamers.current !== null && lacks('zones', state.roamers.current)) state.roamers.current = null;
    // Its Pokétch apps the packs lack go as its flags do (with their state; the current app moves on), and a TV
    // interview naming one. A changed mod's apps that were turned off run again: the new version may have fixed them.
    const p = state.poketch;
    const goneApps = p.apps.filter((a) => gone(a) && !registries.poketchApps.has(a));
    if (goneApps.length) {
      const kept = p.apps.filter((a) => !goneApps.includes(a));
      if (p.current !== null && goneApps.includes(p.current)) p.current = kept[0] ?? null;
      p.apps = kept;
    }
    if (p.appState) for (const a of Object.keys(p.appState) as Id[]) if (gone(a) && !registries.poketchApps.has(a)) delete p.appState[a];
    if (p.appsOff) for (const a of Object.keys(p.appsOff) as Id[]) if (gone(a)) delete p.appsOff[a];
    state.tv.interviews = state.tv.interviews.map((r) => (r?.data.kind === 'poketch' && r.data.app !== null && gone(r.data.app) && !registries.poketchApps.has(r.data.app) ? null : r));
    const uses = collectRefs(GAME_STATE_SCHEMA, state, 'state').filter((u) => u.to !== 'assets' && lacks(u.to, u.id));
    if (uses.length) {
      const inUse = [...removed, ...updated].filter((m) => uses.some((u) => namespaceOf(u.id) === m.id));
      throw new PackMismatchError(`${message()}; the save still uses ${inUse.map((m) => m.id).join(', ')}`, inUse.map(at), [], uses.slice(0, USES_SHOWN).map((u) => `${u.path} (${u.id})`));
    }
    change.removed = removed.map(at);
  }
  if (change.added.length || change.removed.length || change.updated.length) state.packs = current.map(({ id, version }) => ({ id, version }));
  return change;
}

/**
 * Validates an untrusted save against the loaded packs. Throws SaveError naming the field.
 * v1–v25 saves are migrated to v26 (`migrateStateV1` … `migrateStateV25`) after validation. `packs` is the current load order;
 * the save must fit it by the pack-set rule (`savePackChange`), and the returned state is adapted to it.
 */
export function validateSave(input: unknown, registries: Registries, packs: readonly SavedPack[], labels: Labels): SaveEnvelope {
  return checkSave(input, registries, packs, labels).env;
}

/** `validateSave`, and what the pack-set rule changed (mods added, removed, updated; flags and vars dropped). */
export function checkSave(input: unknown, registries: Registries, packs: readonly SavedPack[], labels: Labels): { env: SaveEnvelope; change: PackChange } {
  if (typeof input !== 'object' || input === null || (input as { format?: unknown }).format !== 'lantern-nds-save') throw new NotASaveError('This file is not an OpenSinnoh save.');
  const version = (input as { state?: { schemaVersion?: unknown } } | null)?.state?.schemaVersion;
  if (typeof version === 'number' && version > SAVE_SCHEMA_VERSION) throw new NewerSaveError('This save was made by a newer version of OpenSinnoh. Update the app, then import it again.');
  const old = typeof version === 'number' ? OLD_SAVE_SCHEMAS[version] : undefined;
  try {
    validate(old ?? SAVE_SCHEMA, input);
  } catch (e) {
    if (e instanceof ValidationError) throw new SaveError(`invalid save: ${e.message}`);
    throw e;
  }
  const state = (input as { state: unknown }).state;
  const v3 =
    version === 1 ? migrateStateV2(migrateStateV1(state as StateV1))
    : version === 2 ? migrateStateV2(state as StateV2)
    : version === 3 ? (state as StateV3)
    : null;
  const v4 = v3 ? migrateStateV3(v3, registries) : version === 4 ? (state as StateV4) : null;
  const v5 = v4 ? migrateStateV4(v4, registries) : version === 5 ? (state as StateV5) : null;
  const v6 = v5 ? migrateStateV5(v5) : version === 6 ? (state as StateV6) : null;
  const v7 = v6 ? migrateStateV6(v6) : version === 7 ? (state as StateV7) : null;
  const v8 = v7 ? migrateStateV7(v7) : version === 8 ? (state as StateV8) : null;
  const v10 = v8 ? migrateStateV8(v8) : version === 10 ? (state as StateV10) : null;
  const v11 = v10 ? migrateStateV10(v10, registries) : version === 11 ? (state as StateV11) : null;
  const v12 = v11 ? migrateStateV11(v11) : version === 12 ? (state as StateV12) : null;
  const v13 = v12 ? migrateStateV12(v12) : version === 13 ? (state as StateV13) : null;
  const v14 = v13 ? migrateStateV13(v13, registries) : version === 14 ? (state as StateV14) : null;
  const v15 = v14 ? migrateStateV14(v14) : version === 15 ? (state as StateV15) : null;
  const v16 = v15 ? migrateStateV15(v15) : version === 16 ? (state as StateV16) : null;
  const v17 = v16 ? migrateStateV16(v16) : version === 17 ? (state as StateV17) : null;
  const v18 = v17 ? migrateStateV17(v17, registries) : version === 18 ? (state as StateV18) : null;
  const v19 = v18 ? migrateStateV18(v18) : version === 19 ? (state as StateV19) : null;
  const v20 = v19 ? migrateStateV19(v19) : version === 20 ? (state as StateV20) : null;
  const v21 = v20 ? migrateStateV20(v20) : version === 21 ? (state as StateV21) : null;
  const v22 = v21 ? migrateStateV21(v21) : version === 22 ? (state as StateV22) : null;
  const v23 = v22 ? migrateStateV22(v22) : version === 23 ? (state as StateV23) : null;
  const v24 = v23 ? migrateStateV23(v23) : version === 24 ? (state as StateV24) : null;
  const v25 = v24 ? migrateStateV24(v24) : version === 25 ? (state as StateV25) : null;
  const env: SaveEnvelope = v25 ? { ...(input as SaveEnvelope), state: migrateStateV25(v25) } : (input as SaveEnvelope);
  // Cosmetic packs (art only) are not part of a save's identity: one made before such a pack was added, or
  // while it was loaded, still loads. Mods may come and go by the pack-set rule (`savePackChange`), on a copy.
  const adapted = copyPlain(env.state);
  const change = savePackChange(adapted, registries, packs, labels);
  for (const use of collectRefs(GAME_STATE_SCHEMA, adapted, 'state')) {
    if (use.to === 'assets') continue;
    if (use.to === 'labels' ? !labels.has(use.id) : !registries[use.to].has(use.id)) throw new SaveError(`invalid save: ${use.path}: unknown ${use.to} ${use.id}`);
  }
  // Mod Pokétch apps (0.54.0): the save schema checks only the base apps' ids.
  for (const app of [...adapted.poketch.apps, ...adapted.tv.interviews.flatMap((r) => (r?.data.kind === 'poketch' && r.data.app !== null ? [r.data.app] : []))]) {
    if (!isBasePoketchApp(app) && !registries.poketchApps.has(app)) throw new SaveError(`invalid save: state.poketch: unknown Pokétch app ${app}`);
  }
  return { env: { ...env, state: adapted }, change };
}

export function cloneState(state: GameState): GameState {
  return copyPlain(state);
}

const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** A copy with flags and vars sorted by id, so equal states serialize to equal bytes (the bag keeps its order). */
export function canonicalState(state: GameState): GameState {
  const out = cloneState(state);
  out.flags = sorted(out.flags);
  out.vars = sorted(out.vars);
  return out;
}
