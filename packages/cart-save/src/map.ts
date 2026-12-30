/**
 * A cartridge save as a game state (docs/research/cartridge-save.md has the table): every value the state has a place for,
 * looked up by the game's own numbers in the loaded records. What has no place, or names something the records lack, goes
 * on the `dropped` list for the player to read; nothing is made up in its place.
 */
import {
  ACCESSORIES, baseNs, COINS_MAX, DEFAULT_WALLPAPERS, dexOf, EXTRA_WALLPAPERS, EASY_CHAT_SENTENCE_BANKS, GAME_RECORDS, HALL_OF_FAME_ENTRIES, HALL_OF_FAME_TOTAL_MAX, JOURNAL_LOCATION_EVENTS, JOURNAL_PAGES, MAIL, MONEY_MAX, newGameRecord,
  PLATINUM_BADGES, PLAY_HOURS_MAX, MAP_HISTORY_LENGTH, POFFIN_TYPES, POKETCH_APPS, POKETCH_HISTORY_MAX, POKETCH_PEDOMETER_MAX, poketchAppId, pokeBallOf, ROAMING_SLOTS, SEALS, TABLET_NAME_LENGTH, TRAINER_SCORE_MAX, BERRY_STAGES, WONDER_CARD_SLOTS, DELIVERY_SLOTS,
  type FrontierState, type GameState, type MapFeatures, type ObjectState, type PcBox, type Registries, type SeenForm, type Zone,
} from '@opensinnoh/contracts';
import {
  bySharedSource, bySource, calcStats, HONEY_SLATHER_MINUTES, HONEY_TREES, KOREAN, levelFromExp, POISON_STEPS, RADAR_BATTERY_STEPS, RADAR_CHAIN_MAX, RADAR_RECORDS, STATS, UNDERGROUND_LIMITS,
  type BagSlot, type BallSeal, type Gender, type Id, type Mail, type Numbered, type Pokemon, type SecretBase, type Stats, type StatusCondition,
} from '@opensinnoh/core';
import { BADGE_POLISH, easyChatWordText, newArcadeState, newCastleState, newFactoryState, newFrontierState, newHallState, WORD_NONE } from '@opensinnoh/services';
import { CartWriter } from './export.ts';
import { BATTLE_HALL, CartSaveError, openCartSave, Writer, type Bytes, type CartSave } from './file.ts';
import {
  bit, BERRY_PATCH, BOXES, clamp, CLIP, CLIPS, DAYCARE, DIG_RECORDS, EGG_GIVERS, EGG_ICON, ENCOUNTERS, EXTRA_KEYS, FACING, FAME, FAME_MON, FEATURES, FIELD, FIRST_VAR, FLAGS, FLAGS_AT, FLUTES, FORM_ICONS, FRONTIER, HISTORY, ICON_BASE, JOURNAL, labelZones, LANGUAGES, LOCATION,
  MAIL_AT, MANAPHY_EGG_ICON, MISC, MIXED_RNG, NAME_LENGTH, NATIONAL_DEX, NICKNAME_LENGTH, NO_ICON, OBJECTS, PART, PARTY, PLACE, PLAYER, POCKETS, POFFIN, POKEDEX, POKETCH, range, RECORD, RECORDS, REGISTERED_ITEM, ROAMER, SAFARI_CAUGHT, SEAL_CASE,
  SEEN_FORMS, standable, SYSTEM, TRAINER_CASE, UNDERGROUND, VARS, WORDS,
} from './layout.ts';
import { crypt, isoDate, openMon, PARTY_MON, BOX_MON, readBoxMon, readPartyPart, type RawMon, type Six } from './mon.ts';
import { MAIL_REST, MON_REST, GENERAL_REST, restOf } from './rest.ts';
import { readName } from './text.ts';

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

const LOCALID_PLAYER = 0xff;
const MOVEMENT_TYPE_FOLLOW_PLAYER = 48;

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

/**
 * Reads a cartridge save into `base`, a new game's state on the same records (its seed and packs stay). Throws
 * `CartSaveError` for a file that cannot be brought over.
 */
export function importCartSave(file: Uint8Array, registries: Registries, base: GameState): CartImport {
  const ns = baseNs(registries);
  if (ns !== 'platinum') throw new CartSaveError('game', `the loaded game is ${ns}`);
  const save = openCartSave(file);
  if (save.korean && newGameRecord(registries).language !== KOREAN) throw new CartSaveError('language', 'a Korean save');
  const reader = new CartReader(save, registries, base);
  const read = reader.read();
  reader.keepRest(read.state);
  return read;
}

class CartReader {
  private readonly counts = new Map<DroppedCode, number>();
  private readonly ns: string;
  private readonly record;
  private readonly dex;
  private readonly labelZones: Map<number, Id>;
  private readonly g: Bytes;
  /** Every Pokémon and Mail read, with its bytes. */
  private readonly mons: { mon: Pokemon; bytes: Bytes }[] = [];
  private readonly mails: { mail: Mail; bytes: Bytes }[] = [];

  constructor(
    private readonly save: CartSave,
    private readonly reg: Registries,
    private readonly base: GameState,
  ) {
    this.g = save.general;
    this.ns = baseNs(reg);
    this.record = newGameRecord(reg);
    this.dex = dexOf(reg);
    this.labelZones = labelZones(reg);
  }

  read(): CartImport {
    const { g, base } = this;
    const player = g.at(PART.player, PLAYER.size);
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
    if (this.save.copy !== 'newest') this.drop(this.save.copy === 'mixed' ? 'mixedCopies' : 'copy');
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

  /** What the file says beside what we read (`rest.ts`), kept for an export: found by writing what was read. */
  keepRest(state: GameState): void {
    const writer = new CartWriter(state, this.reg);
    const keep = (of: { cartridge?: number[] }, rest: number[]) => {
      if (rest.length) of.cartridge = rest;
    };
    for (const { mail, bytes } of this.mails) {
      const ours = new Writer(new Uint8Array(MAIL_AT.size));
      writer.mail(ours, 0, mail);
      keep(mail, restOf(ours, bytes, MAIL_REST));
    }
    for (const { mon, bytes } of this.mons) {
      const party = bytes.data.length === PARTY_MON;
      const ours = new Writer(new Uint8Array(bytes.data.length));
      writer.mon(ours, 0, mon, party);
      keep(mon, restOf(openMon(ours, 0, party), openMon(bytes, 0, party), MON_REST));
    }
    keep(state, restOf(openCartSave(new CartWriter(state, this.reg).write().file).general, this.g, GENERAL_REST));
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
    const options = p.u16(PLAYER.options);
    state.names = { player: readName(p, PLAYER.name, NAME_LENGTH), rival: readName(this.g, PART.misc + MISC.rival, NAME_LENGTH) };
    state.gender = p.u8(PLAYER.gender) === 1 ? 'female' : 'male';
    state.trainerId = p.u32(PLAYER.id);
    state.money = clamp(p.u32(PLAYER.money), MONEY_MAX);
    state.badges = PLATINUM_BADGES.filter((_, i) => bit(p.u8(PLAYER.badges), i));
    const polish = state.badges.flatMap((badge) => {
      const value = clamp(this.g.u32(PART.trainerCase + PLATINUM_BADGES.indexOf(badge) * 4), BADGE_POLISH.max);
      return value === BADGE_POLISH.start ? [] : [[badge, value] as const];
    });
    if (polish.length) state.badgePolish = Object.fromEntries(polish);
    state.appearance = p.u8(PLAYER.appearance);
    state.coins = clamp(p.u16(PLAYER.coins), COINS_MAX);
    state.playTime = { hours: clamp(p.u16(PLAYER.hours), PLAY_HOURS_MAX), minutes: clamp(p.u8(PLAYER.minutes), 59), seconds: clamp(p.u8(PLAYER.seconds), 59) };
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
      const id = bit(b.u8(FLAGS_AT + (i >>> 3)), i & 7) ? this.known(bySource(this.reg.flags, i, this.ns)) : null;
      if (id) state.flags[id] = true;
    }
    state.hasPartner = this.flag(state, 'FLAG_HAS_PARTNER');
  }

  /** The lobby scripts keep a challenge under way in these (0: none). */
  private challengeRunning = (state: GameState): boolean => ['FACTORY', 'HALL', 'CASTLE', 'ARCADE', 'TOWER'].some((f) => this.var(state, `VAR_BATTLE_${f}_LOBBY_LOAD_ACTION`) !== 0);

  private clock(state: GameState): void {
    const t = this.g;
    const date = isoDate(2000 + t.u32(SYSTEM.year), t.u32(SYSTEM.month), t.u32(SYSTEM.day));
    const now = date ? { date, hour: clamp(t.u32(SYSTEM.hour), 23), minute: clamp(t.u32(SYSTEM.minute), 59), second: clamp(t.u32(SYSTEM.second), 59) } : state.gameTime.now;
    const daily = this.g.at(PART.encounters, 8);
    state.gameTime = { now, penaltyMinutes: clamp(t.u32(SYSTEM.penalty), 24 * 60), dailyRandom: this.g.u32(PART.mixedRng + MIXED_RNG.own), marshDaily: daily.u32(ENCOUNTERS.marsh), swarmDaily: daily.u32(ENCOUNTERS.swarm) };
    state.startDate = dateOf(t.s64(SYSTEM.started));
  }

  // ---------------------------------------------------------------- Pokémon

  private pokemon(state: GameState): void {
    const party = this.g.at(PART.party, 0x590);
    state.party = [];
    for (const i of range(clamp(party.u32(PARTY.count), PARTY.slots))) {
      const at = PARTY.mons + i * PARTY_MON;
      const mon = this.mon(party, at, PARTY_MON);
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
    const b = this.save.storage;
    const boxes = state.boxes.length;
    state.boxes = state.boxes.map((_, box): PcBox => ({
      name: readName(b, BOXES.names + box * BOXES.nameSize, BOXES.nameLength),
      wallpaper: clamp(b.u8(BOXES.wallpapers + box), DEFAULT_WALLPAPERS + EXTRA_WALLPAPERS - 1),
      slots: range(30).map((slot) => this.mon(b, BOXES.mons + (box * 30 + slot) * BOX_MON)),
    }));
    state.currentBox = clamp(b.u32(BOXES.current), boxes - 1);
    state.wallpapersUnlocked = b.u8(BOXES.extraWallpapers);

    const d = this.g.at(PART.daycare, DAYCARE.size);
    const mons = [0, 1].flatMap((i) => {
      const at = i * DAYCARE.stride;
      const mon = this.mon(d, at);
      if (!mon) return [];
      const mail = this.mail(d.at(at + DAYCARE.mail, MAIL_AT.size));
      if (mail && mail.item === mon.heldItem) mon.mail = mail;
      return [{ mon, steps: d.u32(at + DAYCARE.steps) }];
    });
    state.daycare = { mons: [mons[0] ?? null, mons[1] ?? null], offspring: d.u32(DAYCARE.offspring), stepCounter: d.u8(DAYCARE.stepCounter) };
    state.mailbox = range(MAIL.mailbox).flatMap((i) => this.mail(this.g.at(PART.mailbox + i * MAIL_AT.size, MAIL_AT.size)) ?? []);
  }

  /** `size`: its bytes to hold what we read against. */
  private mon(b: Bytes, at: number, size: number = BOX_MON): Pokemon | null {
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
    const mon: Pokemon = {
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
      ball: (raw.heartGoldBall && bySharedSource(this.reg.items, raw.heartGoldBall)?.id) || (this.item(raw.ball) ?? pokeBallOf(this.reg)),
      met: this.met(raw),
      markings: raw.markings & 63,
      ribbons: raw.ribbons,
      ...(raw.fateful ? { fatefulEncounter: true as const } : {}),
      condition: { cool, beauty, cute, smart, tough, sheen },
    };
    this.mons.push({ mon, bytes: b.at(at, size) });
    return mon;
  }

  /** An Egg not hatched yet has only its Egg place, which our `met` holds until it hatches. */
  private met(raw: RawMon): Pokemon['met'] {
    const at = (place: number): Id | null => {
      const giver = EGG_GIVERS[place];
      const zone = this.labelZones.get(giver ? (this.reg.zones.get(`${this.ns}:${giver}` as Id)?.mapPopup?.label ?? 0) : place) ?? null;
      if (!zone && !(Object.values(PLACE) as number[]).includes(place)) this.drop('metPlaces');
      return zone;
    };
    if (raw.isEgg) return { zone: at(raw.egg?.place ?? raw.met.place), level: 0, date: raw.egg?.date ?? raw.met.date };
    return { zone: at(raw.met.place), level: clamp(raw.met.level, 100), date: raw.met.date, ...(raw.egg ? { egg: { zone: at(raw.egg.place), date: raw.egg.date } } : {}) };
  }

  private mail(b: Bytes): Mail | null {
    const item = this.record.mail?.[b.u8(MAIL_AT.kind)]?.item;
    if (!item) return null;
    const sentence = (i: number): Mail['sentences'][number] => {
      const at = MAIL_AT.sentences + i * 8;
      const bank = EASY_CHAT_SENTENCE_BANKS[b.u16(at)];
      const template = bank && this.reg.textBanks.get(`${this.ns}:${bank}` as Id)?.messages[b.u16(at + 2)];
      if (!template) return null;
      return { template, words: [b.u16(at + 4), b.u16(at + 6)].filter((w) => w !== WORD_NONE).map((w) => easyChatWordText(this.reg, w)) };
    };
    const forms = b.u16(MAIL_AT.forms);
    const mail: Mail = {
      item,
      writer: { name: readName(b, MAIL_AT.name, NAME_LENGTH), id: b.u32(MAIL_AT.writerId), gender: b.u8(MAIL_AT.gender) === 1 ? 'female' : 'male' },
      icons: range(MAIL.icons).flatMap((i) => this.mailIcon(b.u16(MAIL_AT.icons + i * 2), (forms >>> (i * 5)) & 31)),
      sentences: [sentence(0), sentence(1), sentence(2)],
    };
    this.mails.push({ mail, bytes: b });
    return mail;
  }

  /** A mail icon is a member of the icon archive: the species, then Eggs and other forms; Platinum's own forms are apart. */
  private mailIcon(value: number, platinumForm: number): Mail['icons'] {
    const n = (value & 0xfff) - ICON_BASE;
    if (value === NO_ICON || n < 1) return [];
    const of = (species: number, form: number, egg?: true): Mail['icons'] => {
      const id = this.speciesId(species);
      return id ? [{ species: id, form, ...(egg ? { egg } : {}) }] : [];
    };
    if (n <= NATIONAL_DEX) return of(n, platinumForm);
    if (n === EGG_ICON || n === MANAPHY_EGG_ICON) return of(n === EGG_ICON ? 1 : 490, 0, true);
    const r = FORM_ICONS.find(({ first, last }) => n >= first && n <= last);
    return r ? of(r.species, n - r.first + r.form) : [];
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
      const v = (k: number) => poffins.u8(i * POFFIN.size + k);
      return v(POFFIN.type) < POFFIN_TYPES ? [{ type: v(POFFIN.type), flavors: range(5).map((k) => v(POFFIN.flavors + k)) as [number, number, number, number, number], smoothness: v(POFFIN.smoothness) }] : [];
    });
    const seals = this.g.at(PART.seals, 0x170);
    state.sealCase = { counts: range(SEALS.count).map((i) => clamp(seals.u8(SEAL_CASE.counts + i), SEALS.max)), capsules: range(SEALS.capsules).map((i) => this.seals(seals.at(i * SEAL_CASE.capsuleSize, SEAL_CASE.capsuleSize))) };
    const fashion = this.g.at(PART.imageClips, CLIPS.backdrops + ACCESSORIES.backdrops);
    const accessories = range(ACCESSORIES.count).map((i) => {
      const { nonUnique, maxNonUnique } = ACCESSORIES;
      if (i < nonUnique) return clamp((fashion.u32(CLIPS.accessories + (i >> 3) * 4) >>> ((i & 7) * 4)) & 15, maxNonUnique);
      const n = i - nonUnique;
      return bit(fashion.u32(CLIPS.uniqueAccessories + (n >> 5) * 4), n & 31) ? 1 : 0;
    });
    // Each backdrop has its place in the order received; BACKDROP_COUNT means not held.
    const backdrops = range(ACCESSORIES.backdrops).map((id) => ({ id, place: fashion.u8(CLIPS.backdrops + id) })).filter((x) => x.place < ACCESSORIES.backdrops);
    state.fashionCase = { accessories, backdrops: backdrops.sort((a, b) => a.place - b.place).map((x) => x.id) };
    state.unlockedToughWords = this.g.u32(PART.words + WORDS.tough);
  }

  private misc(state: GameState): void {
    const b = this.g.at(PART.misc, MISC.size);
    const berries = this.record.berries;
    if (berries) {
      state.berryPatches = state.berryPatches.map((_, i) => {
        const p = b.at(MISC.berryPatches + i * MISC.patchSize, MISC.patchSize);
        const P = BERRY_PATCH;
        const stage = BERRY_STAGES[p.u8(P.stage)] ?? 'none';
        const berry = stage === 'none' ? null : (berries.berries[p.u8(P.berry) - 1]?.item ?? null);
        return {
          berry,
          stage: berry ? stage : 'none',
          stageMinutes: p.u16(P.stageMinutes),
          moistureMinutes: clamp(p.u16(P.moistureMinutes), 59),
          replants: clamp(p.u8(P.replants), 15),
          yield: p.u16(P.yield),
          moisture: clamp(p.u8(P.moisture), 100),
          yieldRating: clamp(p.u8(P.yieldRating), 5),
          mulch: berries.mulches[p.u8(P.mulch) - 1] ?? null,
          growing: p.u8(P.growing) !== 0,
        };
      });
    }
    const tablet = readName(b, MISC.tablet, TABLET_NAME_LENGTH);
    if (tablet) state.tabletName = tablet;
    const signature = this.g.slice(PART.trainerCase + TRAINER_CASE.signature, TRAINER_CASE.signatureSize);
    state.signature = signature.some((v) => v) ? [...signature].map((v) => v.toString(16).padStart(2, '0')).join('') : null;
    if (this.g.u8(PART.system + SYSTEM.mysteryGift)) state.mysteryGift = { unlocked: true, received: [], cards: range(WONDER_CARD_SLOTS).map(() => null), deliveries: range(DELIVERY_SLOTS).map(() => null) };
  }

  private poketch(state: GameState): void {
    const b = this.g.at(PART.poketch, POKETCH.size);
    const flags = b.u8(POKETCH.flags);
    const app = (i: number): Id | null => (POKETCH_APPS[i] ? poketchAppId(this.ns, POKETCH_APPS[i]) : null);
    const apps = range(POKETCH.appSlots).flatMap((i) => (b.u8(POKETCH.apps + i) ? (app(i) ?? []) : []));
    const current = app(b.u8(POKETCH.app));
    const alarm = b.u16(POKETCH.alarm);
    const month = b.u8(POKETCH.month);
    state.poketch = {
      enabled: bit(flags, 0),
      apps,
      current: current && apps.includes(current) ? current : (apps[0] ?? null),
      color: (flags >>> 3) & 7,
      steps: clamp(b.u32(POKETCH.steps), POKETCH_PEDOMETER_MAX),
      alarm: { on: bit(alarm, 0), hour: clamp((alarm >>> 1) & 31, 23), minute: clamp((alarm >>> 6) & 63, 59) },
      calendar: month >= 1 && month <= 12 ? { month, marks: b.u32(POKETCH.marks) & 0x7fffffff } : state.poketch.calendar,
      markers: range(6).map((i) => ({ x: b.u8(POKETCH.markers + i * 2), y: b.u8(POKETCH.markers + 1 + i * 2) })),
      dotArt: bit(flags, 2) ? [...b.slice(POKETCH.dotArt, POKETCH.dotArtSize)].map((v) => v.toString(16).padStart(2, '0')).join('') : null,
      history: range(POKETCH_HISTORY_MAX).flatMap((i) => {
        const species = this.speciesId(b.u16(POKETCH.history + i * 8));
        return species ? [{ species, form: b.u32(POKETCH.history + 4 + i * 8) & 63 }] : [];
      }),
    };
  }

  // ---------------------------------------------------------------- records

  private pokedex(state: GameState): void {
    const b = this.g.at(PART.pokedex, POKEDEX.size);
    const has = (at: number, n: number) => bit(b.u8(at + ((n - 1) >>> 3)), (n - 1) & 7);
    const pokedex: GameState['pokedex'] = { obtained: b.u8(POKEDEX.obtained) !== 0, national: b.u8(POKEDEX.national) !== 0, seen: [], caught: [], forms: {} };
    if (b.u8(POKEDEX.formDetection)) pokedex.formDetection = true;
    for (let n = 1; n <= NATIONAL_DEX; n++) {
      const id = has(POKEDEX.seen, n) ? this.speciesId(n) : null;
      if (!id) continue;
      pokedex.seen.push(id);
      if (has(POKEDEX.caught, n)) pokedex.caught.push(id);
      const ratio = this.dex.species(id).genderRatio;
      const genderAt = (at: number): Gender => (ratio === 255 ? 'none' : has(at, n) ? 'female' : 'male');
      const [first, second] = [genderAt(POKEDEX.gender), genderAt(POKEDEX.secondGender)];
      const looks: SeenForm[] = this.seenForms(b, n).map((form, i) => ({ form, gender: i ? second : first }));
      if (first !== second && looks.length === 1) looks.push({ form: looks[0]!.form, gender: second });
      if (looks.length) pokedex.forms[id] = looks;
    }
    state.pokedex = pokedex;
  }

  /** The forms of a species seen, the first first: packed slots, a full one (all ones) ends the list. */
  private seenForms(b: Bytes, species: number): number[] {
    const slots = SEEN_FORMS[species];
    if (!slots) return [0];
    const free = (1 << slots.bits) - 1;
    const forms = slots.at.flatMap((at) => range(slots.slots).map((i) => (b.u16(at + ((i * slots.bits) >> 3)) >>> ((i * slots.bits) & 7)) & free));
    if (slots.both) return [...new Set(forms)];
    return forms.slice(0, forms.includes(free) ? forms.indexOf(free) : forms.length).filter((form) => form < slots.forms);
  }

  private records(state: GameState): void {
    const raw = this.g.at(PART.records, RECORDS.size);
    // Every record but the first (the steps) is encrypted, from a sum and a number kept at the end.
    const open = this.g.slice(PART.records, RECORDS.size).slice();
    open.set(crypt(raw.slice(RECORDS.hidden, RECORDS.sum - RECORDS.hidden), (raw.u16(RECORDS.sum) + raw.u16(RECORDS.key) * 0x10000) >>> 0), RECORDS.hidden);
    const b = new DataView(open.buffer);
    const value = (id: number) => (id < GAME_RECORDS.u32 ? clamp(b.getUint32(id * 4, true), GAME_RECORDS.u32High) : b.getUint16(GAME_RECORDS.u32 * 4 + (id - GAME_RECORDS.u32) * 2, true));
    const sum = (...ids: number[]) => clamp(ids.reduce((n, id) => n + value(id), 0), 0xffffffff);
    state.records = {
      score: clamp(value(GAME_RECORDS.trainerScore), TRAINER_SCORE_MAX),
      hallOfFame: this.flag(state, 'FLAG_GAME_COMPLETED') ? dateOf(this.g.s64(SYSTEM.completed)) : null,
      timesLinked: sum(RECORD.linkContests, RECORD.localTrades, RECORD.wifiTrades, RECORD.unk20, RECORD.unk25, RECORD.unk32),
      linkBattleWins: sum(RECORD.localWins, RECORD.wifiWins),
      linkBattleLosses: sum(RECORD.localLosses, RECORD.wifiLosses),
      linkTrades: sum(RECORD.localTrades, RECORD.wifiTrades),
      counts: Object.fromEntries(range(GAME_RECORDS.count).filter((id) => id !== GAME_RECORDS.trainerScore && value(id)).map((id) => [String(id), value(id)])),
    };
  }

  private hallOfFame(state: GameState): void {
    state.hallOfFame = { total: 0, entries: [] };
    const b = this.save.hallOfFame;
    if (!b) return;
    const total = clamp(b.u32(FAME.total), HALL_OF_FAME_TOTAL_MAX);
    const held = clamp(total, HALL_OF_FAME_ENTRIES);
    const next = b.u32(FAME.next);
    const entries = range(held).flatMap((i) => {
      const e = b.at(((next - held + i + HALL_OF_FAME_ENTRIES) % HALL_OF_FAME_ENTRIES) * FAME.entry, FAME.entry);
      const party = range(6).flatMap((k) => {
        const m = e.at(k * FAME.mon, FAME.mon);
        const species = this.speciesId(m.u16(FAME_MON.species));
        if (!species) return [];
        const shown = readName(m, FAME_MON.nickname, NICKNAME_LENGTH);
        const moves = range(4).flatMap((j) => (m.u16(FAME_MON.moves + j * 2) ? (this.known(bySharedSource(this.reg.moves, m.u16(FAME_MON.moves + j * 2))) ?? []) : []));
        return [{ species, form: m.u8(FAME_MON.form), level: clamp(m.u8(FAME_MON.level), 100), pid: m.u32(FAME_MON.pid), otId: m.u32(FAME_MON.otId), nickname: shown && shown.toUpperCase() !== this.reg.species.get(species)!.name.toUpperCase() ? shown : null, otName: readName(m, FAME_MON.otName, NAME_LENGTH), moves }];
      });
      // The year is the DS clock's, from 2000.
      const date = isoDate(2000 + e.u16(FAME.year), e.u8(FAME.month), e.u8(FAME.day));
      return party.length && date ? [{ date, party }] : [];
    });
    state.hallOfFame = { total, entries };
  }

  private journal(state: GameState): void {
    state.journal = [];
    for (const i of range(JOURNAL_PAGES)) {
      const e = this.g.at(PART.journal + i * JOURNAL.size, JOURNAL.size);
      const title = e.u32(0);
      const zone = this.zoneOf(title >>> 19)?.id;
      const date = { year: clamp(title & 127, 99), month: (title >>> 7) & 15, weekday: clamp((title >>> 11) & 7, 6), day: (title >>> 14) & 31 };
      if (date.month < 1 || date.month > 12 || !date.day || !zone) continue;
      const events = range(JOURNAL_LOCATION_EVENTS)
        .map((k) => e.u32(JOURNAL.events + k * 4))
        .map((v) => ({ type: v & 63, value: v >>> 16, trainer: (v >>> 6) & 0x3ff }))
        .filter((v) => v.type >= 1 && v.type <= 40);
      const [result, bits, species] = [e.u8(JOURNAL.mon), e.u8(JOURNAL.mon + 1), this.speciesId(e.u16(JOURNAL.mon + 2))];
      const trainer = e.u16(JOURNAL.trainer) & 1 ? bySource(this.reg.trainers, e.u16(JOURNAL.trainer) >>> 1, this.ns)?.id : undefined;
      const trainerZone = this.zoneOf(e.u16(JOURNAL.trainer + 2))?.id;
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
    const b = this.g.at(PART.encounters, ENCOUNTERS.size);
    const slot = (at: number) => (b.u16(at) < 16 ? b.u16(at) : null);
    state.encounters = {
      honeyTrees: range(HONEY_TREES).map((i) => {
        const at = ENCOUNTERS.trees + i * 8;
        return { minutes: clamp(b.u32(at), HONEY_SLATHER_MINUTES), slot: clamp(b.u8(at + 4), 5), table: clamp(b.u8(at + 5), 2), group: clamp(b.u8(at + 6), 3), shakes: clamp(b.u8(at + 7), 3) };
      }),
      lastHoneyTree: clamp(b.u8(ENCOUNTERS.lastTree), HONEY_TREES),
      radarCharge: clamp(b.u8(ENCOUNTERS.radarCharge), RADAR_BATTERY_STEPS),
      radarRecords: range(RADAR_RECORDS).map((i) => ({ species: this.speciesId(b.u16(ENCOUNTERS.radar + i * 4)), count: clamp(b.u16(ENCOUNTERS.radar + 2 + i * 4), RADAR_CHAIN_MAX) })),
      swarms: b.u8(ENCOUNTERS.swarms) !== 0,
      trophyGarden: [slot(ENCOUNTERS.trophy), slot(ENCOUNTERS.trophy + 2)],
    };
    state.repel = b.u8(ENCOUNTERS.repel);
    const flute = FLUTES[b.u8(ENCOUNTERS.flute)];
    if (flute) state.flute = flute;
    state.roamers = {
      slots: range(ROAMING_SLOTS).map((i) => {
        const r = b.at(ENCOUNTERS.roamers + i * ROAMER.size, ROAMER.size);
        const species = r.u8(ROAMER.active) ? this.speciesId(r.u16(ROAMER.species)) : null;
        return species ? { species, level: clamp(Math.max(r.u8(ROAMER.level), 1), 100), pid: r.u32(ROAMER.pid), ivs: statsOf(range(6).map((k) => (r.u32(ROAMER.ivs) >>> (k * 5)) & 31) as Six), hp: r.u16(ROAMER.hp), status: statusOf(r.u8(ROAMER.status)) } : null;
      }),
      routes: range(ROAMING_SLOTS).map((i) => clamp(b.u8(ENCOUNTERS.roamerRoutes + i), 28)),
      current: this.zoneId(b.u32(ENCOUNTERS.routes)),
      previous: this.zoneId(b.u32(ENCOUNTERS.routes + 4)),
    };
  }

  private underground(state: GameState): void {
    const b = this.g.at(PART.underground, UNDERGROUND.size);
    const U = UNDERGROUND;
    const L = UNDERGROUND_LIMITS;
    const list = (at: number, slots: number, min: number, max: number) => [...b.slice(at, slots)].filter((v) => v >= min && v <= max);
    // A tile is three bytes: x's low byte, the high nibbles (z's the upper), z's low byte (decomp CondensedCoordsIndex).
    const tile = (at: number, i: number) => {
      const high = b.u8(at + i * 3 + 1);
      return { x: clamp(b.u8(at + i * 3) + (high & 15) * 256, L.max.x), z: clamp(b.u8(at + i * 3 + 2) + (high >> 4) * 256, L.max.z) };
    };
    const record = (i: number) => clamp(b.u32(U.records + i * 4) & 0xfffff, 999999);
    const goodsPc = list(U.goodsPc, L.goodsPc, 1, 138);
    const shown = new Set<number>();
    const base: SecretBase | null = b.u8(U.active)
      ? {
          entrance: { x: clamp(b.u16(U.entranceX), L.max.x), z: clamp(b.u16(U.entranceZ), L.max.z), dir: FACING[b.u8(U.entranceFacing)] ?? 'up' },
          goods: range(L.placedGoods).map((i) => {
            const [x, z, good, slot] = [b.u8(U.goods + i * 3), b.u8(U.goods + i * 3 + 1), b.u8(U.goods + i * 3 + 2), b.u8(U.goodSlots + i) - 1];
            if (good < 1 || good > 138 || slot < 0 || slot >= goodsPc.length || shown.has(slot) || x > 31 || z > 31) return null;
            shown.add(slot);
            return { good, x, z, slot };
          }),
          boulders: range(L.boulders).map((i) => ({ x: b.u8(U.boulders + i * 2), z: b.u8(U.boulders + 1 + i * 2) })).map((t) => ((t.x || t.z) && t.x < 32 && t.z < 32 ? t : null)),
        }
      : null;
    state.underground = {
      seed: b.u32(U.seed),
      respawn: (b.u8(U.dug) & 15) !== 0,
      mined: b.u8(U.dug) >>> 4 !== 0,
      spheres: range(L.spheres).map((i) => ({ type: b.u8(U.sphereTypes + i), size: clamp(Math.max(b.u8(U.sphereSizes + i), 1), L.sphereSize) })).filter((s) => s.type >= 1 && s.type <= 5),
      treasures: list(U.treasures, L.treasures, 11, 59),
      traps: list(U.traps, L.traps, 1, 33),
      goods: list(U.goodsBag, L.goods, 1, 138),
      goodsPc,
      buried: range(L.buried).map((i) => ({ ...tile(U.buriedTiles, i), type: b.u8(U.buriedTypes + i), size: clamp(Math.max(b.u8(U.buriedSizes + i), 1), L.sphereSize), growth: clamp(b.u8(U.buriedGrowth + i), L.sphereSize) })).filter((s) => s.type >= 1 && s.type <= 5),
      spots: range(U.spotSlots).map((i) => tile(U.spots, i)).filter((t) => t.x || t.z).slice(0, L.spots),
      spawnedTraps: range(L.spawnedTraps).map((i) => (b.u8(U.spawnedTraps + i) >= 1 && b.u8(U.spawnedTraps + i) <= 33 ? { trap: b.u8(U.spawnedTraps + i), ...tile(U.spawnedTrapTiles, i) } : null)),
      plates: b.u32(U.plates) & 0xffff,
      records: { spheresDug: record(DIG_RECORDS.spheresDug), fossilsDug: record(DIG_RECORDS.fossilsDug), otherDug: record(DIG_RECORDS.otherDug), trapsTriggered: record(DIG_RECORDS.trapsTriggered), baseMoves: record(DIG_RECORDS.baseMoves) },
      steps: clamp(b.u8(U.steps), 99),
      vendorTalks: [],
      placedTraps: range(L.placedTraps).map((i) => ({ trap: b.u8(U.placedTraps + i), ...tile(U.placedTrapTiles, i) })).filter((t) => t.trap >= 1 && t.trap <= 31),
      base,
    };
  }

  /** The records, points and streaks. A challenge under way was refused before this. */
  private frontier(state: GameState): void {
    const b = this.g.at(PART.frontier, FRONTIER.size);
    const F = FRONTIER;
    const stat = (i: number) => clamp(b.u16(i * 2), 9999);
    const flags = (at: number, n: number) => range(n).map((i) => bit(b.u8(at), i));
    const f: FrontierState = {
      ...newFrontierState(),
      bp: clamp(b.u16(F.tower), 9999),
      towerRng: b.u32(F.towerRng),
      towerFlags: b.u16(F.towerFlags),
      towerRooms: range(6).map((i) => b.u16(F.towerRooms + i * 2)),
      towerStreaks: range(5).map((i) => ({ record: stat(i * 2), latest: stat(i * 2 + 1) })),
      factory: {
        ...newFactoryState(),
        active: flags(F.factoryActive, 8),
        // Our order is level 50's types, then open level's; the wireless type (3) keeps no stats.
        streaks: range(8).map((i) => {
          const at = F.factory + (i % 4) * 8 + (i >> 2) * 4;
          return i % 4 === 3 ? { record: 0, latest: 0, recordTrades: 0, latestTrades: 0 } : { record: stat(at), latest: stat(at + 1), recordTrades: stat(at + 2), latestTrades: stat(at + 3) };
        }),
      },
      hall: {
        ...newHallState(),
        active: flags(F.hallActive, 4),
        streaks: range(3).map((t) => ({ current: stat(F.hall + t * F.hallStride), latest: stat(F.hall + 1 + t * F.hallStride), species: this.speciesId(b.u16((F.hall + 2 + t * F.hallStride) * 2)) })),
        ranks: range(3).map((t) => range(18).map((type) => clamp((b.u16((F.hall + 3 + t * F.hallStride + (type >> 1)) * 2) >>> ((type & 1) * 4)) & 15, 10))),
      },
      castle: {
        ...newCastleState(),
        active: flags(F.castleActive, 4),
        heardIntro: b.u8(F.castleIntro) !== 0,
        streaks: range(3).map((t) => ({ record: stat(F.castle + t * 8), latest: stat(F.castle + 1 + t * 8), cp: stat(F.castle + 2 + t * 8), spentCp: stat(F.castle + 3 + t * 8), recordCp: stat(F.castle + 4 + t * 8) })),
        ranks: range(3).map((t) => range(3).map((k) => clamp(Math.max(stat(F.castle + 5 + t * 8 + k), 1), 3))),
      },
      arcade: { ...newArcadeState(), active: flags(F.arcadeActive, 4), streaks: range(3).map((t) => ({ record: stat(F.arcade + t * 2), latest: stat(F.arcade + 1 + t * 2) })) },
    };
    state.frontier = f;
    const keys = this.g.at(PART.misc + MISC.extraKeys, 40);
    const list = this.save.battleHall(keys.u32(EXTRA_KEYS.now)) ?? this.save.battleHall(keys.u32(EXTRA_KEYS.before));
    if (list) {
      f.hall!.records = range(3).map((type) =>
        Object.fromEntries(range(NATIONAL_DEX).flatMap((i) => {
          const [streak, id] = [clamp(list.u16(4 + (type * BATTLE_HALL.species + i + 1) * 2), 9999), this.speciesId(i + 1)];
          return streak && id ? [[id, streak]] : [];
        })),
      );
    } else if (f.hall!.streaks.some((s) => s.current || s.latest)) this.drop('hallRecords');
  }

  // ---------------------------------------------------------------- the field

  private location(b: Bytes, at: number): NonNullable<GameState['specialLocation']> | null {
    const zone = this.zoneId(b.u32(at));
    return zone ? { zone, warp: Math.max(b.s32(at + LOCATION.warp), -1), x: b.s32(at + LOCATION.x), z: b.s32(at + LOCATION.z), facing: FACING[b.u32(at + LOCATION.facing)] ?? 'down' } : null;
  }

  private field(state: GameState): void {
    const f = this.g.at(PART.field, FIELD.size);
    const at = this.location(f, FIELD.at);
    state.previousZone = this.zoneId(f.u32(FIELD.previous));
    state.specialLocation = this.location(f, FIELD.special);
    const exit = this.location(f, FIELD.exit);
    if (exit) state.escapeLocation = { zone: exit.zone, x: exit.x, z: exit.z, facing: exit.facing };
    const spawn = f.u16(FIELD.blackOut);
    const blackOut = [...this.reg.zones.values()].find((z) => z.blackOut?.spawn === spawn);
    if (blackOut) state.blackOut = blackOut.id;
    state.cyclingGear = f.u16(FIELD.cyclingGear) ? 1 : 0;
    state.runningShoes = f.u16(FIELD.runningShoes) !== 0;
    state.poisonSteps = f.u16(FIELD.poisonSteps) % POISON_STEPS;
    const history = f.at(FIELD.history, HISTORY.cells + MAP_HISTORY_LENGTH * 4);
    const cells = range(MAP_HISTORY_LENGTH).map((i) => history.at(HISTORY.cells + ((history.u32(HISTORY.next) + i) % MAP_HISTORY_LENGTH) * 4, 4));
    state.mapHistory = { cells: cells.filter((c) => c.u8(3)).map((c) => ({ x: c.u8(0), z: c.u8(1) })), current: { x: history.u8(HISTORY.x), z: history.u8(HISTORY.z) } };
    state.playerState = (['walk', 'cycle', 'surf'] as const)[f.u32(FIELD.playerState)] ?? 'walk';
    if (f.u16(FIELD.safariSteps) || f.u16(FIELD.safariBalls)) state.safari = { balls: f.u16(FIELD.safariBalls), steps: f.u16(FIELD.safariSteps), caught: this.g.u8(SAFARI_CAUGHT) };

    // A save after the Hall of Fame, or in the Communication Club, goes on at the special location (`continueAtStart`).
    if (this.flag(state, 'FLAG_COMMUNICATION_CLUB_ACCESSIBLE')) {
      const to = state.specialLocation;
      // Out of the Union Room: from behind its counter to the front (FieldTask_LoadSavedGameMap).
      if (to && /_POKECENTER_2F$/.test(to.zone) && to.x === 7 && to.z === 6) state.specialLocation = Object.assign(to, { x: 8, z: 2, facing: 'down' });
      if (to) state.player = { zone: to.zone, x: to.x, z: to.z, y: 0, facing: to.facing };
      if (to?.warp === -1 && standable(this.reg, to)) return;
      return this.toPokemonCenter(state, spawn);
    }
    const features = at && standable(this.reg, at) ? this.features() : 'unsafe';
    if (!at || features === 'unsafe') return this.toPokemonCenter(state, spawn);
    const objects = this.objects();
    state.player = { zone: at.zone, x: at.x, z: at.z, y: objects.playerY, facing: at.facing };
    state.objects = objects.list;
    state.follower = objects.follower;
    state.weather = bySource(this.reg.weathers, f.u16(FIELD.weather), this.ns)?.id ?? this.reg.zones.get(at.zone)!.weather;
    state.mapFeatures = features.map;
    state.platformLift = features.lift;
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
    for (const i of range(OBJECTS.slots)) {
      const o = this.g.at(PART.objects + i * OBJECTS.size, OBJECTS.size);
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
    const kind = this.g.u32(PART.misc + MISC.mapFeatures);
    const b = this.g.at(PART.misc + MISC.mapFeatures + 4, 32);
    const map = (m: MapFeatures) => ({ map: m, lift: null });
    switch (kind) {
      case FEATURES.pastoria: return map({ kind: 'pastoria-gym', pressedButton: clamp(b.u8(0), 2) });
      case FEATURES.hearthome: return map({ kind: 'hearthome-gym', initialized: b.u16(0) !== 0, correctDoor: clamp(b.u16(2), 8), clueX: b.u16(4), clueZ: b.u16(6) });
      case FEATURES.canalave: return map({ kind: 'canalave-gym', platformStates: b.u32(0) & 0xffffff });
      case FEATURES.sunyshore: return map({ kind: 'sunyshore-gym', rotationState: clamp(b.u32(0), 3), roomID: clamp(b.u32(4), 2) });
      case FEATURES.greatMarsh: return map({ kind: 'great-marsh', tram: clamp(b.u16(0), 2) });
      case FEATURES.lift: return { map: null, lift: { lift: clamp(b.u16(2), 9), floor: b.u16(0) ? 'top' : 'bottom', notUsedWhenEntered: b.u32(4) !== 0 } };
      case FEATURES.eterna: return map({ kind: 'eterna-gym', clock: clamp(b.u32(0), 4) });
      case FEATURES.villa: return map({ kind: 'villa' });
      case FEATURES.veilstone:
      case FEATURES.distortion: return 'unsafe';
      default: return { map: null, lift: null };
    }
  }

  // ---------------------------------------------------------------- what stays behind

  private leftovers(): void {
    const { g } = this;
    if (g.u16(PART.globalTrade + 236)) this.drop('gts');
    this.drop('palPark', range(6).filter((i) => typeof readBoxMon(g, PART.palPark + i * PARTY_MON) === 'object').length);
    this.drop('wonderCards', range(3).filter((i) => g.slice(PART.mysteryGift + 2336 + i * 856, 856).some((v) => v)).length);
    this.drop('photos', range(CLIPS.dressUps).filter((i) => g.u32(PART.imageClips + i * CLIPS.dressUpSize) === CLIP.taken).length + range(CLIPS.contests).filter((i) => g.u32(PART.imageClips + CLIPS.contest + i * CLIPS.contestSize) === CLIP.taken).length);
    if (g.u32(PART.chatot)) this.drop('chatot');
    if ([12, 204, 396].some((at) => range(4).some((i) => g.u8(PART.tv + at + i * 48)))) this.drop('tv');
  }
}
