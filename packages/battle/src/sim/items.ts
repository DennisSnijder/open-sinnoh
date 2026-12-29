/**
 * Held items as the DS has them: every item is held, also one without an effect in battle, which the sim's gen 4 does not
 * know. And the moves and abilities that take, swap, throw or see one (decomp BtlCmd_TryStealItem, BtlCmd_TrySwapItems,
 * BtlCmd_TryKnockOff, BtlCmd_TryFling, subscript_transfer_sticky_barb, SWITCH_IN_CHECK_STATE_FRISK).
 */
import { toID, type ActiveMove, type Battle, type ID, type Pokemon } from '@pkmn/sim';
import type { Item } from '@opensinnoh/contracts';
import { setting } from './setting.ts';

type OnItem = (this: Battle, target: Pokemon, source: Pokemon, move: ActiveMove) => unknown;
/** The gen 4 handlers the patches run first or after. */
export interface ItemParents {
  fling: OnItem;
  knockoff: OnItem;
  stickybarb: OnItem;
}

/**
 * An item the sim lacks: nothing but what Fling and Natural Gift make of it. `id`: its sim id, its name there too. A Mail
 * can only be knocked off.
 */
export function plainItem(id: string, item: Item, types: ReadonlyMap<string, string>) {
  return {
    num: 1,
    gen: 4,
    name: id,
    ...(item.fling.power ? { fling: { basePower: item.fling.power } } : {}),
    ...(item.naturalGift ? { naturalGift: { basePower: item.naturalGift.power, type: types.get(item.naturalGift.type)! } } : {}),
    ...(item.pocket === 'mail' ? { onTakeItem(this: Battle) { return this.activeMove?.id === 'knockoff'; } } : {}),
  };
}

/** "AI trainers are unable to steal items outside of the Battle Frontier"; wild Pokémon are on that side too. */
const barred = (battle: Battle, source: Pokemon) => (source.side.n & 1) === 1 && !setting(battle).frontier;
/** Arceus and Giratina keep what they hold, and what touches the first. */
const kept = (target: Pokemon, source: Pokemon) => source.hasAbility('multitype') || target.hasAbility('multitype') || target.item === 'griseousorb';

const steal = (name: string, isMail: (item: string) => boolean) => ({
  inherit: true,
  onAfterHit(this: Battle, target: Pokemon, source: Pokemon) {
    if (barred(this, source) || source.itemKnockedOff || kept(target, source) || !target.item) return;
    // Told even when the thief's hands are full.
    if (target.hasAbility('stickyhold') && !this.suppressingAbility(target)) return void this.add('-activate', target, 'ability: Sticky Hold');
    if (source.item || isMail(target.item)) return;
    const item = target.takeItem(source);
    if (!item) return;
    source.setItem(item);
    this.add('-enditem', target, item, '[silent]', `[from] move: ${name}`, `[of] ${source}`);
    this.add('-item', source, item, `[from] move: ${name}`, `[of] ${target}`);
  },
});

const swap = (isMail: (item: string) => boolean) => ({
  inherit: true,
  onTryImmunity: undefined,
  onTryHit(this: Battle, target: Pokemon, source: Pokemon) {
    const fails = barred(this, source) || target.volatiles['substitute'] || kept(target, source) || source.item === 'griseousorb'
      || source.itemKnockedOff || target.itemKnockedOff || (!source.item && !target.item) || isMail(source.item) || isMail(target.item);
    if (fails) return false;
    if (!target.hasAbility('stickyhold') || this.suppressingAbility(target)) return;
    this.add('-immune', target);
    return null;
  },
});

/** `isMail`: whether a sim id is a Mail of the packs'. */
export const itemMoves = (parents: ItemParents, isMail: (item: string) => boolean) => ({
  thief: steal('Thief', isMail),
  covet: steal('Covet', isMail),
  trick: swap(isMail),
  switcheroo: swap(isMail),
  knockoff: {
    inherit: true,
    onAfterHit(this: Battle, target: Pokemon, source: Pokemon, move: ActiveMove) {
      const { item } = target;
      parents.knockoff.call(this, target, source, move);
      if (item && !target.item) knockedOff.set(target, knockedOff.get(target) ?? item);
    },
  },
  fling: {
    inherit: true,
    onPrepareHit(this: Battle, target: Pokemon, source: Pokemon, move: ActiveMove) {
      if (source.hasAbility('multitype')) return false;
      const result = parents.fling.call(this, target, source, move);
      // What the item does reaches nobody under Embargo.
      if (target.volatiles['embargo']) {
        delete move.onHit;
        delete move.secondaries;
      }
      return result;
    },
  },
});

/** What was knocked off a Pokémon first: its owner's again after the battle (decomp knockedOffItemsMask). */
const knockedOff = new WeakMap<Pokemon, ID>();
/** The sim id of the item that is a Pokémon's own once the battle is over: the one it holds, or the one knocked off it. */
export const itemAfter = (p: Pokemon): string => (p.itemKnockedOff ? knockedOff.get(p)! : p.item);

/** Soul Dew does nothing in the Battle Frontier (decomp Battler_CalcMoveDamage). */
function soulDew(this: Battle, _stat: number, pokemon: Pokemon) {
  if (!setting(this).frontier && ['latios', 'latias'].includes(toID(pokemon.species.baseSpecies))) return this.chainModify(1.5);
}

/** The berries that cure a status or confusion. */
export const CURES = ['cheriberry', 'chestoberry', 'pechaberry', 'rawstberry', 'aspearberry', 'persimberry', 'lumberry'];
type OnEat = (this: Battle, pokemon: Pokemon) => void;
/** A cure names its berry, which Bug Bite and Fling feed to another Pokémon than its holder. */
export const cure = (id: string, onEat: OnEat) => ({
  inherit: true,
  onEat(this: Battle, pokemon: Pokemon) {
    const from = this.log.length;
    onEat.call(this, pokemon);
    for (let i = from; i < this.log.length; i++) this.log[i] += `|[from] item: ${this.dex.items.get(id).name}`;
  },
});

export const itemItems = (parents: ItemParents) => ({
  souldew: { inherit: true, onModifySpA: soulDew, onModifySpD: soulDew },
  stickybarb: {
    inherit: true,
    onHit(this: Battle, target: Pokemon, source: Pokemon, move: ActiveMove) {
      if (move.id === 'knockoff' || source.itemKnockedOff) return;
      return parents.stickybarb.call(this, target, source, move);
    },
  },
});

export const itemAbilities = {
  // One of two foes' items at random, else the one there is.
  frisk: {
    inherit: true,
    onStart(this: Battle, pokemon: Pokemon) {
      const held = pokemon.foes().filter((foe) => foe.item);
      if (!held.length) return;
      this.add('-item', '', (held.length > 1 ? this.sample(held) : held[0]!).getItem().name, '[from] ability: Frisk', `[of] ${pokemon}`);
    },
  },
};
