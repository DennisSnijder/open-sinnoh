/**
 * What the first party Pokémon's ability does to a wild Pokémon (behavioral reference: pret/pokeplatinum
 * src/overlay006/wild_encounters.c InitEncounterFieldParams, CreateWildMon, CreateWildMonShinyWithGenderOrNature;
 * src/pokemon.c sub_02074128). Independent implementation. Every draw here happens only with the ability in the lead.
 * The encounter's own side (rate, slot, level, the weak ones scared off) is the world's (encounters.ts).
 */
import { GENDER_RATIO, genderOf, monGender, natureIndex, randomPid, type Dex, type Pokemon, type Rng } from './pokemon.ts';
import { shinyPid } from './special-encounters.ts';
import type { Id } from './ids.ts';

/** The ability (without its namespace and `ABILITY_`) of the first party Pokémon, fainted or not; null for an egg. */
export function leadAbility(party: readonly Pokemon[]): string | null {
  const lead = party[0];
  return lead && !lead.isEgg && lead.ability ? lead.ability.slice(lead.ability.indexOf(':') + 1).replace(/^ABILITY_/, '') : null;
}

/**
 * A wild Pokémon's PID by the lead's ability and a shiny patch; undefined for the usual random one.
 * Synchronize: half of the time one with the lead's nature. Cute Charm: two times in three one of the other gender, when
 * the species has both; it is the lowest PID of its gender and nature, as on the DS (but for a shiny patch's).
 * `shinyFor`: the OT id a Poké Radar shiny patch's PID is shiny for.
 */
export function leadPid(dex: Dex, party: readonly Pokemon[], wild: { species: Id; form?: number }, rng: Rng, shinyFor?: number): number | undefined {
  const ability = leadAbility(party);
  const natures = dex.data.natures.size;
  const until = (fits: (pid: number) => boolean): number => {
    for (;;) {
      const pid = shinyFor === undefined ? randomPid(rng) : shinyPid(shinyFor, rng);
      if (fits(pid)) return pid;
    }
  };
  if (ability === 'SYNCHRONIZE' && rng.below(2) === 0) {
    const nature = natureIndex(dex, party[0]!.pid);
    return until((pid) => natureIndex(dex, pid) === nature);
  }
  if (ability === 'CUTE_CHARM') {
    const ratio = dex.form(wild.species, wild.form ?? 0).genderRatio;
    const both = ratio !== GENDER_RATIO.maleOnly && ratio !== GENDER_RATIO.femaleOnly && ratio !== GENDER_RATIO.genderless;
    if (both && rng.below(3) !== 0) {
      const gender = monGender(dex, party[0]!) === 'female' ? 'male' : 'female';
      if (shinyFor !== undefined) return until((pid) => genderOf(ratio, pid) === gender);
      return (gender === 'male' ? natures * (Math.floor(ratio / natures) + 1) : 0) + rng.below(natures);
    }
  }
  return shinyFor === undefined ? undefined : shinyPid(shinyFor, rng);
}
