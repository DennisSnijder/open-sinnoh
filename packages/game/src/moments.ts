/**
 * The mods' scripts at a moment of the field (contracts `Moment`, 0.95.0; OpenSinnoh): a step, a catch, a battle's end.
 * Each record whose `when` holds as the moment happens puts its script in one queue, in load order and then record
 * order, and the idle field starts them one after the other (game.ts). The queue is not saved: the game cannot be saved
 * while something waits in it, and a blackout drops it. A battle that a moment's own script starts brings no moments, so
 * no mod can go round in circles. Without records nothing is ever queued.
 */
import { BATTLE_RESULT_VALUES, type BattleResult, type BattleSetup, type GameState, type Moment, type Registries, type ScriptRunner } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';

export interface MomentsDeps {
  registries: Registries;
  state: () => GameState;
  scripts: () => ScriptRunner;
}

export function moments(d: MomentsDeps) {
  const records = (on: Moment['on']) => [...d.registries.moments.values()].filter((m) => m.on === on);
  const of = { step: records('step'), caught: records('caught'), 'battle-end': records('battle-end') };
  let queue: { label: Id; params: number[] }[] = [];
  /** The script that runs is a moment's. */
  let running = false;

  const add = (on: Moment['on'], params: number[]) => {
    const { vars } = d.state();
    for (const { label, when } of of[on]) {
      if (!when || (vars[when.var] ?? d.registries.vars.get(when.var)!.initial) === when.equals) queue.push({ label, params });
    }
  };
  const start = () => {
    const { label, params } = queue.shift()!;
    d.scripts().start({ label, zone: d.state().player.zone, source: 'moment', params });
    running = true;
  };
  /** A record's number; 0 for none and for a mod's own, which has no number. */
  const number = (registry: 'species' | 'trainers', id: Id | undefined) => (id && d.registries[registry].get(id)?.sourceIndex) || 0;

  return {
    /** Scripts wait for the idle field: the player is held and the game cannot be saved. */
    waiting: () => queue.length > 0,
    clear() {
      queue = [];
      running = false;
    },
    /** A step the player took, after the game's own step events: true when a script started. */
    stepped(): boolean {
      if (!of.step.length) return false;
      add('step', []);
      if (!queue.length) return false;
      start();
      return true;
    },
    /** A field battle ended, its result in the state (not a frontier battle's, nor the catching lesson's). */
    battleEnded(setup: BattleSetup, result: BattleResult): void {
      if (running) return;
      const { caught } = result;
      if (caught) add('caught', [number('species', caught.mon.species), caught.box === null ? 0 : caught.box + 1]);
      add('battle-end', [BATTLE_RESULT_VALUES[result.outcome], number('species', setup.wild[0]?.species), number('trainers', setup.trainers[0])]);
    },
    /** After the field's tick: `idle` when the field was free at its start and still is, the game's own triggers having gone first. */
    after(idle: boolean): void {
      if (d.scripts().running()) return;
      running = false;
      if (idle && queue.length) start();
    },
  };
}
