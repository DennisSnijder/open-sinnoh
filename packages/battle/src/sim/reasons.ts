/**
 * What the sim knows and does not log: why a move did nothing, and what an ability or Rage did. Each patch leaves the rule
 * and the random numbers as they are and adds a line, `|-opensinnohwhy|<Pokémon>|<reason>`, which `dsOrder` puts in the
 * place of the sim's own "it failed" and controller/protocol.ts tells.
 */
import type { ActiveMove, Battle, Condition, Effect, ID, Pokemon } from '@pkmn/sim';

export const WHY = '-opensinnohwhy';

type Handler<A extends unknown[] = never[]> = (this: Battle, ...args: A) => unknown;
/** The gen 4 definitions the patches run first or after. */
export interface Parents {
  /** Attract's and Captivate's test of the genders. */
  opposite: Record<'attract' | 'captivate', Handler<[Pokemon, Pokemon, ActiveMove]>>;
  /** Rage's Attack raise. */
  rage: Handler<[Pokemon, Pokemon, ActiveMove]>;
  forewarn: Handler<[Pokemon]>;
}

/** A second confusion or Leech Seed, by a move of its own: what Swagger adds to its raise fails unsaid (decomp subscript_swagger). */
const twice = (reason: string) => ({
  onRestart(this: Battle, target: Pokemon, _source: Pokemon, effect: Effect | null) {
    const move = effect?.effectType === 'Move' ? this.dex.moves.get(effect.id) : null;
    if (move?.category === 'Status' && !move.boosts) this.add(WHY, target, reason);
    return false;
  },
});

export const reasonConditions = { confusion: { inherit: true, ...twice('confusion') } };

export function reasonMoves(parents: Parents) {
  // Oblivious comes before the genders (decomp subscript_infatuate, effect_script_0265).
  const oblivious = (parent: Parents['opposite']['attract']) => ({
    inherit: true,
    onTryImmunity(this: Battle, target: Pokemon, source: Pokemon, move: ActiveMove) {
      if (target.hasAbility('oblivious') && !this.suppressingAbility(target)) this.add(WHY, target, 'Oblivious');
      return parent.call(this, target, source, move);
    },
  });
  return {
    attract: oblivious(parents.opposite.attract),
    captivate: oblivious(parents.opposite.captivate),
    leechseed: { inherit: true, condition: { inherit: true, ...twice('leechseed') } },
    memento: {
      inherit: true,
      onTryHit(this: Battle, target: Pokemon) {
        if (target.volatiles['substitute']) this.add(WHY, target, 'memento');
      },
    },
    rage: {
      inherit: true,
      condition: {
        inherit: true,
        onHit(this: Battle, target: Pokemon, source: Pokemon, move: ActiveMove) {
          if (target !== source && move.category !== 'Status') this.add(WHY, target, 'Rage');
          return parents.rage.call(this, target, source, move);
        },
      },
    },
  };
}

export const reasonAbilities = (parents: Parents) => ({
  // A move that gives nothing but the status says who kept it off (decomp subscript_paralyze and the others).
  leafguard: {
    inherit: true,
    onSetStatus(this: Battle, _status: Condition, target: Pokemon, _source: Pokemon, effect: Effect | null) {
      if (effect?.id === 'rest' || !this.field.isWeather('sunnyday')) return;
      if ((effect as ActiveMove | null)?.category === 'Status') this.add('-immune', target, '[from] ability: Leaf Guard');
      return false;
    },
  },
  // Said against Fake Out only, while its holder has yet to move (decomp subscript_flinch_mon).
  innerfocus: {
    inherit: true,
    onTryAddVolatile(this: Battle, status: Condition, pokemon: Pokemon) {
      if (status.id !== 'flinch') return;
      if (this.activeMove?.id === 'fakeout' && this.queue.willMove(pokemon)) this.add(WHY, pokemon, 'Inner Focus');
      return null;
    },
  },
  // Foes with status moves only: any of those (decomp BattleSystem_TriggerEffectOnSwitch). The sim says nothing then and
  // draws no number for it, so neither does the pick.
  forewarn: {
    inherit: true,
    onStart(this: Battle, pokemon: Pokemon) {
      const before = this.log.length;
      parents.forewarn.call(this, pokemon);
      const moves: ID[] = pokemon.foes().flatMap((foe) => foe.moveSlots.map((slot) => slot.id)).filter((id) => !id.startsWith('opensinnoh'));
      if (this.log.length > before || !moves.length) return;
      const pick = [...this.prng.getSeed()].reduce((sum, c) => sum + c.charCodeAt(0), 0) % moves.length;
      this.add('-activate', pokemon, 'ability: Forewarn', this.dex.moves.get(moves[pick]!));
    },
  },
});
