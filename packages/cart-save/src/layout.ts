/**
 * Where everything stands in a Platinum save (docs/research/cartridge-save.md has the table and its sources), for the
 * reader (`map.ts`) and the writer (`export.ts`): offsets in bytes, from the start of the thing the object names.
 */
import type { Facing, Registries, Zone } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';

/** Where each part starts in the general block. */
export const PART = {
  system: 0x0, player: 0x64, party: 0x98, bag: 0x630, varsFlags: 0xdac, poketch: 0x1160, field: 0x1280, pokedex: 0x1328, daycare: 0x1654, palPad: 0x183c, misc: 0x20c4, objects: 0x2858,
  underground: 0x3c60, imageClips: 0x4644, mailbox: 0x4e80, poffins: 0x52e8, mixedRng: 0x5610, journal: 0x5720, trainerCase: 0x5b88, records: 0x61b0, seals: 0x6374, chatot: 0x64ec,
  frontier: 0x68e0, encounters: 0x7f24, globalTrade: 0x8080, tv: 0x8180, rankings: 0x8d50, wifiList: 0x9bf8, wifiHistory: 0xa4c0, mysteryGift: 0xb4c0, palPark: 0xc7f0, linkContest: 0xce80,
  words: 0xceb0, email: 0xcec0, plaza: 0xcf08, end: 0xcf18,
} as const;

/** The parts that end in a CRC-16 of their own, each with the part after it. */
export const CHECKED_PARTS = [['tv', 'rankings'], ['rankings', 'wifiList'], ['wifiHistory', 'mysteryGift'], ['mysteryGift', 'palPark'], ['linkContest', 'words'], ['words', 'email'], ['email', 'plaza']] as const;

/** `clock`: canary, year, month, day, weekday, hour, minute, second (u32s), the day's number, then the times (s64) of the start and of the first Hall of Fame. */
export const SYSTEM = { clock: 16, year: 20, month: 24, day: 28, weekday: 32, hour: 36, minute: 40, second: 44, dayNumber: 48, started: 52, completed: 60, penalty: 68, mysteryGift: 72 } as const;
export const PLAYER = { options: 0, name: 4, id: 20, money: 24, gender: 28, language: 29, badges: 30, appearance: 31, game: 32, flags: 33, coins: 36, hours: 38, minutes: 40, seconds: 41, size: 0x2c } as const;
/** `PLAYER.game`, and the games a Pokémon can come from (decomp VERSION_*). */
export const PLATINUM = 12;
export const HEARTGOLD = 7;
/** The languages the games were made in (decomp LANGUAGE_*; 6 was never used). */
export const LANGUAGES = [1, 2, 3, 4, 5, 7, 8] as const;
export const NAME_LENGTH = 7;
export const NICKNAME_LENGTH = 10;

export const PARTY = { capacity: 0, count: 4, mons: 8, slots: 6 } as const;
/** In the storage block. A box: 30 Pokémon, names of 20 u16. */
export const BOXES = { current: 0, mons: 4, names: 73444, nameSize: 40, nameLength: 8, wallpapers: 74164, extraWallpapers: 74182 } as const;
export const DAYCARE = { stride: 236, mail: 136, otName: 192, monName: 208, steps: 232, offspring: 472, stepCounter: 476, size: 0x1e0 } as const;
export const MAIL_AT = { writerId: 0, gender: 4, language: 5, game: 6, kind: 7, name: 8, icons: 24, forms: 30, sentences: 32, size: 56 } as const;
/** `MAIL_AT.kind` for none, an empty icon, and a sentence's kind for none. */
export const NO_MAIL = 0xff;
export const NO_ICON = 0xffff;
/** An icon is a member of the icon archive (7 members stand before the first), its palette in the upper four bits. */
export const ICON_BASE = 7;
export const EGG_ICON = 494;
export const MANAPHY_EGG_ICON = 495;
/** Icons beyond the species and Eggs: from `first` to `last` the forms of `species`, from `form` on; `own`: Platinum's own forms, whose icon is the first form's with the form apart. */
export const FORM_ICONS: readonly { first: number; last: number; species: number; form: number; own?: true }[] = [
  { first: 496, last: 498, species: 386, form: 1 },
  { first: 499, last: 526, species: 201, form: 0 },
  { first: 527, last: 528, species: 412, form: 1 },
  { first: 529, last: 530, species: 413, form: 1 },
  { first: 531, last: 531, species: 422, form: 1 },
  { first: 532, last: 532, species: 423, form: 1 },
  { first: 533, last: 533, species: 487, form: 1, own: true },
  { first: 534, last: 534, species: 492, form: 1, own: true },
  { first: 535, last: 539, species: 479, form: 1, own: true },
];

/** The bag's pockets: where each starts and how many slots it has. */
export const POCKETS: Record<string, [at: number, slots: number]> = { items: [0, 165], key_items: [660, 50], tmhms: [860, 100], mail: [1260, 12], medicine: [1308, 40], berries: [1468, 64], balls: [1724, 15], battle_items: [1784, 30] };
export const REGISTERED_ITEM = 1904;

export const VARS = 288;
export const FIRST_VAR = 0x4000;
export const FLAGS = 2912;
/** The flags stand after the vars. */
export const FLAGS_AT = VARS * 2;

/** `flags`: bit 0 on, 1 the pedometer counts, 2 the dot art was changed, 3 to 5 the colour. */
export const POKETCH = { flags: 0, appCount: 1, app: 2, apps: 3, appSlots: 32, steps: 36, alarm: 40, dotArt: 42, dotArtSize: 120, marks: 164, month: 168, markers: 169, history: 184, size: 0x118 } as const;
export const FIELD = { at: 0, entrance: 20, previous: 40, special: 60, exit: 80, music: 100, weather: 102, blackOut: 104, camera: 106, history: 108, cyclingGear: 140, runningShoes: 142, playerState: 144, poisonSteps: 148, safariSteps: 150, safariBalls: 152, size: 0xa8 } as const;
/** Into a location: header, warp, x, z, facing. */
export const LOCATION = { zone: 0, warp: 4, x: 8, z: 12, facing: 16 } as const;
/** Into `FIELD.history`: the slot to write next, the cell now, and the cells left behind ({x, z, facing, set}). */
export const HISTORY = { next: 0, x: 4, z: 5, cells: 6 } as const;
export const FACING: readonly Facing[] = ['up', 'down', 'left', 'right'];

export const NATIONAL_DEX = 493;
export const POKEDEX = {
  magic: 0, caught: 4, seen: 68, gender: 132, secondGender: 196, spinda: 260, shellos: 264, gastrodon: 265, burmy: 266, wormadam: 267, unown: 268, languages: 296, formDetection: 792, languageDetection: 793, obtained: 794, national: 795,
  rotom: 796, shaymin: 800, giratina: 801, deoxys: [67, 131], size: 0x324,
} as const;
/** The order of the languages in the Pokédex and among the greetings. */
export const DEX_LANGUAGES = [1, 2, 3, 5, 4, 7] as const;
export const GREETING_LANGUAGES = [1, 2, 3, 4, 5, 7] as const;

/**
 * How the Pokédex keeps the forms seen, for the species that have some: `slots` of `bits` each, the first seen first, all
 * ones for a free one; `forms` how many there are. Deoxys' four lie in the last bytes of two bit sets. `both`: a species of two forms has no free
 * value, so the first form seen stands in both of its bits until the other one is.
 */
export const SEEN_FORMS: Readonly<Record<number, { at: readonly number[]; bits: number; slots: number; forms: number; both?: true }>> = {
  201: { at: [POKEDEX.unown], bits: 8, slots: 28, forms: 28 },
  386: { at: POKEDEX.deoxys, bits: 4, slots: 2, forms: 4 },
  412: { at: [POKEDEX.burmy], bits: 2, slots: 3, forms: 3 },
  413: { at: [POKEDEX.wormadam], bits: 2, slots: 3, forms: 3 },
  422: { at: [POKEDEX.shellos], bits: 1, slots: 2, forms: 2, both: true },
  423: { at: [POKEDEX.gastrodon], bits: 1, slots: 2, forms: 2, both: true },
  479: { at: [POKEDEX.rotom], bits: 3, slots: 6, forms: 6 },
  487: { at: [POKEDEX.giratina], bits: 1, slots: 2, forms: 2, both: true },
  492: { at: [POKEDEX.shaymin], bits: 1, slots: 2, forms: 2, both: true },
};

export const MISC = { berryPatches: 0, patchSize: 14, mapFeatures: 1792, rival: 1828, tablet: 1844, favorite: 1866, extra: 1869, greeting: 1876, extraKeys: 1884, size: 0x78c } as const;
export const BERRY_PATCH = { berry: 0, stage: 1, stageMinutes: 2, moistureMinutes: 4, replants: 6, yield: 8, moisture: 10, yieldRating: 11, mulch: 12, growing: 13 } as const;
/** The kinds of `MISC.mapFeatures` (decomp DynamicMapFeaturesID), each with its state from 4 bytes on. */
export const FEATURES = { pastoria: 1, hearthome: 2, canalave: 3, veilstone: 4, sunyshore: 5, greatMarsh: 6, lift: 7, eterna: 8, distortion: 9, villa: 10 } as const;

/**
 * `MISC.extra`: bit 0 says that the blocks after the Hall of Fame's were made. `MISC.extraKeys`: for each of the five the key its block
 * must start with, then the keys before, then which copy is the newer; 0xffffffff while nothing was saved there.
 */
export const EXTRA_KEYS = { now: 0, before: 20 } as const;

export const OBJECTS = { size: 80, slots: 64 } as const;
export const UNDERGROUND = {
  goods: 0, boulders: 45, records: 80, entranceX: 140, entranceZ: 142, entranceFacing: 144, active: 145, seed: 148, penalty: 152, spawnedTraps: 271, spawnedTrapTiles: 335, spots: 527, spotSlots: 255, placedTraps: 1292, placedTrapTiles: 1308,
  buriedTypes: 1372, buriedGrowth: 1472, buriedSizes: 1572, buriedTiles: 1672, plates: 2060, goodsPc: 2064, traps: 2264, goodsBag: 2304, treasures: 2344, sphereTypes: 2384, sphereSizes: 2424, goodSlots: 2464, steps: 2479, dug: 2480, size: 0x9b4,
} as const;
/** The counts of `UNDERGROUND.records` that the state keeps, by their u32. */
export const DIG_RECORDS = { spheresDug: 4, fossilsDug: 5, otherDug: 6, trapsTriggered: 8, baseMoves: 13 } as const;

export const CLIPS = { dressUp: 0, dressUpSize: 116, dressUps: 11, contest: 1276, contestSize: 152, contests: 5, accessories: 2036, uniqueAccessories: 2068, backdrops: 2076 } as const;
/** A photo's first u32: a free place, or one with a photo. */
export const CLIP = { free: 0x1234, taken: 0x2345 } as const;
export const POFFIN = { size: 8, type: 0, flavors: 1, smoothness: 6, none: 30 } as const;
/** `wifiList`: the console's own id (the DS SDK's DWCUserData), then 32 friends. */
export const WIFI_LIST = { userSize: 0, userFlags: 4, userGame: 36, userCheck: 60, friends: 448, friendSize: 56 } as const;
/** `rankings`: places of friends' groups for the Global Terminal's lists. */
export const RANKING = { size: 24, places: 156, name: 8, nameSize: 16 } as const;
/** `mixedRng` has six players' numbers; the second is the player's own daily one. */
export const MIXED_RNG = { size: 44, players: 6, group: 0, name: 16, own: 44 + 40 } as const;
export const JOURNAL = { size: 112, events: 4, mon: 20, trainer: 24 } as const;
export const TRAINER_CASE = { polish: 0, badges: 8, signature: 32, signatureSize: 1536 } as const;
/** The records from the second on are encrypted, from a sum and a number kept at the end. */
export const RECORDS = { hidden: 4, sum: 440, key: 442, size: 0x1bc } as const;
/** Game record ids the trainer card adds up (trainer_case.c). */
export const RECORD = { localTrades: 19, unk20: 20, localWins: 21, localLosses: 22, wifiTrades: 24, unk25: 25, wifiWins: 26, wifiLosses: 27, unk32: 32, linkContests: 91 } as const;
export const SEAL_CASE = { capsuleSize: 24, counts: 288 } as const;

/** Statistics are u16s by number; `perRoom` counts the Factory's of one battle type. */
export const FRONTIER = { factory: 10, hall: 34, hallStride: 12, castle: 70, castleStride: 8, arcade: 94, tower: 2388, towerNew: 2391, towerRng: 2392, towerFlags: 2396, towerRooms: 2398, sentences: 2748, factoryActive: 5656, hallActive: 5660, castleActive: 5664, castleIntro: 5665, arcadeActive: 5668, size: 0x1628 } as const;
export const ENCOUNTERS = { marsh: 0, swarm: 4, trophy: 12, lastTree: 16, trees: 20, radar: 188, routes: 200, roamers: 208, roamerRoutes: 328, swarms: 334, repel: 335, radarCharge: 336, flute: 337, size: 0x154 } as const;
export const ROAMER = { size: 20, zone: 0, ivs: 4, pid: 8, species: 12, hp: 14, level: 16, status: 17, active: 18 } as const;
export const FLUTES = [undefined, 'black', 'white'] as const;
export const SAFARI_CAUGHT = PART.tv + 2951;
export const WORDS = { greetings: 0, tough: 4 } as const;

/** In the Hall of Fame's own block: 30 places in a ring, `next` the one to write, `total` how often one entered. */
export const FAME = { entry: 364, mon: 60, year: 360, month: 362, day: 363, next: 10920, total: 10924 } as const;
export const FAME_MON = { species: 0, level: 2, form: 3, pid: 4, otId: 8, nickname: 12, otName: 34, moves: 50 } as const;

/** The places a Pokémon can have been met at that Diamond and Pearl know too; for the others their field says "fateful encounter" and Platinum's own field has the place. */
export const oldPlace = (place: number): boolean => place === 0 || (place >= 1 && place <= 111) || (place >= 2000 && place <= 2010) || (place >= 3000 && place <= 3076);
/** Decomp FATEFUL_ENCOUNTER_LOCATION. */
export const FATEFUL_PLACE = 3002;

/** Met places that are no map: nowhere in particular, a trade, and far away. */
export const PLACE = { mysteryZone: 0, linkTrade: 2001, distantLand: 2008 } as const;
/** An Egg's place is who gave it: the Day Care, the Traveling Man, Riley, Cynthia. Each gives it at one map. */
export const EGG_GIVERS: Readonly<Record<number, string>> = { 2000: 'MAP_HEADER_SOLACEON_TOWN', 2009: 'MAP_HEADER_HEARTHOME_CITY', 2010: 'MAP_HEADER_IRON_ISLAND', 2011: 'MAP_HEADER_ETERNA_CITY' };

/** Zones a game cannot be taken up in: link rooms, the Battle Tower's inside, the Underground and unused headers. */
export const UNSAFE = /:MAP_HEADER_(EVERYWHERE|NOTHING|UNDERGROUND|UNION_ROOM|RECORD_MIXING_ROOM|COMMUNICATION_CLUB_\w+|WIFI_PLAZA\w*|UNKNOWN_\d+|BATTLE_TOWER_(ELEVATOR|CORRIDOR|CORRIDOR_MULTI|BATTLE_ROOM|MULTI_BATTLE_ROOM)|DISTORTION_WORLD_\w+)$/;
const TILES_PER_CHUNK = 32;

/** The game can be taken up at this tile's map. */
export function standable(reg: Registries, at: { zone: Id; x: number; z: number }): boolean {
  if (UNSAFE.test(at.zone)) return false;
  const m = reg.matrices.get(reg.zones.get(at.zone)!.matrix)!;
  const [cx, cz] = [Math.floor(at.x / TILES_PER_CHUNK), Math.floor(at.z / TILES_PER_CHUNK)];
  return cx >= 0 && cz >= 0 && cx < m.width && cz < m.height && m.chunks[cz * m.width + cx] !== null;
}

/** Places are named by map label: the outdoor map of a label stands for its houses. */
export function labelZones(reg: Registries): Map<number, Id> {
  const out = new Map<number, Id>();
  const all = [...reg.zones.values()].filter((z) => z.mapPopup?.label).sort((a, b) => (a.sourceIndex ?? 0) - (b.sourceIndex ?? 0));
  const zones = all.filter((z) => !UNSAFE.test(z.id));
  const inside = (z: Zone) => z.mapType === 'indoors' || z.mapType === 'other';
  // The Distortion World is a place to meet someone in, too.
  for (const z of [...zones.filter((z) => !inside(z)), ...zones, ...all]) if (!out.has(z.mapPopup!.label)) out.set(z.mapPopup!.label, z.id);
  return out;
}

export const clamp = (n: number, max: number): number => Math.min(n, max);
export const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
export const bit = (word: number, i: number): boolean => ((word >>> i) & 1) === 1;
