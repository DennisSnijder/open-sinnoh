/** How long Disable and Encore last, and how often Shed Skin cures (decomp subscript_disable_start, _encore_start; BattleSystem_RecoverStatusByAbility). */
import type { Battle, Pokemon } from '@pkmn/sim';

type Start = (this: Battle, target: Pokemon, source: Pokemon, effect: unknown) => unknown;

/** The turns drawn count from this turn's end whether or not the target has moved: the sim adds one when it has. */
export const drawnTurns = (parent: unknown) => ({
  inherit: true,
  condition: {
    inherit: true,
    onStart(this: Battle, ...args: Parameters<Start>) {
      const { duration } = this.effectState;
      const result = (parent as Start).apply(this, args);
      this.effectState.duration = duration;
      return result;
    },
  },
});

export const shedskin = {
  inherit: true,
  onResidual(this: Battle, pokemon: Pokemon) {
    if (!pokemon.hp || !pokemon.status || !this.randomChance(3, 10)) return;
    this.add('-activate', pokemon, 'ability: Shed Skin');
    pokemon.cureStatus();
  },
};
