/**
 * Thrash, Petal Dance and Outrage (decomp effect_script_0027, MON_COND_CHECK_STATE_THRASH): the hit that starts one sets
 * two or three turns, which pass whether or not the later hits land. The last one confuses. A turn on which the user could
 * not move, or its target's type kept the move off, ends the rampage without confusion (BattleContext_MoveFailed); a
 * miss, Protect or being frozen does not. In the sim every hit that does not land ends it, and a lost last turn confuses.
 */
import type { ActiveMove, Battle, Pokemon } from '@pkmn/sim';

type State = { turns: number; failed: boolean; move: string; duration?: number };

export const lockedmove = {
  inherit: true,
  duration: undefined,
  onEnd: undefined,
  onStart(this: Battle, _target: Pokemon, _source: Pokemon, effect: { id: string }) {
    Object.assign(this.effectState, { turns: this.random(2, 4), failed: false, move: effect.id });
  },
  onRestart() {},
  onMoveAborted(this: Battle, pokemon: Pokemon) {
    if (pokemon.status !== 'frz') this.effectState.failed = true;
  },
  onResidual(this: Battle, pokemon: Pokemon) {
    const state = this.effectState as unknown as State;
    // The sim's Protect gives the lock a duration.
    delete state.duration;
    state.turns--;
    if (state.turns && !state.failed && pokemon.status !== 'slp') return;
    delete pokemon.volatiles['lockedmove'];
    if (!state.failed && pokemon.status !== 'slp') pokemon.addVolatile('confusion');
  },
};

type Step = (this: unknown, targets: Pokemon[], source: Pokemon, move: ActiveMove) => boolean[];

export const rampageScripts = {
  hitStepTypeImmunity(this: unknown, ...args: Parameters<Step>): boolean[] {
    const reached = (Object.getPrototypeOf(this) as { hitStepTypeImmunity: Step }).hitStepTypeImmunity.apply(this, args);
    const [, source] = args;
    const lock = source.volatiles['lockedmove'];
    if (lock && !reached.includes(true)) lock.failed = true;
    return reached;
  },
};
