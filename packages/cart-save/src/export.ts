/**
 * A game state as a cartridge save, the inverse of `map.ts` (docs/research/cartridge-save.md): a new game's save of the
 * original (`new-game.ts`) with everything written into it that Platinum has a place for. What it has none for goes on the
 * `left` list, which the player reads before the file is made.
 */
import {
  ACCESSORIES, baseNs, BERRY_STAGES, BOX_SIZE, dexOf, EASY_CHAT_BANKS, EASY_CHAT_SENTENCE_BANKS, GAME_RECORDS, HALL_OF_FAME_ENTRIES, newGameRecord, PLATINUM_BADGES, POKETCH_APPS, poketchAppId, ROAMING_ROUTES, SEALS, TABLET_NAME_LENGTH,
  type GameState, type HallOfFameMon, type Registries, type Zone,
} from '@opensinnoh/contracts';
import { ENGLISH, genderOf, monGender, nsOf, STATS, type BallSeal, type Gender, type Id, type Mail, type Numbered, type Pokemon, type Stats, type StatusCondition } from '@opensinnoh/core';
import { easyChatWord } from '@opensinnoh/services';
import { MapGrid } from '@opensinnoh/world';
import { BATTLE_HALL, HALL_OF_FAME, writeCartSave, Writer } from './file.ts';
import {
  BERRY_PATCH, BOXES, CLIPS, DAYCARE, DEX_LANGUAGES, DIG_RECORDS, EGG_GIVERS, EGG_ICON, ENCOUNTERS, EXTRA_KEYS, FACING, FAME, FAME_MON, FEATURES, FIELD, FIRST_VAR, FLAGS, FLAGS_AT, FLUTES, FORM_ICONS, FRONTIER, HEARTGOLD, HISTORY, ICON_BASE, JOURNAL,
  LOCATION, MAIL_AT, MANAPHY_EGG_ICON, MISC, MIXED_RNG, NAME_LENGTH, NATIONAL_DEX, NICKNAME_LENGTH, PART, PARTY, PLACE, PLATINUM, PLAYER, POCKETS, POFFIN, POKEDEX, POKETCH, range, RECORDS, REGISTERED_ITEM, ROAMER, SAFARI_CAUGHT, SEAL_CASE, SEEN_FORMS,
  standable, SYSTEM, TRAINER_CASE, UNDERGROUND, VARS, WORDS,
} from './layout.ts';
import { BOX_MON, isHeartGoldBall, openMon, PARTY_MON, sealMon, writeBoxMon, writePartyPart, type RawMon, type Six } from './mon.ts';
import { closeParts, newGameSave, writeNoMail, writeRecords, writeSentence } from './new-game.ts';
import { GENERAL_REST, MAIL_REST, MON_REST, putBack } from './rest.ts';
import { writeName } from './text.ts';

/**
 * What a Platinum save has no place for. `center`: the player goes on at the last Pokémon Center (what stands before it
 * cannot be taken up in Platinum); `johto` and `mods`: how far one is there; the rest are things, with how many. `start` is
 * always there: people stand where a map puts them, the player is on foot, and the text speed is Platinum's middle one.
 */
export type LeftCode =
  | 'center' | 'johto' | 'mods' | 'pokemon' | 'items' | 'moves' | 'metPlaces' | 'names' | 'wonderCards' | 'photos' | 'tv' | 'journal' | 'cheats' | 'start';
export interface Left {
  code: LeftCode;
  count: number;
}

export interface CartExport {
  file: Uint8Array;
  /** Where the game goes on. */
  zone: Id;
  left: Left[];
}

/** `challenge`: inside a Battle Frontier challenge; `party`: no Pokémon of the party exists in Platinum; `game`: the loaded game is not Platinum. */
export type CartExportErrorCode = 'challenge' | 'party' | 'game';
export class CartExportError extends Error {
  constructor(readonly code: CartExportErrorCode) {
    super(`cartridge save: cannot write, ${code}`);
    this.name = 'CartExportError';
  }
}

export function exportCartSave(state: GameState, registries: Registries): CartExport {
  if (baseNs(registries) !== 'platinum') throw new CartExportError('game');
  return new CartWriter(state, registries).write();
}

/** Platinum's number of a species, 0 for a mod's. */
export function platinumSpecies(reg: Registries, id: Id): number {
  const n = nsOf(id) === baseNs(reg) ? reg.species.get(id)!.sourceIndex! : 0;
  return n <= NATIONAL_DEX ? n : 0;
}

/** VAR_PARTNER_TRAINER_ID, counted from the first var. */
const VAR_PARTNER = 0x3f;
/** The original's last item; the add-ons' numbers run on from it. */
const LAST_ITEM = 467;
const STATUS: Record<StatusCondition, number> = { none: 0, sleep: 3, poison: 8, burn: 0x10, freeze: 0x20, paralysis: 0x40, toxic: 0x80 };
/** Seconds of the DS's clock, from 2000. */
const secondsOf = (date: string | null): number => (date ? Date.parse(`${date}T00:00:00Z`) / 1000 - Date.UTC(2000, 0, 1) / 1000 : 0);
const sixOf = (s: Stats): Six => STATS.map((k) => s[k]) as Six;
const tileOf = (x: number, z: number): [number, number, number] => [x & 255, (x >> 8) | ((z >> 8) << 4), z & 255];

/** What our own writer makes of a state and its parts, to be held against the file they were read from (`rest.ts`). */
export class CartWriter {
  private readonly counts = new Map<LeftCode, number>();
  private readonly ns: string;
  private readonly record;
  private readonly dex;
  private readonly language: number;
  private readonly g: Writer;
  private readonly boxes: Writer;
  /** Easy Chat words by their text. */
  private words: Map<Id, number> | null = null;

  constructor(
    private readonly state: GameState,
    private readonly reg: Registries,
  ) {
    this.ns = baseNs(reg);
    this.record = newGameRecord(reg);
    this.dex = dexOf(reg);
    this.language = this.record.language ?? ENGLISH;
    const save = newGameSave(this.language);
    this.g = save.general;
    this.boxes = save.storage;
  }

  write(): CartExport {
    if (this.state.frontier?.run || ['FACTORY', 'HALL', 'CASTLE', 'ARCADE', 'TOWER'].some((f) => this.state.vars[`${this.ns}:VAR_BATTLE_${f}_LOBBY_LOAD_ACTION` as Id])) throw new CartExportError('challenge');
    this.trainer();
    this.varsAndFlags();
    this.clock();
    this.pokemon();
    this.bag();
    this.pokedex();
    this.poketch();
    this.records();
    this.misc();
    this.cases();
    this.journal();
    this.encounters();
    this.underground();
    this.frontier();
    const zone = this.field();
    this.leftovers();
    const battleHall = this.battleHall();
    putBack(this.g, this.state.cartridge, GENERAL_REST);
    closeParts(this.g);
    return { file: writeCartSave(this.g, this.boxes, this.hallOfFame(), battleHall, this.language), zone, left: [...this.counts].map(([code, count]) => ({ code, count })) };
  }

  // ---------------------------------------------------------------- look-ups

  private leave(code: LeftCode, count = 1): void {
    if (count) this.counts.set(code, (this.counts.get(code) ?? 0) + count);
  }

  private own = (id: Id): boolean => nsOf(id) === this.ns;
  private flag = (name: string): boolean => this.state.flags[`${this.ns}:${name}` as Id] ?? false;
  private source(records: ReadonlyMap<Id, Numbered>, id: Id): number {
    const n = records.get(id)?.sourceIndex;
    if (n === undefined) throw new Error(`cart save: ${id} has no number`);
    return n;
  }

  /** Platinum's number of an item, 0 for one it lacks. */
  private item(id: Id): number {
    const n = this.own(id) ? this.source(this.reg.items, id) : 0;
    return n <= LAST_ITEM ? n : 0;
  }
  private species = (id: Id): number => platinumSpecies(this.reg, id);
  private zone = (id: Id | null): number => (id && this.own(id) ? this.source(this.reg.zones, id) : 0);

  private name(w: Writer, at: number, name: string, max: number): void {
    if (!writeName(w, at, name, max)) this.leave('names');
  }

  // ---------------------------------------------------------------- the trainer

  private trainer(): void {
    const { state, g } = this;
    const { sound, battleStyle, battleScene, buttonMode, frame } = state.options;
    const p = g.part(PART.player, PLAYER.size);
    p.w16(PLAYER.options, 1 | (sound << 4) | (battleStyle << 6) | (battleScene << 7) | (buttonMode << 8) | (frame << 10));
    this.name(p, PLAYER.name, state.names.player, NAME_LENGTH);
    this.name(g, PART.misc + MISC.rival, state.names.rival, NAME_LENGTH);
    p.w32(PLAYER.id, state.trainerId);
    p.w32(PLAYER.money, state.money);
    p.w8(PLAYER.gender, state.gender === 'female' ? 1 : 0);
    p.w8(PLAYER.badges, PLATINUM_BADGES.reduce((bits, b, i) => bits | (state.badges.includes(b) ? 1 << i : 0), 0));
    p.w8(PLAYER.appearance, state.appearance ?? 0);
    p.w8(PLAYER.flags, (this.flag('FLAG_GAME_COMPLETED') ? 1 : 0) | (state.pokedex.national ? 2 : 0));
    p.w16(PLAYER.coins, state.coins);
    p.w16(PLAYER.hours, state.playTime.hours);
    p.w8(PLAYER.minutes, state.playTime.minutes);
    p.w8(PLAYER.seconds, state.playTime.seconds);
    PLATINUM_BADGES.forEach((b, i) => {
      const polish = state.badgePolish?.[b];
      if (polish !== undefined) g.w32(PART.trainerCase + TRAINER_CASE.polish + i * 4, polish);
    });
    if (state.signature) g.put(PART.trainerCase + TRAINER_CASE.signature, Uint8Array.from(state.signature.match(/../g)!, (v) => parseInt(v, 16)));
  }

  private setFlag(n: number, on: boolean): void {
    const at = PART.varsFlags + FLAGS_AT + (n >>> 3);
    this.g.w8(at, on ? this.g.u8(at) | (1 << (n & 7)) : this.g.u8(at) & ~(1 << (n & 7)));
  }

  /** The numbers past the saved ones are a map's own, gone with it. */
  private varsAndFlags(): void {
    for (const [id, value] of Object.entries(this.state.vars) as [Id, number][]) {
      const n = this.own(id) ? this.source(this.reg.vars, id) - FIRST_VAR : -1;
      if (n >= 0 && n < VARS) this.g.w16(PART.varsFlags + n * 2, value);
    }
    for (const [id, value] of Object.entries(this.state.flags) as [Id, boolean][]) {
      const n = value && this.own(id) ? this.source(this.reg.flags, id) : FLAGS;
      if (n < FLAGS) this.setFlag(n, true);
    }
  }

  private clock(): void {
    const { g, state } = this;
    const { now, penaltyMinutes, dailyRandom, marshDaily, swarmDaily } = state.gameTime;
    const [year, month, day] = now.date.split('-').map(Number) as [number, number, number];
    const days = secondsOf(now.date) / 86400;
    // 1 January 2000 was a Saturday; the DS counts from Sunday.
    [year - 2000, month, day, (days + 6) % 7, now.hour, now.minute, now.second, days].forEach((v, i) => g.w32(SYSTEM.year + i * 4, v));
    g.w64(SYSTEM.started, secondsOf(state.startDate));
    g.w64(SYSTEM.completed, secondsOf(state.records.hallOfFame));
    g.w32(SYSTEM.penalty, penaltyMinutes);
    g.w8(SYSTEM.mysteryGift, state.mysteryGift?.unlocked ? 1 : 0);
    g.w32(PART.mixedRng + MIXED_RNG.own, dailyRandom ?? state.seed);
    g.w32(PART.encounters + ENCOUNTERS.marsh, marshDaily ?? state.seed);
    g.w32(PART.encounters + ENCOUNTERS.swarm, swarmDaily ?? state.seed);
  }

  // ---------------------------------------------------------------- Pokémon

  private pokemon(): void {
    const { state, g, boxes } = this;
    const party = state.party.filter((m) => this.exists(m));
    if (state.party.length && !party.length) throw new CartExportError('party');
    g.w32(PART.party + PARTY.count, party.length);
    party.forEach((m, i) => {
      const at = PART.party + PARTY.mons + i * PARTY_MON;
      this.mon(g, at, m, true);
    });

    boxes.w32(BOXES.current, state.currentBox);
    state.boxes.forEach((box, b) => {
      this.name(boxes, BOXES.names + b * BOXES.nameSize, box.name, BOXES.nameLength);
      boxes.w8(BOXES.wallpapers + b, box.wallpaper);
      box.slots.forEach((m, slot) => m && this.exists(m) && this.mon(boxes, BOXES.mons + (b * BOX_SIZE + slot) * BOX_MON, m));
    });
    boxes.w8(BOXES.extraWallpapers, state.wallpapersUnlocked);

    state.daycare.mons.forEach((d, i) => {
      if (!d || !this.exists(d.mon)) return;
      const at = PART.daycare + i * DAYCARE.stride;
      this.mon(g, at, d.mon);
      this.mail(g, at + DAYCARE.mail, d.mon.mail);
      g.w32(at + DAYCARE.steps, d.steps);
    });
    g.w32(PART.daycare + DAYCARE.offspring, state.daycare.offspring);
    g.w8(PART.daycare + DAYCARE.stepCounter, state.daycare.stepCounter);
    state.mailbox.forEach((m, i) => this.mail(g, PART.mailbox + i * MAIL_AT.size, m));
  }

  /** The original has this species; a mod's stays here. */
  private exists(m: Pokemon): boolean {
    if (this.species(m.species)) return true;
    this.leave('pokemon');
    return false;
  }

  /** The name the game gives a Pokémon nobody named: the species' or the Egg's. */
  private givenName(species: number, isEgg: boolean): string {
    const bank = this.reg.textBanks.get(`${this.ns}:TEXT_BANK_SPECIES_NAME` as Id);
    const text = bank && this.reg.texts.get(bank.messages[isEgg ? 494 : species]!)?.text;
    if (text === undefined) throw new Error('cart save: the pack has no species names');
    return text;
  }

  /** `party`: with what one in the party has beside. */
  mon(w: Writer, at: number, m: Pokemon, party = false): void {
    const species = this.species(m.species);
    const moves = m.moves.flatMap((id, i) => (this.own(id) ? [{ move: this.source(this.reg.moves, id), pp: m.pp[i]!, ppUps: m.ppUps[i]! }] : []));
    this.leave('moves', m.moves.length - moves.length);
    const ball = this.reg.items.get(m.ball)?.sourceIndex ?? 0;
    const { met, egg, game } = this.met(m);
    const raw: RawMon = {
      species, item: this.held(m), otId: m.otId, exp: m.exp, friendship: m.friendship, ability: m.ability && this.own(m.ability) ? this.source(this.reg.abilities, m.ability) : 0, markings: m.markings, language: m.language ?? ENGLISH,
      evs: sixOf(m.evs), condition: [m.condition.cool, m.condition.beauty, m.condition.cute, m.condition.smart, m.condition.tough, m.condition.sheen], pid: m.pid, moves, ivs: sixOf(m.ivs), isEgg: m.isEgg, nickname: m.nickname,
      fateful: m.fatefulEncounter ?? false, form: m.form, ribbons: m.ribbons, otName: m.otName, otFemale: m.otGender === 'female', met, egg, pokerus: m.pokerus, ball: this.item(m.ball) || 4, heartGoldBall: isHeartGoldBall(ball) ? ball : null,
    };
    if (!writeBoxMon(w, at, raw, { name: this.givenName(species, m.isEgg), gender: monGender(this.dex, m), game })) this.leave('names');
    if (party) {
      const mail = new Writer(new Uint8Array(MAIL_AT.size));
      this.mail(mail, 0, m.mail);
      writePartyPart(w, at, m.pid, { status: STATUS[m.status], level: m.level, capsuleId: m.capsule?.id ?? 0, hp: m.hp, stats: sixOf(m.stats), mail: mail.data, capsule: this.capsule(m.capsule?.seals ?? []) });
    }
    if (!m.cartridge) return;
    const open = openMon(w, at, party);
    putBack(open, m.cartridge, MON_REST);
    sealMon(w, at, open);
  }

  private held(m: Pokemon): number {
    const item = m.heldItem ? this.item(m.heldItem) : 0;
    if (m.heldItem && !item) this.leave('items');
    return item;
  }

  /** The Egg's place and the meeting place, by map label; an Egg not hatched has the first alone. A Pokémon met in Johto says that it comes from HeartGold, as one traded over does. */
  private met(m: Pokemon): Pick<RawMon, 'met' | 'egg'> & { game: number } {
    let game: number = PLATINUM;
    const place = (zone: Id | null, none: number): number => {
      if (!zone) return none;
      const label = this.reg.zones.get(zone)?.mapPopup?.label;
      if (!label || (!this.own(zone) && nsOf(zone) !== 'hgss')) {
        this.leave('metPlaces');
        return none;
      }
      if (!this.own(zone)) game = HEARTGOLD;
      return label;
    };
    const eggAt = (zone: Id | null): number => {
      const at = place(zone, PLACE.distantLand);
      return Number(Object.entries(EGG_GIVERS).find(([, name]) => this.reg.zones.get(`${this.ns}:${name}` as Id)?.mapPopup?.label === at)?.[0] ?? at);
    };
    if (m.isEgg) return { met: { place: 0, level: 0, date: null }, egg: { place: eggAt(m.met.zone), date: m.met.date }, game };
    const egg = m.met.egg ? { place: eggAt(m.met.egg.zone), date: m.met.egg.date } : null;
    return { met: { place: place(m.met.zone, m.otId === this.state.trainerId ? PLACE.mysteryZone : PLACE.linkTrade), level: m.met.level, date: m.met.date }, egg, game };
  }

  private capsule(seals: readonly BallSeal[]): Uint8Array {
    const out = new Uint8Array(SEAL_CASE.capsuleSize);
    seals.forEach((s, i) => out.set([s.seal, s.x, s.y], i * 3));
    return out;
  }

  mail(w: Writer, at: number, mail: Mail | undefined): void {
    writeNoMail(w, at, this.language);
    if (!mail) return;
    w.w32(at + MAIL_AT.writerId, mail.writer.id);
    w.w8(at + MAIL_AT.gender, mail.writer.gender === 'female' ? 1 : 0);
    w.w8(at + MAIL_AT.kind, this.record.mail!.findIndex((m) => m.item === mail.item));
    this.name(w, at + MAIL_AT.name, mail.writer.name, NAME_LENGTH);
    let forms = 0;
    mail.icons.forEach((icon, i) => {
      const { n, form } = this.mailIcon(icon);
      w.w16(at + MAIL_AT.icons + i * 2, n + ICON_BASE);
      forms |= form << (i * 5);
    });
    w.w16(at + MAIL_AT.forms, forms);
    mail.sentences.forEach((s, i) => {
      if (!s) return;
      const kind = EASY_CHAT_SENTENCE_BANKS.findIndex((bank) => this.reg.textBanks.get(`${this.ns}:${bank}` as Id)?.messages.includes(s.template));
      const id = this.reg.textBanks.get(`${this.ns}:${EASY_CHAT_SENTENCE_BANKS[kind]}` as Id)!.messages.indexOf(s.template);
      writeSentence(w, at + MAIL_AT.sentences + i * 8, kind, id, s.words.map((word) => this.word(word)));
    });
    putBack(w.part(at, MAIL_AT.size), mail.cartridge, MAIL_REST);
  }

  private word(text: Id): number {
    this.words ??= new Map(EASY_CHAT_BANKS.flatMap((bank) => this.reg.textBanks.get(`${this.ns}:${bank}` as Id)!.messages.map((m, i) => [m, easyChatWord(this.reg, bank, i)] as const)));
    return this.words.get(text)!;
  }

  /** The icon's member of the archive (its palette is left at the first: the records have the icons drawn), and the form Platinum keeps apart. */
  private mailIcon(icon: Mail['icons'][number]): { n: number; form: number } {
    const species = this.species(icon.species);
    if (icon.egg) return { n: species === 490 ? MANAPHY_EGG_ICON : EGG_ICON, form: 0 };
    const forms = FORM_ICONS.find((r) => r.species === species && icon.form >= r.form && icon.form <= r.form + r.last - r.first);
    if (!forms) return { n: species, form: 0 };
    return forms.own ? { n: species, form: icon.form } : { n: forms.first + icon.form - forms.form, form: 0 };
  }

  // ---------------------------------------------------------------- things

  private bag(): void {
    const { state, g } = this;
    for (const [pocket, list] of Object.entries(state.bag)) {
      const [at, slots] = POCKETS[pocket] ?? [0, 0];
      const known = list.filter((s) => this.item(s.item)).slice(0, slots);
      this.leave('items', list.length - known.length);
      known.forEach((s, i) => {
        g.w16(PART.bag + at + i * 4, this.item(s.item));
        g.w16(PART.bag + at + i * 4 + 2, s.count);
      });
    }
    if (state.registeredItem) g.w32(PART.bag + REGISTERED_ITEM, this.item(state.registeredItem));
  }

  private cases(): void {
    const { state, g } = this;
    state.poffins.forEach((p, i) => [p.type, ...p.flavors, p.smoothness].forEach((v, k) => g.w8(PART.poffins + i * POFFIN.size + k, v)));
    state.sealCase.capsules.slice(0, SEALS.capsules).forEach((seals, i) => g.put(PART.seals + i * SEAL_CASE.capsuleSize, this.capsule(seals)));
    state.sealCase.counts.forEach((n, i) => g.w8(PART.seals + SEAL_CASE.counts + i, n));
    const clips = g.part(PART.imageClips, CLIPS.backdrops + ACCESSORIES.backdrops);
    const add = (at: number, bits: number) => clips.w32(at, clips.u32(at) | bits);
    state.fashionCase.accessories.forEach((n, i) => {
      const own = i - ACCESSORIES.nonUnique;
      if (own < 0) add(CLIPS.accessories + (i >> 3) * 4, n << ((i & 7) * 4));
      else if (n) add(CLIPS.uniqueAccessories + (own >> 5) * 4, 1 << (own & 31));
    });
    state.fashionCase.backdrops.forEach((id, place) => clips.w8(CLIPS.backdrops + id, place));
    g.w32(PART.words + WORDS.tough, state.unlockedToughWords);
  }

  private misc(): void {
    const { state, g } = this;
    const berries = this.record.berries;
    state.berryPatches.forEach((patch, i) => {
      const p = g.part(PART.misc + MISC.berryPatches + i * MISC.patchSize, MISC.patchSize);
      const P = BERRY_PATCH;
      p.w8(P.berry, patch.berry ? berries!.berries.findIndex((b) => b.item === patch.berry) + 1 : 0);
      p.w8(P.stage, BERRY_STAGES.indexOf(patch.stage));
      p.w16(P.stageMinutes, patch.stageMinutes);
      p.w16(P.moistureMinutes, patch.moistureMinutes);
      p.w8(P.replants, patch.replants);
      p.w16(P.yield, patch.yield);
      p.w8(P.moisture, patch.moisture);
      p.w8(P.yieldRating, patch.yieldRating);
      p.w8(P.mulch, patch.mulch ? berries!.mulches.indexOf(patch.mulch) + 1 : 0);
      p.w8(P.growing, patch.growing ? 1 : 0);
    });
    if (state.tabletName) this.name(g, PART.misc + MISC.tablet, state.tabletName, TABLET_NAME_LENGTH);
  }

  private poketch(): void {
    const { state, g } = this;
    const p = state.poketch;
    const b = g.part(PART.poketch, POKETCH.size);
    const numbers = p.apps.map((id) => POKETCH_APPS.findIndex((name) => name && poketchAppId(this.ns, name) === id)).filter((n) => n >= 0);
    this.leave('mods', numbers.length < p.apps.length ? 1 : 0);
    for (const n of numbers) b.w8(POKETCH.apps + n, 1);
    b.w8(POKETCH.appCount, range(POKETCH.appSlots).filter((i) => b.u8(POKETCH.apps + i)).length);
    b.w8(POKETCH.app, Math.max(0, POKETCH_APPS.findIndex((name) => name && poketchAppId(this.ns, name) === p.current)));
    const pedometer = numbers.includes(POKETCH_APPS.indexOf('PEDOMETER'));
    b.w8(POKETCH.flags, (p.enabled ? 1 : 0) | (pedometer ? 2 : 0) | (p.dotArt ? 4 : 0) | (p.color << 3));
    b.w32(POKETCH.steps, p.steps);
    b.w16(POKETCH.alarm, (p.alarm.on ? 1 : 0) | (p.alarm.hour << 1) | (p.alarm.minute << 6));
    if (p.dotArt) b.put(POKETCH.dotArt, Uint8Array.from(p.dotArt.match(/../g)!, (v) => parseInt(v, 16)));
    b.w32(POKETCH.marks, p.calendar.marks);
    b.w8(POKETCH.month, p.calendar.month);
    p.markers.forEach((m, i) => {
      b.w8(POKETCH.markers + i * 2, m.x);
      b.w8(POKETCH.markers + 1 + i * 2, m.y);
    });
    p.history.filter((h) => this.species(h.species)).forEach((h, i) => {
      const species = this.species(h.species);
      b.w16(POKETCH.history + i * 8, species);
      if (FORM_ICONS.some((r) => r.species === species)) b.w16(POKETCH.history + 2 + i * 8, h.form);
      b.w32(POKETCH.history + 4 + i * 8, h.form);
    });
  }

  // ---------------------------------------------------------------- records

  private pokedex(): void {
    const { state, g } = this;
    const dex = state.pokedex;
    const b = g.part(PART.pokedex, POKEDEX.size);
    const set = (at: number, n: number) => b.w8(at + ((n - 1) >>> 3), b.u8(at + ((n - 1) >>> 3)) | (1 << ((n - 1) & 7)));
    for (const id of dex.seen) {
      const n = this.species(id);
      if (!n) continue;
      set(POKEDEX.seen, n);
      const looks = dex.forms[id] ?? [];
      const ratio = this.dex.species(id).genderRatio;
      const first: Gender = looks[0]?.gender ?? genderOf(ratio, 255);
      const second = looks.find((l) => l.gender !== first)?.gender ?? first;
      if (first === 'female') set(POKEDEX.gender, n);
      if (second === 'female') set(POKEDEX.secondGender, n);
      this.seenForms(b, n, [...new Set(looks.map((l) => l.form))]);
    }
    for (const id of dex.caught) if (this.species(id)) set(POKEDEX.caught, this.species(id));
    // The languages are not in the state (a file's own are put back): the Pokémon held say them, and one caught and gone was in the game's own.
    const language = (l: number) => 1 << DEX_LANGUAGES.findIndex((x) => x === l);
    for (const id of dex.caught) if (this.species(id)) b.w8(POKEDEX.languages + this.species(id), language(this.language));
    const held = [...state.party, ...state.boxes.flatMap((x) => x.slots), ...state.daycare.mons.map((d) => d?.mon)].filter((m) => m && !m.isEgg && this.species(m.species)) as Pokemon[];
    for (const m of held) b.w8(POKEDEX.languages + this.species(m.species), b.u8(POKEDEX.languages + this.species(m.species)) | language(m.language ?? ENGLISH));
    b.w32(POKEDEX.spinda, held.find((m) => this.species(m.species) === 327)?.pid ?? 0);
    b.w8(POKEDEX.formDetection, dex.formDetection ? 1 : 0);
    b.w8(POKEDEX.languageDetection, this.flag('FLAG_ENABLED_POKEDEX_LANGUAGE_DETECTION') ? 1 : 0);
    b.w8(POKEDEX.obtained, dex.obtained ? 1 : 0);
    b.w8(POKEDEX.national, dex.national ? 1 : 0);
  }

  private seenForms(b: Writer, species: number, forms: readonly number[]): void {
    const slots = SEEN_FORMS[species];
    if (!slots || !forms.length) return;
    const free = (1 << slots.bits) - 1;
    slots.at.forEach((at, part) => {
      let bits = 0n;
      range(slots.slots).forEach((i) => (bits |= BigInt(forms[part * slots.slots + i] ?? (slots.both ? forms[0]! : free)) << BigInt(i * slots.bits)));
      // The bits past the slots stay as a new game has them.
      const size = Math.ceil((slots.slots * slots.bits) / 8);
      const over = size * 8 - slots.slots * slots.bits;
      bits |= ((1n << BigInt(over)) - 1n) << BigInt(slots.slots * slots.bits);
      for (const i of range(size)) b.w8(at + i, Number((bits >> BigInt(i * 8)) & 0xffn));
    });
  }

  private records(): void {
    const { counts, score } = this.state.records;
    const open = new Writer(new Uint8Array(RECORDS.size));
    for (const [key, value] of [...Object.entries(counts), [GAME_RECORDS.trainerScore, score] as const]) {
      const id = Number(key);
      if (id < GAME_RECORDS.u32) open.w32(id * 4, value);
      else open.w16(GAME_RECORDS.u32 * 4 + (id - GAME_RECORDS.u32) * 2, value);
    }
    writeRecords(this.g, open.data);
  }

  /** Null: nobody entered it yet, and the game makes the block when someone does. */
  private hallOfFame(): Uint8Array | null {
    const { total } = this.state.hallOfFame;
    const entries = this.state.hallOfFame.entries.map((e) => ({ ...e, party: e.party.filter((m) => this.species(m.species)) })).filter((e) => e.party.length);
    if (!entries.length) return null;
    const b = new Writer(new Uint8Array(HALL_OF_FAME.size));
    // No holes: a total that says more than the entries there are would show some of nobody.
    const times = entries.length < Math.min(total, HALL_OF_FAME_ENTRIES) ? entries.length : total;
    const next = times % HALL_OF_FAME_ENTRIES;
    b.w32(FAME.next, next);
    b.w32(FAME.total, times);
    entries.forEach((entry, i) => {
      const e = b.part(((next - entries.length + i + HALL_OF_FAME_ENTRIES) % HALL_OF_FAME_ENTRIES) * FAME.entry, FAME.entry);
      entry.party.forEach((m, k) => this.fameMon(e.part(k * FAME.mon, FAME.mon), m));
      const [y, mo, d] = entry.date.split('-').map(Number) as [number, number, number];
      e.w16(FAME.year, y - 2000);
      e.w8(FAME.month, mo);
      e.w8(FAME.day, d);
    });
    return b.data;
  }

  private fameMon(w: Writer, m: HallOfFameMon): void {
    w.w16(FAME_MON.species, this.species(m.species));
    w.w8(FAME_MON.level, m.level);
    w.w8(FAME_MON.form, m.form);
    w.w32(FAME_MON.pid, m.pid);
    w.w32(FAME_MON.otId, m.otId);
    this.name(w, FAME_MON.nickname, m.nickname ?? this.givenName(this.species(m.species), false), NICKNAME_LENGTH);
    this.name(w, FAME_MON.otName, m.otName, NAME_LENGTH);
    m.moves.filter(this.own).forEach((move, i) => w.w16(FAME_MON.moves + i * 2, this.source(this.reg.moves, move)));
  }

  /** Each species' best streak in the Battle Hall. Null: none yet, and the game makes the block when someone first plays there. */
  private battleHall(): Uint8Array | null {
    const records = this.state.frontier?.hall?.records.map((r) => (Object.entries(r) as [Id, number][]).filter(([id]) => this.species(id))) ?? [];
    if (!records.some((r) => r.length)) return null;
    const key = 1;
    const b = new Writer(new Uint8Array(BATTLE_HALL.size));
    b.w32(0, key);
    records.forEach((r, type) => r.forEach(([id, streak]) => b.w16(4 + (type * BATTLE_HALL.species + this.species(id)) * 2, streak)));
    const misc = this.g.part(PART.misc, MISC.size);
    misc.w8(MISC.extra, misc.u8(MISC.extra) | 1);
    misc.w32(MISC.extraKeys + EXTRA_KEYS.now, key);
    misc.w32(MISC.extraKeys + EXTRA_KEYS.before, key);
    return b.data;
  }

  private journal(): void {
    const pages = this.state.journal.filter((p) => this.own(p.zone));
    this.leave('journal', this.state.journal.length - pages.length);
    pages.forEach((page, i) => {
      const e = this.g.part(PART.journal + i * JOURNAL.size, JOURNAL.size);
      const { year, month, weekday, day } = page.date;
      e.w32(0, year | (month << 7) | (weekday << 11) | (day << 14) | (this.zone(page.zone) << 19));
      page.events.forEach((v, k) => e.w32(JOURNAL.events + k * 4, v.type | (v.trainer << 6) | (v.value << 16)));
      const m = page.mon;
      if (m && this.species(m.species)) {
        e.w8(JOURNAL.mon, m.result === 'caught' ? 1 : 2);
        e.w8(JOURNAL.mon + 1, m.variant | (m.timeOfDay << 2) | (m.gender << 6));
        e.w16(JOURNAL.mon + 2, this.species(m.species));
      }
      if (page.trainer && this.own(page.trainer.trainer) && this.own(page.trainer.zone)) {
        e.w16(JOURNAL.trainer, 1 | (this.source(this.reg.trainers, page.trainer.trainer) << 1));
        e.w16(JOURNAL.trainer + 2, this.zone(page.trainer.zone));
      }
    });
  }

  // ---------------------------------------------------------------- systems

  private encounters(): void {
    const { state } = this;
    const b = this.g.part(PART.encounters, ENCOUNTERS.size);
    const e = state.encounters;
    if (e) {
      e.honeyTrees.forEach((t, i) => {
        const at = ENCOUNTERS.trees + i * 8;
        b.w32(at, t.minutes);
        [t.slot, t.table, t.group, t.shakes].forEach((v, k) => b.w8(at + 4 + k, v));
      });
      b.w8(ENCOUNTERS.lastTree, e.lastHoneyTree);
      b.w8(ENCOUNTERS.radarCharge, e.radarCharge);
      e.radarRecords.forEach((r, i) => {
        b.w16(ENCOUNTERS.radar + i * 4, r.species ? this.species(r.species) : 0);
        b.w16(ENCOUNTERS.radar + 2 + i * 4, r.count);
      });
      b.w8(ENCOUNTERS.swarms, e.swarms ? 1 : 0);
      e.trophyGarden.forEach((slot, i) => b.w16(ENCOUNTERS.trophy + i * 2, slot ?? 0xffff));
    }
    b.w8(ENCOUNTERS.repel, state.repel);
    b.w8(ENCOUNTERS.flute, state.flute ? FLUTES.indexOf(state.flute) : 0);
    const { slots, routes, current, previous } = state.roamers;
    slots.forEach((r, i) => {
      if (!r || !this.species(r.species)) return;
      const w = b.part(ENCOUNTERS.roamers + i * ROAMER.size, ROAMER.size);
      w.w32(ROAMER.zone, this.zone(`${this.ns}:${ROAMING_ROUTES[routes[i]!]}` as Id));
      w.w32(ROAMER.ivs, sixOf(r.ivs).reduce((word, v, k) => word | (v << (k * 5)), 0));
      w.w32(ROAMER.pid, r.pid);
      w.w16(ROAMER.species, this.species(r.species));
      w.w16(ROAMER.hp, r.hp);
      w.w8(ROAMER.level, r.level);
      w.w8(ROAMER.status, STATUS[r.status]);
      w.w8(ROAMER.active, 1);
    });
    routes.forEach((r, i) => b.w8(ENCOUNTERS.roamerRoutes + i, r));
    b.w32(ENCOUNTERS.routes, this.zone(current));
    b.w32(ENCOUNTERS.routes + 4, this.zone(previous));
  }

  private underground(): void {
    const u = this.state.underground;
    const b = this.g.part(PART.underground, UNDERGROUND.size);
    const U = UNDERGROUND;
    b.w32(U.seed, u ? u.seed : this.state.seed);
    if (!u) return;
    const bytes = (at: number, values: readonly number[]) => values.forEach((v, i) => b.w8(at + i, v));
    const tile = (at: number, i: number, t: { x: number; z: number }) => bytes(at + i * 3, tileOf(t.x, t.z));
    b.w8(U.dug, (u.respawn ? 1 : 0) | (u.mined ? 16 : 0));
    bytes(U.sphereTypes, u.spheres.map((s) => s.type));
    bytes(U.sphereSizes, u.spheres.map((s) => s.size));
    bytes(U.treasures, u.treasures);
    bytes(U.traps, u.traps);
    bytes(U.goodsBag, u.goods);
    bytes(U.goodsPc, u.goodsPc);
    u.buried.forEach((s, i) => {
      b.w8(U.buriedTypes + i, s.type);
      b.w8(U.buriedSizes + i, s.size);
      b.w8(U.buriedGrowth + i, s.growth);
      tile(U.buriedTiles, i, s);
    });
    u.spots.forEach((t, i) => tile(U.spots, i, t));
    u.spawnedTraps.forEach((t, i) => {
      if (!t) return;
      b.w8(U.spawnedTraps + i, t.trap);
      tile(U.spawnedTrapTiles, i, t);
    });
    u.placedTraps.forEach((t, i) => {
      b.w8(U.placedTraps + i, t.trap);
      tile(U.placedTrapTiles, i, t);
    });
    b.w32(U.plates, u.plates);
    b.w8(U.steps, u.steps);
    for (const key of Object.keys(DIG_RECORDS) as (keyof typeof DIG_RECORDS)[]) b.w32(U.records + DIG_RECORDS[key] * 4, u.records[key]);
    if (!u.base) return;
    const { entrance, goods, boulders } = u.base;
    b.w16(U.entranceX, entrance.x);
    b.w16(U.entranceZ, entrance.z);
    b.w8(U.entranceFacing, FACING.indexOf(entrance.dir));
    b.w8(U.active, 1);
    goods.forEach((good, i) => {
      if (!good) return;
      bytes(U.goods + i * 3, [good.x, good.z, good.good]);
      b.w8(U.goodSlots + i, good.slot + 1);
    });
    boulders.forEach((t, i) => t && bytes(U.boulders + i * 2, [t.x, t.z]));
  }

  private frontier(): void {
    const f = this.state.frontier;
    if (!f) return;
    const F = FRONTIER;
    const b = this.g.part(PART.frontier, F.size);
    const stats = (at: number, ...values: number[]) => values.forEach((v, i) => b.w16((at + i) * 2, v));
    const flags = (at: number, on: readonly boolean[]) => b.w8(at, on.reduce((bits, v, i) => bits | (v ? 1 << i : 0), 0));
    b.w16(F.tower, f.bp);
    b.w32(F.towerRng, f.towerRng ?? this.state.gameTime.dailyRandom ?? this.state.seed);
    b.w16(F.towerFlags, f.towerFlags);
    f.towerRooms.forEach((v, i) => b.w16(F.towerRooms + i * 2, v));
    f.towerStreaks.forEach((s, i) => stats(i * 2, s.record, s.latest));
    if (f.factory) {
      flags(F.factoryActive, f.factory.active);
      f.factory.streaks.forEach((s, i) => i % 4 < 3 && stats(F.factory + (i % 4) * 8 + (i >> 2) * 4, s.record, s.latest, s.recordTrades, s.latestTrades));
    }
    if (f.hall) {
      flags(F.hallActive, f.hall.active);
      f.hall.streaks.forEach((s, t) => stats(F.hall + t * F.hallStride, s.current, s.latest, s.species ? this.species(s.species) : 0));
      f.hall.ranks.forEach((ranks, t) => range(9).forEach((k) => stats(F.hall + 3 + t * F.hallStride + k, ranks[k * 2]! | (ranks[k * 2 + 1]! << 4))));
    }
    if (f.castle) {
      flags(F.castleActive, f.castle.active);
      b.w8(F.castleIntro, f.castle.heardIntro ? 1 : 0);
      f.castle.streaks.forEach((s, t) => stats(F.castle + t * F.castleStride, s.record, s.latest, s.cp, s.spentCp, s.recordCp, ...f.castle!.ranks[t]!));
    }
    if (f.arcade) {
      flags(F.arcadeActive, f.arcade.active);
      f.arcade.streaks.forEach((s, t) => stats(F.arcade + t * 2, s.record, s.latest));
    }
  }

  // ---------------------------------------------------------------- the field

  private location(at: number, to: { zone: Id; x: number; z: number; facing: (typeof FACING)[number] }): void {
    const f = PART.field + at;
    this.g.w32(f + LOCATION.zone, this.zone(to.zone));
    this.g.w32(f + LOCATION.warp, -1);
    this.g.w32(f + LOCATION.x, to.x);
    this.g.w32(f + LOCATION.z, to.z);
    this.g.w32(f + LOCATION.facing, FACING.indexOf(to.facing));
  }

  /**
   * Where the game goes on: always by the original's own way of putting a player at a place (its load after the Hall of
   * Fame), which builds the map's people anew. The objects' script numbers, which a save of them needs, are not in our
   * records.
   */
  private field(): Id {
    const { state, g } = this;
    const f = PART.field;
    const spawns = this.record.flyDestinations;
    if (!spawns?.length) throw new Error('cart save: the pack has no fly destinations');
    const blackOut = state.blackOut && this.own(state.blackOut) ? this.reg.zones.get(state.blackOut)?.blackOut?.spawn : undefined;
    const spawn = blackOut ?? 1;
    const center = { ...(spawns[spawn - 1] ?? spawns[0]!), facing: 'down' as const };
    const here = this.goesOn();
    if (!here) {
      this.leave('center');
      if (state.hasPartner) {
        this.setFlag(this.source(this.reg.flags, `${this.ns}:FLAG_HAS_PARTNER` as Id), false);
        g.w16(PART.varsFlags + VAR_PARTNER * 2, 0);
      }
    }
    const at = here ?? center;
    this.location(FIELD.at, at);
    this.location(FIELD.entrance, at);
    this.location(FIELD.special, at);
    this.location(FIELD.exit, state.escapeLocation && this.own(state.escapeLocation.zone) ? state.escapeLocation : center);
    g.w32(f + FIELD.previous, this.zone(state.previousZone));
    g.w32(f + FIELD.previous + LOCATION.warp, -1);
    const zone = this.reg.zones.get(at.zone)!;
    g.w16(f + FIELD.weather, this.source(this.reg.weathers, zone.weather));
    g.w16(f + FIELD.camera, this.source(this.reg.cameras, zone.camera));
    g.w16(f + FIELD.blackOut, spawn);
    const { cells, current } = state.mapHistory;
    const h = f + FIELD.history;
    g.w32(h + HISTORY.next, cells.length % 6);
    g.w8(h + HISTORY.x, current.x);
    g.w8(h + HISTORY.z, current.z);
    // A cell's facing is what a warp leaves: the direction is not kept here.
    cells.forEach((c, i) => [c.x, c.z, 0xff, 1].forEach((v, k) => g.w8(h + HISTORY.cells + i * 4 + k, v)));
    g.w16(f + FIELD.cyclingGear, state.cyclingGear);
    g.w16(f + FIELD.runningShoes, state.runningShoes ? 1 : 0);
    g.w16(f + FIELD.poisonSteps, state.poisonSteps);
    g.w16(f + FIELD.safariSteps, state.safari?.steps ?? 0);
    g.w16(f + FIELD.safariBalls, state.safari?.balls ?? 0);
    g.w8(SAFARI_CAUGHT, state.safari?.caught ?? 0);
    this.setFlag(this.source(this.reg.flags, `${this.ns}:FLAG_COMMUNICATION_CLUB_ACCESSIBLE` as Id), true);
    if (state.mapFeatures?.kind === 'great-marsh') {
      g.w32(PART.misc + MISC.mapFeatures, FEATURES.greatMarsh);
      g.w16(PART.misc + MISC.mapFeatures + 4, state.mapFeatures.tram);
    }
    return at.zone;
  }

  /** The tile to go on at, null for the Pokémon Center: the player's own where Platinum's map, built anew around them, leaves them free. */
  private goesOn(): { zone: Id; x: number; z: number; facing: (typeof FACING)[number] } | null {
    const { state, reg } = this;
    if (this.flag('FLAG_COMMUNICATION_CLUB_ACCESSIBLE')) {
      const to = state.specialLocation;
      return to && to.warp === -1 && this.own(to.zone) && standable(reg, to) ? to : null;
    }
    const at = state.player;
    if (!this.own(at.zone) || !standable(reg, at)) return null;
    const zone = reg.zones.get(at.zone)!;
    if (state.playerState === 'surf' || state.hasPartner || state.follower || state.platformLift || this.flag('FLAG_ON_CYCLING_ROAD')) return null;
    // A puzzle stands at its start again, and a lift goes where the special location says, which this uses.
    if (state.mapFeatures && !['great-marsh', 'villa'].includes(state.mapFeatures.kind)) return null;
    if (zone.events.warps.some((w) => w.toZone === 'dynamic')) return null;
    if (this.movedBoulder(zone)) return null;
    // The game takes the floor nearest height 0 at an arrival: on a bridge, or under one, that may be the other.
    const grid = new MapGrid(reg, reg.matrices.get(zone.matrix)!);
    if (grid.blocked(at.x, at.z) || grid.terrainHeight(at.x * 16 + 8, at.z * 16 + 8, 0) !== at.y) return null;
    return at;
  }

  private movedBoulder(zone: Zone): boolean {
    return this.state.objects.some((o) => {
      const event = o.zone === zone.id ? zone.events.objects.find((e) => e.localId === o.localId && e.cloneOf === o.cloneOf) : undefined;
      return event?.sprite === `${this.ns}:OBJ_EVENT_GFX_STRENGTH_BOULDER` && (event.x !== o.x || event.z !== o.z);
    });
  }

  // ---------------------------------------------------------------- what stays here

  private leftovers(): void {
    const { state } = this;
    const set = [...Object.keys(state.flags).filter((id) => state.flags[id as Id]), ...Object.keys(state.vars).filter((id) => state.vars[id as Id]), ...Object.keys(state.names.extra ?? {})] as Id[];
    const foreign = set.filter((id) => !this.own(id)).map((id) => nsOf(id));
    const johto = (ns: string) => ns === 'hgss' || ns === 'johto';
    if (foreign.some(johto) || state.leagues || state.badges.some((b) => !this.own(b)) || state.pokegear || state.apricorns) this.leave('johto');
    if (foreign.some((ns) => !johto(ns)) || state.modsOff?.length) this.leave('mods', this.counts.has('mods') ? 0 : 1);
    this.leave('wonderCards', (state.mysteryGift?.cards.filter((c) => c).length ?? 0) + (state.mysteryGift?.deliveries.filter((d) => d).length ?? 0));
    this.leave('photos', [...state.contestPhotos, ...state.dressUpPhotos].filter((p) => p).length);
    if ([...state.tv.interviews, ...state.tv.sightings, ...state.tv.records].some((r) => r)) this.leave('tv');
    if (state.cheats?.on) this.leave('cheats');
    this.leave('start');
  }
}
