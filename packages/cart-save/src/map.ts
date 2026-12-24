/**
 * A cartridge save as a game state (docs/research/cartridge-save.md has the table): every value the state has a place for,
 * looked up by the game's own numbers in the loaded records. What has no place, or names something the records lack, goes
 * on the `dropped` list for the player to read; nothing is made up in its place.
 */
import {
  ACCESSORIES, baseNs, COINS_MAX, DEFAULT_WALLPAPERS, dexOf, EXTRA_WALLPAPERS, EASY_CHAT_SENTENCE_BANKS, GAME_RECORDS, HALL_OF_FAME_ENTRIES, HALL_OF_FAME_TOTAL_MAX, JOURNAL_LOCATION_EVENTS, JOURNAL_PAGES, MAIL, MONEY_MAX, newGameRecord,
  PLATINUM_BADGES, PLAY_HOURS_MAX, POKETCH_APPS, POKETCH_HISTORY_MAX, POKETCH_PEDOMETER_MAX, poketchAppId, pokeBallOf, ROAMING_SLOTS, SEALS, TRAINER_SCORE_MAX, BERRY_STAGES, WONDER_CARD_SLOTS, DELIVERY_SLOTS,
  type Facing, type FrontierState, type GameState, type MapFeatures, type ObjectState, type PcBox, type Registries, type SeenForm, type Zone,
} from '@opensinnoh/contracts';
import {
  bySharedSource, bySource, calcStats, ENGLISH, HONEY_SLATHER_MINUTES, HONEY_TREES, levelFromExp, RADAR_BATTERY_STEPS, RADAR_CHAIN_MAX, RADAR_RECORDS, STATS, UNDERGROUND_LIMITS,
  type BagSlot, type BallSeal, type Gender, type Id, type Mail, type Numbered, type Pokemon, type SecretBase, type Stats, type StatusCondition,
} from '@opensinnoh/core';
import { easyChatWordText, newArcadeState, newCastleState, newFactoryState, newFrontierState, newHallState, WORD_NONE } from '@opensinnoh/services';
import { CartSaveError, openCartSave, type Bytes, type CartSave } from './file.ts';
import { crypt, isoDate, PARTY_MON, BOX_MON, readBoxMon, readPartyPart, type RawMon, type Six } from './mon.ts';
import { readName } from './text.ts';

/** Where each part starts in the general block. */
export const PART = {
  system: 0x0, player: 0x64, party: 0x98, bag: 0x630, varsFlags: 0xdac, poketch: 0x1160, field: 0x1280, pokedex: 0x1328, daycare: 0x1654, misc: 0x20c4, objects: 0x2858,
  underground: 0x3c60, imageClips: 0x4644, mailbox: 0x4e80, poffins: 0x52e8, mixedRng: 0x5610, journal: 0x5720, trainerCase: 0x5b88, records: 0x61b0, seals: 0x6374, chatot: 0x64ec,
  frontier: 0x68e0, encounters: 0x7f24, globalTrade: 0x8080, tv: 0x8180, mysteryGift: 0xb4c0, palPark: 0xc7f0, words: 0xceb0,
} as const;

/**
 * What was not brought over. `place`: the player starts at the last Pokémon Center; `copy`: a copy in the file was
 * damaged, so this may not be the last save; the rest are things, with how many. `link` is always there: the text speed
 * (a setting of the device here) and what other players' games left.
 */
export type DroppedCode = 'place' | 'copy' | 'mixedCopies' | 'badEggs' | 'unknown' | 'metPlaces' | 'gts' | 'palPark' | 'wonderCards' | 'photos' | 'tv' | 'chatot' | 'hallRecords' | 'link';
export interface Dropped {
  code: DroppedCode;
  count: number;
}

export interface CartSummary {
  name: string;
  gender: 'male' | 'female';
  badges: number;
  playTime: GameState['playTime'];
  party: { species: Id; form: number; nickname: string | null; level: number; isEgg: boolean }[];
  boxed: number;
  zone: Id;
}

export interface CartImport {
  state: GameState;
  summary: CartSummary;
  dropped: Dropped[];
}

/** Zones a game cannot be taken up in: link rooms, the Battle Tower's inside, the Underground and unused headers. */
const UNSAFE = /:MAP_HEADER_(EVERYWHERE|NOTHING|UNDERGROUND|UNION_ROOM|RECORD_MIXING_ROOM|COMMUNICATION_CLUB_\w+|WIFI_PLAZA\w*|UNKNOWN_\d+|BATTLE_TOWER_(ELEVATOR|CORRIDOR|CORRIDOR_MULTI|BATTLE_ROOM|MULTI_BATTLE_ROOM)|DISTORTION_WORLD_\w+)$/;
const FACING: readonly Facing[] = ['up', 'down', 'left', 'right'];
const LOCALID_PLAYER = 0xff;
const MOVEMENT_TYPE_FOLLOW_PLAYER = 48;
const TILES_PER_CHUNK = 32;
/** The bag's pockets: where each starts and how many slots it has. */
const POCKETS: Record<string, [at: number, slots: number]> = { items: [0, 165], key_items: [660, 50], tmhms: [860, 100], mail: [1260, 12], medicine: [1308, 40], berries: [1468, 64], balls: [1724, 15], battle_items: [1784, 30] };
const REGISTERED_ITEM = 1904;
const VARS = 288;
const FIRST_VAR = 0x4000;
const FLAGS = 2912;
const NATIONAL_DEX = 493;
/** Game record ids the trainer card adds up (trainer_case.c). */
const RECORD = { localTrades: 19, unk20: 20, localWins: 21, localLosses: 22, wifiTrades: 24, unk25: 25, wifiWins: 26, wifiLosses: 27, unk32: 32, linkContests: 91 } as const;

const clamp = (n: number, max: number): number => Math.min(n, max);
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const bit = (word: number, i: number): boolean => ((word >>> i) & 1) === 1;
const statsOf = (v: Six): Stats => Object.fromEntries(STATS.map((s, i) => [s, v[i]!])) as Stats;
/** A DS timestamp (seconds since 2000, its clock ends with 2099) as a date; null for none. */
const dateOf = (seconds: number): string | null => (seconds < 0 || seconds >= 100 * 365.25 * 86400 ? null : new Date(Date.UTC(2000, 0, 1) + seconds * 1000).toISOString().slice(0, 10));

function statusOf(word: number): StatusCondition {
  if (word & 7) return 'sleep';
  if (word & 0x80) return 'toxic';
  if (word & 8) return 'poison';
  if (word & 0x10) return 'burn';
  if (word & 0x20) return 'freeze';
  return word & 0x40 ? 'paralysis' : 'none';
}

/** The languages the games were made in (decomp LANGUAGE_*; 6 was never used). */
const LANGUAGES = [1, 2, 3, 4, 5, 7, 8] as const;

/**
 * Reads a cartridge save into `base`, a new game's state on the same records (its seed and packs stay). Throws
 * `CartSaveError` for a file that cannot be brought over.
 */
export function importCartSave(file: Uint8Array, registries: Registries, base: GameState): CartImport {
  const ns = baseNs(registries);
  if (ns !== 'platinum') throw new CartSaveError('game', `the loaded game is ${ns}`);
  const save = openCartSave(file);
  return new CartReader(save.general, save.storage, save.hallOfFame, save.copy, registries, base).read();
}

class CartReader {
  private readonly counts = new Map<DroppedCode, number>();
  private readonly ns: string;
  private readonly record;
  private readonly dex;
  private readonly labelZones = new Map<number, Id>();

  constructor(
    private readonly g: Bytes,
    private readonly boxes: Bytes,
    private readonly fame: Bytes | null,
    private readonly copy: CartSave['copy'],
    private readonly reg: Registries,
    private readonly base: GameState,
  ) {
    this.ns = baseNs(reg);
    this.record = newGameRecord(reg);
    this.dex = dexOf(reg);
    // Places are named by map label: the outdoor map of a label stands for its houses.
    const zones = [...reg.zones.values()].filter((z) => z.mapPopup?.label && !UNSAFE.test(z.id)).sort((a, b) => (a.sourceIndex ?? 0) - (b.sourceIndex ?? 0));
    const inside = (z: Zone) => z.mapType === 'indoors' || z.mapType === 'other';
    for (const z of [...zones.filter((z) => !inside(z)), ...zones]) if (!this.labelZones.has(z.mapPopup!.label)) this.labelZones.set(z.mapPopup!.label, z.id);
  }

  read(): CartImport {
    const { g, base } = this;
    const player = g.at(PART.player, 0x2c);
    const language = player.u8(4 + 25);
    if (language !== (this.record.language ?? ENGLISH)) throw new CartSaveError('language', `language ${language}, the loaded game has ${this.record.language ?? ENGLISH}`);
    const state: GameState = { ...base };
    this.trainer(state, player);
    this.varsAndFlags(state);
    if (this.challengeRunning(state)) throw new CartSaveError('challenge', 'saved inside a Battle Frontier challenge');
    this.clock(state);
    this.pokemon(state);
    this.bag(state);
    this.pokedex(state);
    this.poketch(state);
    this.records(state);
    this.misc(state);
    this.cases(state);
    this.journal(state);
    this.encounters(state);
    this.underground(state);
    this.frontier(state);
    this.hallOfFame(state);
    this.field(state);
    this.leftovers();
    if (this.copy !== 'newest') this.drop(this.copy === 'mixed' ? 'mixedCopies' : 'copy');
    this.drop('link');
    const party = state.party.map(({ species, form, nickname, level, isEgg }) => ({ species, form, nickname, level, isEgg }));
    const boxed = state.boxes.reduce((n, b) => n + b.slots.filter((m) => m).length, 0);
    const start = this.flag(state, 'FLAG_COMMUNICATION_CLUB_ACCESSIBLE') ? state.specialLocation!.zone : state.player.zone;
    return {
      state,
      summary: { name: state.names.player, gender: state.gender, badges: state.badges.length, playTime: state.playTime, party, boxed, zone: start },
      dropped: [...this.counts].map(([code, count]) => ({ code, count })),
    };
  }

  // ---------------------------------------------------------------- look-ups

  private drop(code: DroppedCode, count = 1): void {
    if (count) this.counts.set(code, (this.counts.get(code) ?? 0) + count);
  }

  /** A record by the cartridge's number; one the records lack is counted as unknown. */
  private known<T extends Numbered>(found: T | undefined): Id | null {
    if (!found) this.drop('unknown');
    return found?.id ?? null;
  }

  private item = (n: number): Id | null => (n === 0 ? null : this.known(bySharedSource(this.reg.items, n)));
  private zoneOf = (n: number): Zone | undefined => bySource(this.reg.zones, n, this.ns);
  /** Header 0 stands for "nowhere yet". */
  private zoneId = (n: number): Id | null => (n === 0 ? null : (this.zoneOf(n)?.id ?? null));
  private speciesId = (n: number): Id | null => (n >= 1 && n <= NATIONAL_DEX ? (bySharedSource(this.reg.species, n)?.id ?? null) : null);

  private id(kind: 'flags' | 'vars', name: string): Id {
    const id = `${this.ns}:${name}` as Id;
    if (!this.reg[kind].has(id)) throw new Error(`cart save: the pack has no ${id}`);
    return id;
  }
  private flag = (state: GameState, name: string): boolean => state.flags[this.id('flags', name)] ?? false;
  private var = (state: GameState, name: string): number => state.vars[this.id('vars', name)] ?? 0;

  // ---------------------------------------------------------------- the trainer

  private trainer(state: GameState, p: Bytes): void {
    const options = p.u16(0);
    const info = p.at(4, 32);
    state.names = { player: readName(info, 0, 7), rival: readName(this.g, PART.misc + 1828, 7) };
    state.gender = info.u8(24) === 1 ? 'female' : 'male';
    state.trainerId = info.u32(16);
    state.money = clamp(info.u32(20), MONEY_MAX);
    state.badges = PLATINUM_BADGES.filter((_, i) => bit(info.u8(26), i));
    state.appearance = info.u8(27);
    state.coins = clamp(p.u16(36), COINS_MAX);
    state.playTime = { hours: clamp(p.u16(38), PLAY_HOURS_MAX), minutes: clamp(p.u8(40), 59), seconds: clamp(p.u8(41), 59) };
    state.options = { sound: (options >>> 4) & 1, battleStyle: (options >>> 6) & 1, battleScene: (options >>> 7) & 1, buttonMode: clamp((options >>> 8) & 3, 2), frame: clamp((options >>> 10) & 31, 19) };
  }

  /** The story: every flag and var by its number, those at 0 left out as in our own saves. */
  private varsAndFlags(state: GameState): void {
    const b = this.g.at(PART.varsFlags, 0x3ac);
    state.vars = {};
    state.flags = {};
    for (const i of range(VARS)) {
      const value = b.u16(i * 2);
      const id = value ? this.known(bySource(this.reg.vars, FIRST_VAR + i, this.ns)) : null;
      if (id) state.vars[id] = value;
    }
    for (const i of range(FLAGS)) {
      const id = bit(b.u8(VARS * 2 + (i >>> 3)), i & 7) ? this.known(bySource(this.reg.flags, i, this.ns)) : null;
      if (id) state.flags[id] = true;
    }
    state.hasPartner = this.flag(state, 'FLAG_HAS_PARTNER');
  }

  /** The lobby scripts keep a challenge under way in these (0: none). */
  private challengeRunning = (state: GameState): boolean => ['FACTORY', 'HALL', 'CASTLE', 'ARCADE', 'TOWER'].some((f) => this.var(state, `VAR_BATTLE_${f}_LOBBY_LOAD_ACTION`) !== 0);

  private clock(state: GameState): void {
    const t = this.g.at(PART.system + 16, 56);
    const date = isoDate(2000 + t.u32(4), t.u32(8), t.u32(12));
    const now = date ? { date, hour: clamp(t.u32(20), 23), minute: clamp(t.u32(24), 59), second: clamp(t.u32(28), 59) } : state.gameTime.now;
    const daily = this.g.at(PART.encounters, 8);
    state.gameTime = { now, penaltyMinutes: clamp(t.u32(52), 24 * 60), dailyRandom: this.g.u32(PART.mixedRng + 44 + 40), marshDaily: daily.u32(0), swarmDaily: daily.u32(4) };
    state.startDate = dateOf(t.s64(36));
  }

  // ---------------------------------------------------------------- Pokémon

  private pokemon(state: GameState): void {
    const party = this.g.at(PART.party, 0x590);
    state.party = [];
    for (const i of range(clamp(party.u32(4), 6))) {
      const at = 8 + i * PARTY_MON;
      const mon = this.mon(party, at);
      if (!mon) continue;
      const own = readPartyPart(party, at);
      if (own.level >= 1 && own.level <= 100) mon.level = own.level;
      mon.stats = statsOf(own.stats);
      mon.hp = clamp(own.hp, mon.stats.hp);
      mon.status = statusOf(own.status);
      const mail = this.mail(own.mail);
      if (mail && mail.item === mon.heldItem) mon.mail = mail;
      const seals = this.seals(own.capsule);
      if (own.capsuleId >= 1 && own.capsuleId <= SEALS.capsules && seals.length && !state.party.some((m) => m.capsule?.id === own.capsuleId)) mon.capsule = { id: own.capsuleId, seals };
      state.party.push(mon);
    }
    const b = this.boxes;
    const boxes = state.boxes.length;
    state.boxes = state.boxes.map((_, box): PcBox => ({
      name: readName(b, 73444 + box * 40, 8),
      wallpaper: clamp(b.u8(74164 + box), DEFAULT_WALLPAPERS + EXTRA_WALLPAPERS - 1),
      slots: range(30).map((slot) => this.mon(b, 4 + (box * 30 + slot) * BOX_MON)),
    }));
    state.currentBox = clamp(b.u32(0), boxes - 1);
    state.wallpapersUnlocked = b.u8(74182);

    const d = this.g.at(PART.daycare, 0x1e0);
    const mons = [0, 1].flatMap((i) => {
      const at = i * 236;
      const mon = this.mon(d, at);
      if (!mon) return [];
      const mail = this.mail(d.at(at + BOX_MON, 56));
      if (mail && mail.item === mon.heldItem) mon.mail = mail;
      return [{ mon, steps: d.u32(at + 232) }];
    });
    state.daycare = { mons: [mons[0] ?? null, mons[1] ?? null], offspring: d.u32(472), stepCounter: d.u8(476) };
    state.mailbox = range(MAIL.mailbox).flatMap((i) => this.mail(this.g.at(PART.mailbox + i * 56, 56)) ?? []);
  }

  private mon(b: Bytes, at: number): Pokemon | null {
    const raw = readBoxMon(b, at);
    if (raw === 'empty') return null;
    const species = raw === 'damaged' ? null : this.speciesId(raw.species);
    if (raw === 'damaged' || !species) {
      this.drop('badEggs');
      return null;
    }
    const data = this.dex.form(species, raw.form);
    const level = levelFromExp(this.dex.expTable(data.growthRate), raw.exp);
    const ivs = statsOf(raw.ivs);
    const evs = statsOf(raw.evs);
    const stats = calcStats(data.baseStats, level, ivs, evs, this.dex.nature(raw.pid));
    const moves = raw.moves.flatMap((m) => {
      const move = this.known(bySharedSource(this.reg.moves, m.move));
      return move ? [{ ...m, move }] : [];
    });
    const language = LANGUAGES.find((l) => l === raw.language);
    if (!language) this.drop('unknown');
    const [cool, beauty, cute, smart, tough, sheen] = raw.condition;
    return {
      species,
      form: raw.form,
      nickname: raw.nickname || null,
      isEgg: raw.isEgg,
      pid: raw.pid,
      otId: raw.otId,
      otName: raw.otName,
      otGender: raw.otFemale ? 'female' : 'male',
      ...(language ? { language } : {}),
      level,
      exp: raw.exp,
      ivs,
      evs,
      ability: raw.ability ? this.known(bySharedSource(this.reg.abilities, raw.ability)) : null,
      moves: moves.map((m) => m.move),
      pp: moves.map((m) => m.pp),
      ppUps: moves.map((m) => clamp(m.ppUps, 3)),
      heldItem: this.item(raw.item),
      stats,
      hp: stats.hp,
      status: 'none',
      friendship: raw.friendship,
      pokerus: raw.pokerus,
      ball: this.item(raw.ball) ?? pokeBallOf(this.reg),
      met: this.met(raw),
      markings: raw.markings & 63,
      ribbons: raw.ribbons,
      ...(raw.fateful ? { fatefulEncounter: true as const } : {}),
      condition: { cool, beauty, cute, smart, tough, sheen },
    };
  }

  /** An Egg not hatched yet has only its Egg place, which our `met` holds until it hatches. */
  private met(raw: RawMon): Pokemon['met'] {
    const at = (place: number): Id | null => {
      const zone = this.labelZones.get(place) ?? null;
      if (place && !zone) this.drop('metPlaces');
      return zone;
    };
    if (raw.isEgg) return { zone: at(raw.egg?.place ?? raw.met.place), level: 0, date: raw.egg?.date ?? raw.met.date };
    return { zone: at(raw.met.place), level: clamp(raw.met.level, 100), date: raw.met.date, ...(raw.egg ? { egg: { zone: at(raw.egg.place), date: raw.egg.date } } : {}) };
  }

  private mail(b: Bytes): Mail | null {
    const item = this.record.mail?.[b.u8(7)]?.item;
    if (!item) return null;
    const sentence = (i: number): Mail['sentences'][number] => {
      const at = 32 + i * 8;
      const bank = EASY_CHAT_SENTENCE_BANKS[b.u16(at)];
      const template = bank && this.reg.textBanks.get(`${this.ns}:${bank}` as Id)?.messages[b.u16(at + 2)];
      if (!template) return null;
      return { template, words: [b.u16(at + 4), b.u16(at + 6)].filter((w) => w !== WORD_NONE).map((w) => easyChatWordText(this.reg, w)) };
    };
    const forms = b.u16(30);
    return {
      item,
      writer: { name: readName(b, 8, 7), id: b.u32(0), gender: b.u8(4) === 1 ? 'female' : 'male' },
      icons: range(MAIL.icons).flatMap((i) => this.mailIcon(b.u16(24 + i * 2), (forms >>> (i * 5)) & 31)),
      sentences: [sentence(0), sentence(1), sentence(2)],
    };
  }

  /** A mail icon is a member of the icon archive: the species, then Eggs and other forms; Platinum's own forms are apart. */
  private mailIcon(value: number, platinumForm: number): Mail['icons'] {
    const n = (value & 0xfff) - 7;
    if (value === 0xffff || n < 1) return [];
    const of = (species: number, form: number, egg?: true): Mail['icons'] => {
      const id = this.speciesId(species);
      return id ? [{ species: id, form, ...(egg ? { egg } : {}) }] : [];
    };
    if (n <= NATIONAL_DEX) return of(n, platinumForm);
    if (n <= 495) return of(n === 495 ? 490 : 1, 0, true);
    const ranges: [first: number, last: number, species: number, form: number][] = [[496, 498, 386, 1], [499, 526, 201, 0], [527, 528, 412, 1], [529, 530, 413, 1], [531, 531, 422, 1], [532, 532, 423, 1], [533, 533, 487, 1], [534, 534, 492, 1], [535, 539, 479, 1]];
    const r = ranges.find(([first, last]) => n >= first && n <= last);
    return r ? of(r[2], n - r[0] + r[3]) : [];
  }

  private seals = (b: Bytes): BallSeal[] =>
    range(SEALS.perCapsule)
      .map((i) => ({ seal: b.u8(i * 3), x: b.u8(i * 3 + 1), y: b.u8(i * 3 + 2) }))
      .filter((s) => s.seal >= 1 && s.seal <= SEALS.count);

  // ---------------------------------------------------------------- things

  private bag(state: GameState): void {
    const b = this.g.at(PART.bag, 0x774);
    state.bag = Object.fromEntries(
      this.record.pockets.map(({ name, max }) => {
        const [at, slots] = POCKETS[name] ?? [0, 0];
        const list = range(slots).flatMap((i): BagSlot[] => {
          const [n, count] = [b.u16(at + i * 4), b.u16(at + i * 4 + 2)];
          const item = n && count ? this.item(n) : null;
          return item ? [{ item, count: clamp(count, max) }] : [];
        });
        return [name, list];
      }),
    );
    state.registeredItem = this.item(b.u32(REGISTERED_ITEM));
  }

  private cases(state: GameState): void {
    const poffins = this.g.at(PART.poffins, 0x320);
    state.poffins = range(100).flatMap((i) => {
      const v = (k: number) => poffins.u8(i * 8 + k);
      return v(0) < 29 ? [{ type: v(0), flavors: [v(1), v(2), v(3), v(4), v(5)] as [number, number, number, number, number], smoothness: v(6) }] : [];
    });
    const seals = this.g.at(PART.seals, 0x170);
    state.sealCase = { counts: range(SEALS.count).map((i) => clamp(seals.u8(288 + i), SEALS.max)), capsules: range(SEALS.capsules).map((i) => this.seals(seals.at(i * 24, 24))) };
    const fashion = this.g.at(PART.imageClips + 2036, 64);
    const accessories = range(ACCESSORIES.count).map((i) => {
      const { nonUnique, maxNonUnique } = ACCESSORIES;
      if (i < nonUnique) return clamp((fashion.u32((i >> 3) * 4) >>> ((i & 7) * 4)) & 15, maxNonUnique);
      const n = i - nonUnique;
      return bit(fashion.u32(32 + (n >> 5) * 4), n & 31) ? 1 : 0;
    });
    // Each backdrop has its place in the order received; BACKDROP_COUNT means not held.
    const backdrops = range(ACCESSORIES.backdrops).map((id) => ({ id, place: fashion.u8(40 + id) })).filter((x) => x.place < ACCESSORIES.backdrops);
    state.fashionCase = { accessories, backdrops: backdrops.sort((a, b) => a.place - b.place).map((x) => x.id) };
    state.unlockedToughWords = this.g.u32(PART.words + 4);
  }

  private misc(state: GameState): void {
    const b = this.g.at(PART.misc, 0x78c);
    const berries = this.record.berries;
    if (berries) {
      state.berryPatches = state.berryPatches.map((_, i) => {
        const p = b.at(i * 14, 14);
        const stage = BERRY_STAGES[p.u8(1)] ?? 'none';
        const berry = stage === 'none' ? null : (berries.berries[p.u8(0) - 1]?.item ?? null);
        return {
          berry,
          stage: berry ? stage : 'none',
          stageMinutes: p.u16(2),
          moistureMinutes: clamp(p.u16(4), 59),
          replants: clamp(p.u8(6), 15),
          yield: p.u16(8),
          moisture: clamp(p.u8(10), 100),
          yieldRating: clamp(p.u8(11), 5),
          mulch: berries.mulches[p.u8(12) - 1] ?? null,
          growing: p.u8(13) !== 0,
        };
      });
    }
    const tablet = readName(b, 1844, 10);
    if (tablet) state.tabletName = tablet;
    const signature = this.g.slice(PART.trainerCase + 32, 1536);
    state.signature = signature.some((v) => v) ? [...signature].map((v) => v.toString(16).padStart(2, '0')).join('') : null;
    if (this.g.u8(PART.system + 72)) state.mysteryGift = { unlocked: true, received: [], cards: range(WONDER_CARD_SLOTS).map(() => null), deliveries: range(DELIVERY_SLOTS).map(() => null) };
  }

  private poketch(state: GameState): void {
    const b = this.g.at(PART.poketch, 0x118);
    const flags = b.u8(0);
    const app = (i: number): Id | null => (POKETCH_APPS[i] ? poketchAppId(this.ns, POKETCH_APPS[i]) : null);
    const apps = range(32).flatMap((i) => (b.u8(3 + i) ? (app(i) ?? []) : []));
    const current = app(b.u8(2));
    const alarm = b.u16(40);
    const month = b.u8(168);
    state.poketch = {
      enabled: bit(flags, 0),
      apps,
      current: current && apps.includes(current) ? current : (apps[0] ?? null),
      color: (flags >>> 3) & 7,
      steps: clamp(b.u32(36), POKETCH_PEDOMETER_MAX),
      alarm: { on: bit(alarm, 0), hour: clamp((alarm >>> 1) & 31, 23), minute: clamp((alarm >>> 6) & 63, 59) },
      calendar: month >= 1 && month <= 12 ? { month, marks: b.u32(164) & 0x7fffffff } : state.poketch.calendar,
      markers: range(6).map((i) => ({ x: b.u8(169 + i * 2), y: b.u8(170 + i * 2) })),
      dotArt: bit(flags, 2) ? [...b.slice(42, 120)].map((v) => v.toString(16).padStart(2, '0')).join('') : null,
      history: range(POKETCH_HISTORY_MAX).flatMap((i) => {
        const species = this.speciesId(b.u16(184 + i * 8));
        return species ? [{ species, form: b.u32(188 + i * 8) & 63 }] : [];
      }),
    };
  }

  // ---------------------------------------------------------------- records

  private pokedex(state: GameState): void {
    const b = this.g.at(PART.pokedex, 0x324);
    const has = (at: number, n: number) => bit(b.u8(at + ((n - 1) >>> 3)), (n - 1) & 7);
    const [CAUGHT, SEEN, GENDER, GENDER_2] = [4, 68, 132, 196];
    const pokedex: GameState['pokedex'] = { obtained: b.u8(794) !== 0, national: b.u8(795) !== 0, seen: [], caught: [], forms: {} };
    if (b.u8(792)) pokedex.formDetection = true;
    for (let n = 1; n <= NATIONAL_DEX; n++) {
      const id = has(SEEN, n) ? this.speciesId(n) : null;
      if (!id) continue;
      pokedex.seen.push(id);
      if (has(CAUGHT, n)) pokedex.caught.push(id);
      const ratio = this.dex.species(id).genderRatio;
      const genderAt = (at: number): Gender => (ratio === 255 ? 'none' : has(at, n) ? 'female' : 'male');
      const [first, second] = [genderAt(GENDER), genderAt(GENDER_2)];
      const looks: SeenForm[] = this.seenForms(b, n).map((form, i) => ({ form, gender: i ? second : first }));
      if (first !== second && looks.length === 1) looks.push({ form: looks[0]!.form, gender: second });
      if (looks.length) pokedex.forms[id] = looks;
    }
    state.pokedex = pokedex;
  }

  /** The forms of a species seen, the first first: packed slots, a full one (all ones) ends the list. */
  private seenForms(b: Bytes, species: number): number[] {
    const until = (slots: number[], end: number) => slots.slice(0, slots.includes(end) ? slots.indexOf(end) : slots.length);
    const two = (at: number) => [...new Set([b.u8(at) & 1, (b.u8(at) >>> 1) & 1])];
    const three = (at: number) => until(range(3).map((i) => (b.u8(at) >>> (i * 2)) & 3), 3);
    switch (species) {
      case 201: return until(range(28).map((i) => b.u8(268 + i)), 0xff).filter((form) => form < 28);
      case 386: return until([b.u8(67) & 15, b.u8(67) >>> 4, b.u8(131) & 15, b.u8(131) >>> 4], 15);
      case 412: return three(266);
      case 413: return three(267);
      case 422: return two(264);
      case 423: return two(265);
      case 479: return until(range(6).map((i) => (b.u32(796) >>> (i * 3)) & 7), 7);
      case 487: return two(801);
      case 492: return two(800);
      default: return [0];
    }
  }

  private records(state: GameState): void {
    const raw = this.g.at(PART.records, 0x1bc);
    // Every record but the first (the steps) is encrypted, from a sum and a number kept at the end.
    const open = this.g.slice(PART.records, 0x1bc).slice();
    open.set(crypt(raw.slice(4, 436), (raw.u16(440) + raw.u16(442) * 0x10000) >>> 0), 4);
    const b = new DataView(open.buffer);
    const value = (id: number) => (id < GAME_RECORDS.u32 ? clamp(b.getUint32(id * 4, true), GAME_RECORDS.u32High) : b.getUint16(GAME_RECORDS.u32 * 4 + (id - GAME_RECORDS.u32) * 2, true));
    const sum = (...ids: number[]) => clamp(ids.reduce((n, id) => n + value(id), 0), 0xffffffff);
    const time = this.g.at(PART.system + 16, 56);
    state.records = {
      score: clamp(value(GAME_RECORDS.trainerScore), TRAINER_SCORE_MAX),
      hallOfFame: this.flag(state, 'FLAG_GAME_COMPLETED') ? dateOf(time.s64(44)) : null,
      timesLinked: sum(RECORD.linkContests, RECORD.localTrades, RECORD.wifiTrades, RECORD.unk20, RECORD.unk25, RECORD.unk32),
      linkBattleWins: sum(RECORD.localWins, RECORD.wifiWins),
      linkBattleLosses: sum(RECORD.localLosses, RECORD.wifiLosses),
      linkTrades: sum(RECORD.localTrades, RECORD.wifiTrades),
      counts: Object.fromEntries(range(GAME_RECORDS.count).filter((id) => id !== GAME_RECORDS.trainerScore && value(id)).map((id) => [String(id), value(id)])),
    };
  }

  private hallOfFame(state: GameState): void {
    state.hallOfFame = { total: 0, entries: [] };
    const b = this.fame;
    if (!b) return;
    const total = clamp(b.u32(10924), HALL_OF_FAME_TOTAL_MAX);
    const held = clamp(total, HALL_OF_FAME_ENTRIES);
    const next = b.u32(10920);
    const entries = range(held).flatMap((i) => {
      const e = b.at(((next - held + i + HALL_OF_FAME_ENTRIES) % HALL_OF_FAME_ENTRIES) * 364, 364);
      const party = range(6).flatMap((k) => {
        const m = e.at(k * 60, 60);
        const species = this.speciesId(m.u16(0));
        if (!species) return [];
        const shown = readName(m, 12, 10);
        const moves = range(4).flatMap((j) => (m.u16(50 + j * 2) ? (this.known(bySharedSource(this.reg.moves, m.u16(50 + j * 2))) ?? []) : []));
        return [{ species, form: m.u8(3), level: clamp(m.u8(2), 100), pid: m.u32(4), otId: m.u32(8), nickname: shown && shown.toUpperCase() !== this.reg.species.get(species)!.name.toUpperCase() ? shown : null, otName: readName(m, 34, 7), moves }];
      });
      // The year is the DS clock's, from 2000.
      const date = isoDate(2000 + e.u16(360), e.u8(362), e.u8(363));
      return party.length && date ? [{ date, party }] : [];
    });
    state.hallOfFame = { total, entries };
  }

  private journal(state: GameState): void {
    state.journal = [];
    for (const i of range(JOURNAL_PAGES)) {
      const e = this.g.at(PART.journal + i * 112, 112);
      const title = e.u32(0);
      const zone = this.zoneOf(title >>> 19)?.id;
      const date = { year: clamp(title & 127, 99), month: (title >>> 7) & 15, weekday: clamp((title >>> 11) & 7, 6), day: (title >>> 14) & 31 };
      if (date.month < 1 || date.month > 12 || !date.day || !zone) continue;
      const events = range(JOURNAL_LOCATION_EVENTS)
        .map((k) => e.u32(4 + k * 4))
        .map((v) => ({ type: v & 63, value: v >>> 16, trainer: (v >>> 6) & 0x3ff }))
        .filter((v) => v.type >= 1 && v.type <= 40);
      const [result, bits, species] = [e.u8(20), e.u8(21), this.speciesId(e.u16(22))];
      const trainer = e.u16(24) & 1 ? bySource(this.reg.trainers, e.u16(24) >>> 1, this.ns)?.id : undefined;
      const trainerZone = this.zoneOf(e.u16(26))?.id;
      state.journal.push({
        date,
        zone,
        events,
        mon: species && (result === 1 || result === 2) ? { result: result === 1 ? 'caught' : 'defeated', variant: clamp(bits & 3, 2), timeOfDay: (bits >>> 2) & 15, gender: clamp(bits >>> 6, 2), species } : null,
        trainer: trainer && trainerZone ? { trainer, zone: trainerZone } : null,
      });
    }
  }

  // ---------------------------------------------------------------- systems

  private encounters(state: GameState): void {
    const b = this.g.at(PART.encounters, 0x154);
    const slot = (at: number) => (b.u16(at) < 16 ? b.u16(at) : null);
    state.encounters = {
      honeyTrees: range(HONEY_TREES).map((i) => {
        const at = 20 + i * 8;
        return { minutes: clamp(b.u32(at), HONEY_SLATHER_MINUTES), slot: clamp(b.u8(at + 4), 5), table: clamp(b.u8(at + 5), 2), group: clamp(b.u8(at + 6), 3), shakes: clamp(b.u8(at + 7), 3) };
      }),
      lastHoneyTree: clamp(b.u8(16), HONEY_TREES),
      radarCharge: clamp(b.u8(336), RADAR_BATTERY_STEPS),
      radarRecords: range(RADAR_RECORDS).map((i) => ({ species: this.speciesId(b.u16(188 + i * 4)), count: clamp(b.u16(190 + i * 4), RADAR_CHAIN_MAX) })),
      swarms: b.u8(334) !== 0,
      trophyGarden: [slot(12), slot(14)],
    };
    state.repel = b.u8(335);
    state.roamers = {
      slots: range(ROAMING_SLOTS).map((i) => {
        const r = b.at(208 + i * 20, 20);
        const species = r.u8(18) ? this.speciesId(r.u16(12)) : null;
        return species ? { species, level: clamp(Math.max(r.u8(16), 1), 100), pid: r.u32(8), ivs: statsOf(range(6).map((k) => (r.u32(4) >>> (k * 5)) & 31) as Six), hp: r.u16(14), status: statusOf(r.u8(17)) } : null;
      }),
      routes: range(ROAMING_SLOTS).map((i) => clamp(b.u8(328 + i), 28)),
      current: this.zoneId(b.u32(200)),
      previous: this.zoneId(b.u32(204)),
    };
  }

  private underground(state: GameState): void {
    const b = this.g.at(PART.underground, 0x9b4);
    const L = UNDERGROUND_LIMITS;
    const list = (at: number, slots: number, min: number, max: number) => [...b.slice(at, slots)].filter((v) => v >= min && v <= max);
    // A tile is three bytes: x's low byte, the high nibbles (z's the upper), z's low byte (decomp CondensedCoordsIndex).
    const tile = (at: number, i: number) => {
      const high = b.u8(at + i * 3 + 1);
      return { x: clamp(b.u8(at + i * 3) + (high & 15) * 256, L.max.x), z: clamp(b.u8(at + i * 3 + 2) + (high >> 4) * 256, L.max.z) };
    };
    const record = (i: number) => clamp(b.u32(80 + i * 4) & 0xfffff, 999999);
    const goodsPc = list(2064, L.goodsPc, 1, 138);
    const shown = new Set<number>();
    const base: SecretBase | null = b.u8(145)
      ? {
          entrance: { x: clamp(b.u16(140), L.max.x), z: clamp(b.u16(142), L.max.z), dir: FACING[b.u8(144)] ?? 'up' },
          goods: range(L.placedGoods).map((i) => {
            const [x, z, good, slot] = [b.u8(i * 3), b.u8(i * 3 + 1), b.u8(i * 3 + 2), b.u8(2464 + i) - 1];
            if (good < 1 || good > 138 || slot < 0 || slot >= goodsPc.length || shown.has(slot) || x > 31 || z > 31) return null;
            shown.add(slot);
            return { good, x, z, slot };
          }),
          boulders: range(L.boulders).map((i) => ({ x: b.u8(45 + i * 2), z: b.u8(46 + i * 2) })).map((t) => ((t.x || t.z) && t.x < 32 && t.z < 32 ? t : null)),
        }
      : null;
    state.underground = {
      seed: b.u32(148),
      respawn: (b.u8(2480) & 15) !== 0,
      mined: b.u8(2480) >>> 4 !== 0,
      spheres: range(L.spheres).map((i) => ({ type: b.u8(2384 + i), size: clamp(Math.max(b.u8(2424 + i), 1), L.sphereSize) })).filter((s) => s.type >= 1 && s.type <= 5),
      treasures: list(2344, L.treasures, 11, 59),
      traps: list(2264, L.traps, 1, 33),
      goods: list(2304, L.goods, 1, 138),
      goodsPc,
      buried: range(L.buried).map((i) => ({ ...tile(1672, i), type: b.u8(1372 + i), size: clamp(Math.max(b.u8(1572 + i), 1), L.sphereSize), growth: clamp(b.u8(1472 + i), L.sphereSize) })).filter((s) => s.type >= 1 && s.type <= 5),
      spots: range(255).map((i) => tile(527, i)).filter((t) => t.x || t.z).slice(0, L.spots),
      spawnedTraps: range(L.spawnedTraps).map((i) => (b.u8(271 + i) >= 1 && b.u8(271 + i) <= 33 ? { trap: b.u8(271 + i), ...tile(335, i) } : null)),
      plates: b.u32(2060) & 0xffff,
      records: { spheresDug: record(4), fossilsDug: record(5), otherDug: record(6), trapsTriggered: record(8), baseMoves: record(13) },
      steps: clamp(b.u8(2479), 99),
      vendorTalks: [],
      placedTraps: range(L.placedTraps).map((i) => ({ trap: b.u8(1292 + i), ...tile(1308, i) })).filter((t) => t.trap >= 1 && t.trap <= 31),
      base,
    };
  }

  /** The records, points and streaks. A challenge under way was refused before this. */
  private frontier(state: GameState): void {
    const b = this.g.at(PART.frontier, 0x1628);
    const stat = (i: number) => clamp(b.u16(i * 2), 9999);
    const tower = 2388;
    const flags = (at: number, n: number) => range(n).map((i) => bit(b.u8(at), i));
    const f: FrontierState = {
      ...newFrontierState(),
      bp: clamp(b.u16(tower), 9999),
      towerRng: b.u32(tower + 4),
      towerFlags: b.u16(tower + 8),
      towerRooms: range(6).map((i) => b.u16(tower + 10 + i * 2)),
      towerStreaks: range(5).map((i) => ({ record: stat(i * 2), latest: stat(i * 2 + 1) })),
      factory: {
        ...newFactoryState(),
        active: flags(5656, 8),
        // Our order is level 50's types, then open level's; the wireless type (3) keeps no stats.
        streaks: range(8).map((i) => {
          const at = 10 + (i % 4) * 8 + (i >> 2) * 4;
          return i % 4 === 3 ? { record: 0, latest: 0, recordTrades: 0, latestTrades: 0 } : { record: stat(at), latest: stat(at + 1), recordTrades: stat(at + 2), latestTrades: stat(at + 3) };
        }),
      },
      hall: {
        ...newHallState(),
        active: flags(5660, 4),
        streaks: range(3).map((t) => ({ current: stat(34 + t * 12), latest: stat(35 + t * 12), species: this.speciesId(b.u16((36 + t * 12) * 2)) })),
        ranks: range(3).map((t) => range(18).map((type) => clamp((b.u16((37 + t * 12 + (type >> 1)) * 2) >>> ((type & 1) * 4)) & 15, 10))),
      },
      castle: {
        ...newCastleState(),
        active: flags(5664, 4),
        heardIntro: b.u8(5665) !== 0,
        streaks: range(3).map((t) => ({ record: stat(70 + t * 8), latest: stat(71 + t * 8), cp: stat(72 + t * 8), spentCp: stat(73 + t * 8), recordCp: stat(74 + t * 8) })),
        ranks: range(3).map((t) => range(3).map((k) => clamp(Math.max(stat(75 + t * 8 + k), 1), 3))),
      },
      arcade: { ...newArcadeState(), active: flags(5668, 4), streaks: range(3).map((t) => ({ record: stat(94 + t * 2), latest: stat(95 + t * 2) })) },
    };
    state.frontier = f;
    if (f.hall!.streaks.some((s) => s.current || s.latest)) this.drop('hallRecords');
  }

  // ---------------------------------------------------------------- the field

  private location(b: Bytes, at: number): NonNullable<GameState['specialLocation']> | null {
    const zone = this.zoneId(b.u32(at));
    return zone ? { zone, warp: Math.max(b.s32(at + 4), -1), x: b.s32(at + 8), z: b.s32(at + 12), facing: FACING[b.u32(at + 16)] ?? 'down' } : null;
  }

  private field(state: GameState): void {
    const f = this.g.at(PART.field, 0xa0);
    const at = this.location(f, 0);
    state.previousZone = this.zoneId(f.u32(40));
    state.specialLocation = this.location(f, 60);
    const exit = this.location(f, 80);
    if (exit) state.escapeLocation = { zone: exit.zone, x: exit.x, z: exit.z, facing: exit.facing };
    const spawn = f.u16(104);
    const blackOut = [...this.reg.zones.values()].find((z) => z.blackOut?.spawn === spawn);
    if (blackOut) state.blackOut = blackOut.id;
    state.cyclingGear = f.u16(140) ? 1 : 0;
    state.runningShoes = f.u16(142) !== 0;
    state.playerState = (['walk', 'cycle', 'surf'] as const)[f.u32(144)] ?? 'walk';
    if (f.u16(150) || f.u16(152)) state.safari = { balls: f.u16(152), steps: f.u16(150), caught: this.g.u8(PART.tv + 2951) };

    // A save after the Hall of Fame, or in the Communication Club, goes on at the special location (`continueAtStart`).
    if (this.flag(state, 'FLAG_COMMUNICATION_CLUB_ACCESSIBLE')) {
      const to = state.specialLocation;
      // Out of the Union Room: from behind its counter to the front (FieldTask_LoadSavedGameMap).
      if (to && /_POKECENTER_2F$/.test(to.zone) && to.x === 7 && to.z === 6) state.specialLocation = Object.assign(to, { x: 8, z: 2, facing: 'down' });
      if (to) state.player = { zone: to.zone, x: to.x, z: to.z, y: 0, facing: to.facing };
      if (to?.warp === -1 && this.standable(to)) return;
      return this.toPokemonCenter(state, spawn);
    }
    const features = at && this.standable(at) ? this.features() : 'unsafe';
    if (!at || features === 'unsafe') return this.toPokemonCenter(state, spawn);
    const objects = this.objects();
    state.player = { zone: at.zone, x: at.x, z: at.z, y: objects.playerY, facing: at.facing };
    state.objects = objects.list;
    state.follower = objects.follower;
    state.weather = bySource(this.reg.weathers, f.u16(102), this.ns)?.id ?? this.reg.zones.get(at.zone)!.weather;
    state.mapFeatures = features.map;
    state.platformLift = features.lift;
  }

  private standable(at: { zone: Id; x: number; z: number }): boolean {
    if (UNSAFE.test(at.zone)) return false;
    const m = this.reg.matrices.get(this.reg.zones.get(at.zone)!.matrix)!;
    const [cx, cz] = [Math.floor(at.x / TILES_PER_CHUNK), Math.floor(at.z / TILES_PER_CHUNK)];
    return cx >= 0 && cz >= 0 && cx < m.width && cz < m.height && m.chunks[cz * m.width + cx] !== null;
  }

  /** Has the load start outside the last Pokémon Center, the way the game itself moves a player it cannot leave in place. */
  private toPokemonCenter(state: GameState, spawn: number): void {
    const fly = this.record.flyDestinations;
    const to = fly?.[spawn - 1] ?? fly?.[0];
    if (!to) throw new Error('cart save: the pack has no fly destinations');
    state.flags[this.id('flags', 'FLAG_COMMUNICATION_CLUB_ACCESSIBLE')] = true;
    state.specialLocation = { zone: to.zone, warp: -1, x: to.x, z: to.z, facing: 'down' };
    state.player = { zone: to.zone, x: to.x, z: to.z, y: 0, facing: 'down' };
    state.weather = this.reg.zones.get(to.zone)!.weather;
    state.playerState = 'walk';
    state.objects = [];
    state.follower = null;
    state.mapFeatures = null;
    this.drop('place');
  }

  /**
   * The people and things of the map as they stood. What our maps do not list is left out: the game makes only unseen
   * camera targets beside its maps' objects (the Distortion World's own aside, where nobody goes on).
   */
  private objects(): { list: ObjectState[]; follower: GameState['follower']; playerY: number } {
    const list: ObjectState[] = [];
    let follower: GameState['follower'] = null;
    let playerY = 0;
    const used = new Set<string>();
    for (const i of range(64)) {
      const o = this.g.at(PART.objects + i * 80, 80);
      if (!bit(o.u32(0), 0)) continue;
      const y = o.s32(44) / 4096;
      const localId = o.u8(8);
      if (localId === LOCALID_PLAYER) {
        playerY = y;
        continue;
      }
      const home = this.zoneOf(o.u16(16));
      if (!home) continue;
      const clone = o.u16(24) === 0xffff ? this.zoneOf(o.u16(22))?.id : undefined;
      const events = home.events.objects;
      const listed = (match: (e: (typeof events)[number]) => boolean) => events.findIndex((e, k) => e.localId === localId && match(e) && !used.has(`${home.id}#${k}`));
      let event = listed((e) => e.cloneOf === clone);
      // A border's stand-in (`cloneLocalId`, Route 204) is a clone in our maps only: the cartridge has it as the map's own.
      if (event < 0 && !clone) event = listed((e) => e.cloneLocalId !== undefined);
      if (event < 0) continue;
      const cloneOf = events[event]!.cloneOf;
      used.add(`${home.id}#${event}`);
      const object: ObjectState = {
        zone: home.id,
        localId,
        x: o.s16(38),
        z: o.s16(42),
        y,
        facing: FACING[o.u8(13)] ?? 'down',
        movementType: o.u8(9),
        wander: { originX: o.s16(32), originZ: o.s16(36), rng: { seed: (this.base.seed ^ Math.imul(o.u16(16) * 256 + localId, 0x9e3779b1)) >>> 0 } },
        ...(cloneOf ? { cloneOf } : {}),
      };
      list.push(object);
      const sprite = bySource(this.reg.sprites, o.u16(18), this.ns)?.id;
      if (object.movementType === MOVEMENT_TYPE_FOLLOW_PLAYER && sprite) follower = { ...object, sprite, ...(events[event]!.label ? { label: events[event]!.label } : {}) };
    }
    return { list, follower, playerY };
  }

  /** The map's puzzle (decomp PersistedMapFeatures). Two cannot be taken up inside: Veilstone Gym's and the Distortion World's. */
  private features(): { map: MapFeatures | null; lift: GameState['platformLift'] } | 'unsafe' {
    const kind = this.g.u32(PART.misc + 1792);
    const b = this.g.at(PART.misc + 1796, 32);
    const map = (m: MapFeatures) => ({ map: m, lift: null });
    switch (kind) {
      case 1: return map({ kind: 'pastoria-gym', pressedButton: clamp(b.u8(0), 2) });
      case 2: return map({ kind: 'hearthome-gym', initialized: b.u16(0) !== 0, correctDoor: clamp(b.u16(2), 8), clueX: b.u16(4), clueZ: b.u16(6) });
      case 3: return map({ kind: 'canalave-gym', platformStates: b.u32(0) & 0xffffff });
      case 5: return map({ kind: 'sunyshore-gym', rotationState: clamp(b.u32(0), 3), roomID: clamp(b.u32(4), 2) });
      case 6: return map({ kind: 'great-marsh', tram: clamp(b.u16(0), 2) });
      case 7: return { map: null, lift: { lift: clamp(b.u16(2), 9), floor: b.u16(0) ? 'top' : 'bottom', notUsedWhenEntered: b.u32(4) !== 0 } };
      case 8: return map({ kind: 'eterna-gym', clock: clamp(b.u32(0), 4) });
      case 10: return map({ kind: 'villa' });
      case 4:
      case 9: return 'unsafe';
      default: return { map: null, lift: null };
    }
  }

  // ---------------------------------------------------------------- what stays behind

  private leftovers(): void {
    const { g } = this;
    if (g.u16(PART.globalTrade + 236)) this.drop('gts');
    this.drop('palPark', range(6).filter((i) => typeof readBoxMon(g, PART.palPark + i * PARTY_MON) === 'object').length);
    this.drop('wonderCards', range(3).filter((i) => g.slice(PART.mysteryGift + 2336 + i * 856, 856).some((v) => v)).length);
    this.drop('photos', range(11).filter((i) => g.u32(PART.imageClips + i * 116) === 0x2345).length + range(5).filter((i) => g.u32(PART.imageClips + 1276 + i * 152) === 0x2345).length);
    if (g.u32(PART.chatot)) this.drop('chatot');
    if ([12, 204, 396].some((at) => range(4).some((i) => g.u8(PART.tv + at + i * 48)))) this.drop('tv');
  }
}
