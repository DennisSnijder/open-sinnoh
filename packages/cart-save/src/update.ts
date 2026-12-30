/**
 * A cartridge file taken into the save it came from (docs/research/cartridge-save.md, "Back again"). `now`, the save here,
 * is written as a file and read back; where the player's file still says what that one says, the save here is right, with all
 * it has that a file cannot hold (Johto, mods, Wonder Cards, photos, the very room a Pokémon was met in). Where the file
 * says something else, it was played on or edited, and the file is right.
 */
import { baseNs, giveItem, PLATINUM_BADGES, type GameState, type Registries, type SeenForm } from '@opensinnoh/contracts';
import { jsonEqual, nsOf, PARTY_SIZE, type Id, type Pokemon } from '@opensinnoh/core';
import { CartExportError, exportCartSave, platinumSpecies, type Left } from './export.ts';
import { importCartSave } from './map.ts';

/**
 * Why a file can only take a save's place: `other` another trainer's; `older` with less play time, or without a badge or
 * the Hall of Fame the save has, so what happened in Johto since would not fit it; `busy` the save stands in the middle of
 * a Battle Frontier challenge or walks with a partner in Johto; `party` nobody of its party exists in Platinum.
 */
export type CartUpdateRefusal = 'other' | 'older' | 'busy' | 'party';
export interface CartUpdate {
  state: GameState;
  /** What the save here keeps that no file could have said, as the export lists it. */
  kept: Left[];
  /** Pokémon and items of the save here that found no room beside the file's. */
  noRoom: number;
}

/** Where the player is, kept as it is when nothing was played since; taken from the file otherwise. */
const PLACE = ['player', 'objects', 'hasPartner', 'follower', 'partyFollower', 'playerState', 'mapFeatures', 'platformLift', 'specialLocation', 'weather', 'previousZone', 'blackOut', 'escapeLocation', 'flags', 'vars'] as const;
const PLAYED = ['player', 'specialLocation', 'flags', 'vars', 'playTime'] as const;
const seconds = ({ playTime: t }: GameState) => t.hours * 3600 + t.minutes * 60 + t.seconds;

/** `cart` is the file as `importCartSave` read it into `base`, a new game's state on the same records. */
export function updateFromCart(now: GameState, cart: GameState, registries: Registries, base: GameState): CartUpdate | CartUpdateRefusal {
  if (now.trainerId !== cart.trainerId) return 'other';
  let was: GameState;
  try {
    was = importCartSave(exportCartSave(now, registries).file, registries, base).state;
  } catch (e) {
    if (e instanceof CartExportError && e.code !== 'game') return e.code === 'party' ? 'party' : 'busy';
    throw e;
  }
  if (was.names.player !== cart.names.player) return 'other';
  if (seconds(cart) < seconds(now) || cart.hallOfFame.total < was.hallOfFame.total || PLATINUM_BADGES.some((b) => now.badges.includes(b) && !cart.badges.includes(b))) return 'older';
  const own = (id: Id) => nsOf(id) === baseNs(registries);
  const played = PLAYED.some((k) => !same(cart[k], was[k]));
  if (played && now.hasPartner && !own(now.player.zone)) return 'busy';
  return new Merge(now, cart, was, registries, played).run();
}

const same = (a: unknown, b: unknown): boolean => a === b || (a !== undefined && b !== undefined && jsonEqual(a, b));

/** The mine-or-theirs rule for each field of a record: `now`'s where the file still says what it said of it. */
function fields<T extends object>(now: T, cart: T, was: T): T {
  const out = { ...cart };
  for (const k of new Set([...Object.keys(now), ...Object.keys(cart), ...Object.keys(was)]) as Set<keyof T>) {
    if (!same(cart[k], was[k])) continue;
    if (now[k] === undefined) delete out[k];
    else out[k] = now[k];
  }
  return out;
}

interface Held {
  now: Pokemon;
  was: Pokemon;
  used: boolean;
}

class Merge {
  private noRoom = 0;
  private readonly own;
  /** The items no Pokémon of the file has a hand free for. */
  private readonly homeless: Id[] = [];

  constructor(
    private readonly now: GameState,
    private readonly cart: GameState,
    private readonly was: GameState,
    private readonly reg: Registries,
    private readonly played: boolean,
  ) {
    const ns = baseNs(reg);
    this.own = (id: Id) => nsOf(id) === ns;
  }

  run(): CartUpdate {
    const { now, cart, was, own } = this;
    const state = structuredClone(fields(now, cart, was));
    const place = this.played ? cart : now;
    for (const k of PLACE) {
      if (place[k] === undefined) delete state[k];
      else Object.assign(state, { [k]: structuredClone(place[k]) });
    }
    if (this.played) {
      state.flags = { ...foreign(now.flags, own), ...state.flags };
      state.vars = { ...foreign(now.vars, own), ...state.vars };
    }
    state.names = { ...cart.names, ...(now.names.extra ? { extra: now.names.extra } : {}) };
    state.options = fields(now.options, cart.options, was.options);
    state.badges = merged(now.badges, cart.badges, own);
    if (now.badgePolish) state.badgePolish = { ...foreign(now.badgePolish, own), ...fields(now.badgePolish, cart.badgePolish ?? {}, was.badgePolish ?? {}) };
    this.pokedex(state);
    this.pokemon(state);
    this.bag(state);
    if (now.roamers.johto) state.roamers.johto = structuredClone(now.roamers.johto);
    if (now.mysteryGift) state.mysteryGift = { ...structuredClone(now.mysteryGift), unlocked: now.mysteryGift.unlocked || (cart.mysteryGift?.unlocked ?? false) };
    if (state.frontier?.hall && now.frontier?.hall) state.frontier.hall.records = state.frontier.hall.records.map((r, type) => ({ ...foreign(now.frontier!.hall!.records[type] ?? {}, own), ...r }));
    this.poketch(state);
    const kept = exportCartSave(state, this.reg).left.filter((l) => l.code !== 'center' && l.code !== 'start');
    return { state, kept, noRoom: this.noRoom };
  }

  /** What was seen and caught is the file's; the order, and which of the forms and genders came first, ours. */
  private pokedex(state: GameState): void {
    const { now, cart, was, own } = this;
    const dex = state.pokedex;
    dex.seen = merged(now.pokedex.seen, cart.pokedex.seen, own);
    dex.caught = merged(now.pokedex.caught, cart.pokedex.caught, own);
    dex.forms = {};
    for (const id of dex.seen) {
      const [ours, theirs] = [now.pokedex.forms[id], cart.pokedex.forms[id]];
      const looks = !own(id) || same(theirs, was.pokedex.forms[id]) ? ours : bothLooks(ours ?? [], theirs ?? []);
      if (looks?.length) dex.forms[id] = structuredClone(looks);
    }
  }

  private poketch(state: GameState): void {
    const { now, own } = this;
    const p = state.poketch;
    p.apps = merged(now.poketch.apps, p.apps, own);
    if (now.poketch.appState) p.appState = structuredClone(now.poketch.appState);
    if (now.poketch.appsOff) p.appsOff = { ...now.poketch.appsOff };
  }

  // ---------------------------------------------------------------- Pokémon

  private pokemon(state: GameState): void {
    const { now, cart, was, reg } = this;
    const exists = (m: Pokemon) => platinumSpecies(reg, m.species) > 0;
    const read = everyone(was);
    const held: Held[] = everyone(now).filter(exists).map((m, i) => ({ now: m, was: read[i]!, used: false }));
    const take = (m: Pokemon) => this.mon(m, held);
    state.party = cart.party.map(take);
    state.boxes = cart.boxes.map((box, b) => ({ ...fields(now.boxes[b]!, box, was.boxes[b]!), slots: box.slots.map((m) => m && take(m)) }));
    state.daycare = { ...fields(now.daycare, cart.daycare, was.daycare), mons: cart.daycare.mons.map((d) => d && { ...d, mon: take(d.mon) }) };
    for (const h of held) if (!h.used && h.now.heldItem && !h.was.heldItem) this.homeless.push(h.now.heldItem);

    // A mod's Pokémon, which the file never had, go back where they were, or where there is room.
    const store = (m: Pokemon, b = 0, slot = 0) => {
      const at = state.boxes[b]!.slots[slot] === null ? { box: state.boxes[b]!, slot } : state.boxes.map((box) => ({ box, slot: box.slots.indexOf(null) })).find((x) => x.slot >= 0);
      if (at) at.box.slots[at.slot] = structuredClone(m);
      else this.noRoom++;
    };
    now.party.forEach((m) => {
      if (exists(m)) return;
      if (state.party.length < PARTY_SIZE) state.party.push(structuredClone(m));
      else store(m);
    });
    now.boxes.forEach((box, b) => box.slots.forEach((m, slot) => m && !exists(m) && store(m, b, slot)));
    now.daycare.mons.forEach((d, i) => {
      if (!d || exists(d.mon)) return;
      if (state.daycare.mons[i]) store(d.mon);
      else state.daycare.mons[i] = structuredClone(d);
    });
  }

  /** The Pokémon of the file with what ours has beside: told by its personality and first trainer, each once. */
  private mon(m: Pokemon, held: Held[]): Pokemon {
    const h = held.find((x) => !x.used && x.now.pid === m.pid && x.now.otId === m.otId);
    if (!h) return m;
    h.used = true;
    const out = structuredClone(fields(h.now, m, h.was));
    if (h.now.heldItem && !h.was.heldItem && m.heldItem) this.homeless.push(h.now.heldItem);
    // Hatched since: the place the Egg came from is still ours.
    if (h.was.isEgg && m.met.egg && same(m.met.egg, { zone: h.was.met.zone, date: h.was.met.date })) out.met.egg!.zone = h.now.met.zone;
    // The three lists go together; a mod's move is still there when the others were not changed.
    const ours = same(m.moves, h.was.moves);
    out.moves = [...(ours ? h.now.moves : m.moves)];
    const of = (list: 'pp' | 'ppUps') => out.moves.map((move, i) => (m.moves.includes(move) ? m[list][m.moves.indexOf(move)]! : h.now[list][i]!));
    out.pp = of('pp');
    out.ppUps = of('ppUps');
    return out;
  }

  // ---------------------------------------------------------------- the Bag

  private bag(state: GameState): void {
    const { now, cart, was, own } = this;
    const give = (item: Id, count: number) => {
      if (!giveItem(state, this.reg, item, count)) this.noRoom++;
    };
    state.bag = structuredClone(cart.bag);
    for (const [pocket, slots] of Object.entries(now.bag)) {
      if (same(cart.bag[pocket], was.bag[pocket])) state.bag[pocket] = structuredClone(slots);
      else for (const s of slots) if (!own(s.item)) give(s.item, s.count);
    }
    for (const item of this.homeless) give(item, 1);
  }
}

const everyone = (s: GameState): Pokemon[] => [...s.party, ...s.boxes.flatMap((b) => b.slots), ...s.daycare.mons.map((d) => d?.mon)].filter((m) => !!m) as Pokemon[];
const foreign = <T>(of: Record<Id, T>, own: (id: Id) => boolean): Record<Id, T> => Object.fromEntries((Object.entries(of) as [Id, T][]).filter(([id]) => !own(id)));
/** The file's ids in our order, its new ones after, and ours that it cannot name. */
const merged = (now: readonly Id[], cart: readonly Id[], own: (id: Id) => boolean): Id[] => [...now.filter((id) => !own(id) || cart.includes(id)), ...cart.filter((id) => !now.includes(id))];
const bothLooks = (ours: readonly SeenForm[], theirs: readonly SeenForm[]): SeenForm[] => {
  const kept = ours.filter((l) => theirs.some((t) => t.form === l.form));
  return [...kept, ...theirs.filter((t) => !kept.some((l) => l.form === t.form && l.gender === t.gender))];
};
