/**
 * The DS's damage steps in its order, each cut to a whole number (decomp BattleSystem_CalcMoveDamage from the
 * level, power and stats on; BattleScript_CalcMoveDamage, BattleSystem_CalcDamageVariance and
 * BattleSystem_ApplyTypeChart). The sim's own gen 4 version groups steps, rounds halves down instead of cutting,
 * and gives Sniper its bonus at the end.
 */
import type { ActiveMove, Battle, Pokemon } from '@pkmn/sim';

/** Multiplied in below, not by the sim's events. */
const none = { inherit: true, onModifyDamage: undefined, onSourceModifyDamage: undefined };
export const damageAbilities = { filter: none, solidrock: none, sniper: none, tintedlens: none };
export const damageItems = { expertbelt: none };

type BeatUp = ActiveMove & { allies?: Pokemon[]; openSinnohHitter?: Pokemon };
/** Each hit of Beat Up is a party member's, by its own Attack and level (decomp BtlCmd_BeatUp; `modifyDamage` below). */
export const beatUpHits = {
  inherit: true,
  onModifyAtk(this: Battle, atk: number, pokemon: Pokemon, _target: Pokemon, move: BeatUp) {
    move.openSinnohHitter = move.allies!.shift()!;
    this.add('-activate', pokemon, 'move: Beat Up', `[of] ${move.openSinnohHitter.name}`);
    return atk;
  },
  onFoeModifyDef: undefined,
};

const times = (n: number, mul: number, div: number) => Math.floor((n * mul) / div);
/** BattleSystem_Divide: never to 0. */
const divide = (n: number, mul: number, div: number) => Math.max(1, times(n, mul, div));

/** `chartRow`: the place of a matchup in the ROM's type chart, which the DS walks in order. */
export function damageScripts(chartRow: (attacking: string, defending: string) => number) {
  return {
    modifyDamage(this: { battle: Battle }, base: number, source: Pokemon, target: Pokemon, move: BeatUp & { openSinnohGone?: Set<Pokemon> }, suppressMessages = false): number {
      const { battle } = this;
      const hit = target.getMoveHitData(move);
      const { type } = move;
      let damage = base;

      if (move.openSinnohHitter) {
        const { level, set } = move.openSinnohHitter;
        damage = battle.dex.species.get(set.species).baseStats.atk * move.basePower * (Math.floor(level * 2 / 5) + 2);
        damage = Math.floor(Math.floor(damage / target.species.baseStats.def) / 50) + 2;
        if (hit.crit) damage *= source.hasAbility('sniper') ? 3 : 2;
        if (source.volatiles['helpinghand']) damage = times(damage, 15, 10);
        if (hit.crit && !suppressMessages) battle.add('-crit', target);
        return Math.max(1, battle.randomizer(damage));
      }

      const standing = battle.getAllActive().filter((p) => p.hp > 0 && !move.openSinnohGone?.has(p));
      const twoDefenders = standing.filter((p) => p === target || p.isAlly(target)).length === 2;
      const physical = battle.getCategory(move) === 'Physical';
      if (physical && source.status === 'brn' && !source.hasAbility('guts')) damage = times(damage, 1, 2);
      const screen = physical ? 'reflect' : 'lightscreen';
      if (!hit.crit && target !== source && [target.side, target.side.allySide].some((side) => side?.sideConditions[screen])) {
        damage = twoDefenders ? times(damage, 2, 3) : times(damage, 1, 2);
      }
      // Counted at this hit: a target the move has already knocked out no longer stands.
      if (move.target === 'allAdjacentFoes' ? twoDefenders : move.target === 'allAdjacent' && standing.filter((p) => p !== target).length >= 2) damage = times(damage, 3, 4);
      damage = battle.priorityEvent('WeatherModifyDamage', source, target, move, damage) as number;
      if (type === 'Fire' && source.volatiles['flashfire']) damage = times(damage, 15, 10);
      damage += 2;

      if (hit.crit) damage *= source.hasAbility('sniper') ? 3 : 2;
      if (source.hasItem('lifeorb') && !move.flags['futuremove']) damage = times(damage, 130, 100);
      if (source.hasItem('metronome')) damage = times(damage, 10 + Math.min(10, source.volatiles['metronome']?.numConsecutive ?? 0), 10);
      if (source.volatiles['mefirst']) damage = times(damage, 15, 10);
      damage = Math.max(1, battle.randomizer(damage));

      if (type !== '???' && (move.forceSTAB || source.hasType(type))) damage = source.hasAbility('adaptability') ? damage * 2 : times(damage, 15, 10);
      hit.typeMod = 0;
      for (const defending of [...target.getTypes()].sort((a, b) => chartRow(type, a) - chartRow(type, b))) {
        const mod = battle.dex.getEffectiveness(type, defending);
        hit.typeMod += mod;
        if (mod) damage = mod > 0 ? damage * 2 : divide(damage, 5, 10);
      }
      if (hit.typeMod > 0) {
        if (!battle.suppressingAbility(target) && target.hasAbility(['filter', 'solidrock'])) damage = divide(damage, 3, 4);
        if (source.hasItem('expertbelt')) damage = times(damage, 120, 100);
      } else if (hit.typeMod < 0 && source.hasAbility('tintedlens')) damage *= 2;

      if (!suppressMessages) {
        if (hit.typeMod) battle.add(hit.typeMod > 0 ? '-supereffective' : '-resisted', target);
        if (hit.crit) battle.add('-crit', target);
      }
      // What is left to the sim: the berries that halve a hit, and the moves that find a target under ground or water.
      return Math.max(1, Math.floor(battle.runEvent('ModifyDamage', source, target, move, damage) as number));
    },
  };
}
