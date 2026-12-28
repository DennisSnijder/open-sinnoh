/**
 * PC storage (decomp pc_boxes.c, applications/pc_boxes): withdraw, deposit, move Pokémon between boxes
 * and the party, held items, box names and wallpapers. Headless: the storage menu model calls these. The
 * party never has gaps (a Pokémon leaving it closes the gap, as Party_RemovePokemonBySlotIndex does).
 */
import { PARTY_SIZE, recalc, type Id, type Pokemon } from '@opensinnoh/core';
import { BOX_SIZE, DEFAULT_WALLPAPERS, EXTRA_WALLPAPERS, dexOf, giveItem, takeItem, type GameState, type Registries } from '@opensinnoh/contracts';
import { boxHeldItemChanged, setShayminForm, SHAYMIN_SKY, isSpecies, SPECIES } from './forms.ts';
import { isMail } from './mail.ts';

/** Decomp BoxPokemon_SetShayminForm(…, SHAYMIN_FORM_LAND) on every store into a box. */
function storedInBox(registries: Registries, mon: Pokemon): void {
  if (mon.form === SHAYMIN_SKY && isSpecies(registries, mon, SPECIES.shaymin)) setShayminForm(registries, mon, 0);
}

/** Decomp Pokemon_FromBoxPokemon: a boxed Pokémon has no HP or status, so it joins the party with full HP, none, and stats of its level and EVs. */
function outOfBox(registries: Registries, mon: Pokemon): Pokemon {
  mon.status = 'none';
  mon.hp = 0;
  mon.stats.hp = 0;
  recalc(dexOf(registries), mon);
  return mon;
}

/** A boxed Pokémon as the PC's screens show it: what it would be on being taken out. The one in the box stays as it is. */
export const takenOut = (registries: Registries, mon: Pokemon): Pokemon => outOfBox(registries, { ...mon, stats: { ...mon.stats } });

export type MonPlace = { area: 'box'; box: number; slot: number } | { area: 'party'; slot: number };

/** Decomp PCBoxes name length (the naming screen's box limit). */
export const BOX_NAME_MAX = 8;

export function monAt(state: GameState, at: MonPlace): Pokemon | null {
  if (at.area === 'party') return state.party[at.slot] ?? null;
  const box = state.boxes[at.box];
  if (!box || at.slot < 0 || at.slot >= BOX_SIZE) throw new Error(`storage: no box slot ${at.box}/${at.slot}`);
  return box.slots[at.slot] ?? null;
}

/** Puts `mon` at `at`; into a box, a Sky Forme Shaymin turns back to Land (decomp PCBoxes_TryStoreBoxMonAt); into the party it always comes from a box. */
function setAt(state: GameState, registries: Registries, at: MonPlace, mon: Pokemon | null): void {
  if (at.area === 'box') {
    if (mon) storedInBox(registries, mon);
    state.boxes[at.box]!.slots[at.slot] = mon;
    return;
  }
  if (mon) {
    outOfBox(registries, mon);
    if (at.slot < state.party.length) state.party[at.slot] = mon;
    else if (state.party.length < PARTY_SIZE) state.party.push(mon);
    else throw new Error('storage: the party is full');
  } else state.party.splice(at.slot, 1);
}

/** Pokémon in a box. */
export function boxCount(state: GameState, box: number): number {
  return state.boxes[box]!.slots.filter((m) => m).length;
}

/** Decomp PCBoxes_FirstEmptySlot in one box, or -1. */
export function firstFreeSlot(state: GameState, box: number): number {
  return state.boxes[box]!.slots.findIndex((m) => !m);
}

/** A Pokémon that can battle (not an egg, not fainted). */
const canBattle = (m: Pokemon) => !m.isEgg && m.hp > 0;

/**
 * Decomp BoxApp "That's your last Pokémon!": a party Pokémon may leave only if another party member can
 * still battle.
 */
export function isLastBattler(state: GameState, partySlot: number): boolean {
  return !state.party.some((m, i) => i !== partySlot && canBattle(m));
}

/** `mail` and `capsule`: a party Pokémon holding Mail or with a Ball Capsule cannot go into a box (BoxAppMan_IsPreviewedMonHoldingMailOrHasBallCapsule). */
export type StorageRefusal = 'party-full' | 'box-full' | 'last-mon' | 'mail' | 'capsule';

/** Decomp BoxAppMan_IsPreviewedMonHoldingMailOrHasBallCapsule: what keeps a party Pokémon out of the boxes. */
function boxRefusal(registries: Registries, mon: Pokemon): 'mail' | 'capsule' | null {
  if (isMail(registries, mon.heldItem)) return 'mail';
  return mon.capsule ? 'capsule' : null;
}

/** WITHDRAW: the box Pokémon joins the end of the party. */
export function withdraw(state: GameState, registries: Registries, box: number, slot: number): StorageRefusal | null {
  const mon = monAt(state, { area: 'box', box, slot });
  if (!mon) throw new Error(`storage: box ${box} slot ${slot} is empty`);
  if (state.party.length >= PARTY_SIZE) return 'party-full';
  state.boxes[box]!.slots[slot] = null;
  state.party.push(outOfBox(registries, mon));
  return null;
}

/** Decomp STORE_MON_CHECK_CAN_STORE_MON (before the box is chosen): the last Pokémon able to battle, then Mail, then a Ball Capsule. */
export function depositRefusal(state: GameState, registries: Registries, partySlot: number): 'last-mon' | 'mail' | 'capsule' | null {
  const mon = state.party[partySlot];
  if (!mon) throw new Error(`storage: no Pokémon in party slot ${partySlot}`);
  if (isLastBattler(state, partySlot)) return 'last-mon';
  return boxRefusal(registries, mon);
}

/** DEPOSIT: the party Pokémon goes to the first free slot of `box` (a Sky Forme Shaymin as Land, decomp PCBoxes_TryStoreBoxMonInBox). */
export function deposit(state: GameState, registries: Registries, partySlot: number, box: number): StorageRefusal | null {
  const mon = state.party[partySlot];
  if (!mon) throw new Error(`storage: no Pokémon in party slot ${partySlot}`);
  const refusal = depositRefusal(state, registries, partySlot);
  if (refusal) return refusal;
  const free = firstFreeSlot(state, box);
  if (free < 0) return 'box-full';
  storedInBox(registries, mon);
  state.boxes[box]!.slots[free] = mon;
  state.party.splice(partySlot, 1);
  return null;
}

/**
 * MOVE (decomp box move mode): picks `from` up and puts it at `to`, swapping with what is there. A party slot past the
 * end is the party's end: the others close up (decomp BoxAppMan_PutDownCursorMon, Party_AddPokemon). Refused when the
 * party would be left without a Pokémon able to battle, whichever side the swap starts from (decomp
 * BoxAppMan_CheckLastAliveMonReason: an Egg in hand over the last one).
 */
export function moveMon(state: GameState, registries: Registries, from: MonPlace, to: MonPlace): StorageRefusal | null {
  const mon = monAt(state, from);
  if (!mon) throw new Error(`storage: nothing to move at ${JSON.stringify(from)}`);
  const other = to.area === 'party' && to.slot >= state.party.length ? null : monAt(state, to);
  if (from.area === 'party' && to.area === 'party') {
    if (other) [state.party[from.slot], state.party[to.slot]] = [other, mon];
    else state.party.push(...state.party.splice(from.slot, 1));
    return null;
  }
  if (from.area !== to.area) {
    // Between the party and a box: who leaves the party (if anyone), and who joins it.
    const [leaves, joins, slot] = from.area === 'party' ? [mon, other, from.slot] : [other, mon, to.slot];
    if (!leaves) {
      if (state.party.length >= PARTY_SIZE) return 'party-full';
    } else {
      const kept = boxRefusal(registries, leaves);
      if (kept) return kept;
      // Out of a box a Pokémon has full HP.
      if (!(joins && !joins.isEgg) && !state.party.some((m, i) => i !== slot && canBattle(m))) return 'last-mon';
    }
  }
  if (from.area === 'party' && !other) {
    setAt(state, registries, to, mon);
    setAt(state, registries, from, null);
    return null;
  }
  setAt(state, registries, from, other);
  setAt(state, registries, to, mon);
  return null;
}

/** Several Pokémon of a box to as many slots of a box (decomp BoxAppMan_PutDownSelectedMons); false, and nothing moves, when one is taken. */
export function moveGroup(state: GameState, from: { box: number; slots: number[] }, to: { box: number; slots: number[] }): boolean {
  const source = state.boxes[from.box]!.slots;
  const target = state.boxes[to.box]!.slots;
  if (to.slots.some((slot) => target[slot] && !(from.box === to.box && from.slots.includes(slot)))) return false;
  const mons = from.slots.map((slot) => source[slot]!);
  for (const slot of from.slots) source[slot] = null;
  to.slots.forEach((slot, i) => (target[slot] = mons[i]!));
  return true;
}

/**
 * Why RELEASE is refused (decomp BoxAppMan_CheckReleaseMonValid, in its order): an Egg, a Pokémon holding
 * Mail (decomp Item_IsMail: the mail pocket's items), the party's last Pokémon able to battle
 * (BoxAppMan_OnLastAliveMon), and one with a Ball Capsule.
 */
export type ReleaseRefusal = 'egg' | 'mail' | 'capsule' | 'last-mon';

export function releaseRefusal(state: GameState, registries: Registries, at: MonPlace): ReleaseRefusal | null {
  const mon = monAt(state, at);
  if (!mon) throw new Error(`storage: nothing to release at ${JSON.stringify(at)}`);
  if (mon.isEgg) return 'egg';
  if (isMail(registries, mon.heldItem)) return 'mail';
  if (mon.capsule) return 'capsule';
  if (at.area === 'party' && canBattle(mon) && isLastBattler(state, at.slot)) return 'last-mon';
  return null;
}

/** Decomp sReleaseBlockingMoves: field moves the player must keep at least one Pokémon for. */
const RELEASE_BLOCKING_MOVES = ['MOVE_SURF', 'MOVE_ROCK_CLIMB', 'MOVE_WATERFALL'];
const knows = (m: Pokemon, move: string) => !m.isEgg && m.moves.some((id) => id.slice(id.indexOf(':') + 1) === move);

/**
 * Decomp BoxAppMan_CheckShouldMonReturn / CheckLastMonWithReleaseBlockingMove: a Pokémon the player tries to
 * release "comes back" when it is the only one (in every box and the party, itself included) that knows
 * Surf, Rock Climb or Waterfall. Eggs know no moves here.
 */
export function releaseReturns(state: GameState, at: MonPlace): boolean {
  const mon = monAt(state, at);
  if (!mon) throw new Error(`storage: nothing to release at ${JSON.stringify(at)}`);
  const all = [...state.boxes.flatMap((b) => b.slots), ...state.party].filter((m): m is Pokemon => m !== null);
  return RELEASE_BLOCKING_MOVES.some((move) => knows(mon, move) && all.filter((m) => knows(m, move)).length === 1);
}

/** RELEASE: the Pokémon leaves for good (a party slot closes up). Check `releaseRefusal` and `releaseReturns` first. */
export function releaseMon(state: GameState, at: MonPlace): void {
  if (!monAt(state, at)) throw new Error(`storage: nothing to release at ${JSON.stringify(at)}`);
  if (at.area === 'box') state.boxes[at.box]!.slots[at.slot] = null;
  else state.party.splice(at.slot, 1);
}

/** MARK: the box markings (decomp MON_DATA_MARKINGS), six bits: circle, triangle, square, heart, star, diamond. */
export function setMarkings(state: GameState, at: MonPlace, markings: number): void {
  const mon = monAt(state, at);
  if (!mon) throw new Error(`storage: nothing to mark at ${JSON.stringify(at)}`);
  if (!Number.isInteger(markings) || markings < 0 || markings > 0x3f) throw new Error(`storage: markings ${markings} are not six bits`);
  mon.markings = markings;
}

/** MOVE ITEMS: takes a Pokémon's held item into the hand (returns it), or null when it holds none; Arceus and Giratina follow (forms.ts). Written Mail stays on. */
export function takeItemFrom(state: GameState, registries: Registries, at: MonPlace): Id | null {
  const mon = monAt(state, at);
  if (!mon) throw new Error(`storage: no Pokémon at ${JSON.stringify(at)}`);
  const held = mon.heldItem;
  if (mon.mail) throw new Error('storage: Mail cannot be taken');
  mon.heldItem = null;
  boxHeldItemChanged(registries, mon);
  return held;
}

/** MOVE ITEMS: gives the item in hand to a Pokémon; returns the item it held (now in hand), or null; Arceus and Giratina follow (forms.ts). */
export function giveItemTo(state: GameState, registries: Registries, at: MonPlace, item: Id): Id | null {
  const mon = monAt(state, at);
  if (!mon || mon.isEgg) throw new Error(`storage: cannot give an item at ${JSON.stringify(at)}`);
  const held = mon.heldItem;
  if (mon.mail) throw new Error('storage: Mail cannot be taken');
  mon.heldItem = item;
  boxHeldItemChanged(registries, mon);
  return held;
}

/** Decomp BoxAppMan_GiveItemFromBagAction: one of the bag's items to a Pokémon that holds none. */
export function giveFromBag(state: GameState, registries: Registries, at: MonPlace, item: Id): void {
  if (!takeItem(state, item, 1)) throw new Error(`storage: the bag has no ${item}`);
  if (giveItemTo(state, registries, at, item) !== null) throw new Error(`storage: ${JSON.stringify(at)} already holds an item`);
}

/** MOVE ITEMS: puts the item in hand into the bag; false when the bag has no room. */
export function stowItem(state: GameState, registries: Registries, item: Id): boolean {
  return giveItem(state, registries, item, 1);
}

/** The wallpapers a box can use: the 16 defaults and the unlocked extras (decomp PCBoxes_CheckHasUnlockedWallpaper). */
export function availableWallpapers(state: GameState): number[] {
  const extra = Array.from({ length: EXTRA_WALLPAPERS }, (_, i) => i).filter((i) => (state.wallpapersUnlocked >> i) & 1);
  return [...Array.from({ length: DEFAULT_WALLPAPERS }, (_, i) => i), ...extra.map((i) => DEFAULT_WALLPAPERS + i)];
}

export function setWallpaper(state: GameState, box: number, wallpaper: number): void {
  if (!availableWallpapers(state).includes(wallpaper)) throw new Error(`storage: wallpaper ${wallpaper} is not unlocked`);
  state.boxes[box]!.wallpaper = wallpaper;
}

/** Box names: 1–8 characters (decomp the naming screen's box kind). */
export function renameBox(state: GameState, box: number, name: string): void {
  const n = [...name].length;
  if (n < 1 || n > BOX_NAME_MAX) throw new Error(`storage: box name "${name}" must be 1–${BOX_NAME_MAX} characters`);
  state.boxes[box]!.name = name;
}
