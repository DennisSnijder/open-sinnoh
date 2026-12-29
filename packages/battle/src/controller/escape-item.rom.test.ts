/**
 * The Poké Doll and the Fluffy Tail end a wild battle, not a trainer's (OPENSINNOH_NDS_ROM; decomp battle_bag.c: with
 * BATTLE_TYPE_TRAINER the bag says CommonStrings_Text_CantDoThatRightNow). A script takes a fled battle for a won one,
 * so a doll beat every trainer (found by random presses, tests/random-battle.ts).
 */
import { describe, expect, it } from 'vitest';
import { createTrainerPokemon, type Id, type PackData } from '@opensinnoh/core';
import { DEFAULT_DEVICE_OPTIONS, dexOf, giveItem, type AppHost, type BagView, type BattleSetup, type InputFrame } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks, newGameState } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { ROM, romSlice } from '../../../../tests/rom.ts';
import { createBattle } from '../controller.ts';

const IDLE: InputFrame = { held: [], pressed: [], touch: null };
const P = (s: string) => `platinum:${s}` as Id;

describe.skipIf(!ROM)('escape items (OPENSINNOH_NDS_ROM)', () => {
  it.each(['ITEM_POKE_DOLL', 'ITEM_FLUFFY_TAIL'])('%s: out of a wild battle, refused in a trainer battle', (item) => {
    const { registries, loaded } = loadGamePacks([romSlice().pack as PackData]);
    const state = newGameState([...registries.newGame.values()][0]!, registries, loaded.order, 1);
    // The refusal speaks to the player by name.
    state.names.player = 'Lucas';
    giveItem(state, registries, P(item), 1);
    const party = [createTrainerPokemon(dexOf(registries), { species: P('SPECIES_LUCARIO'), level: 50, ivs: 31, pid: 0x10, otId: 1, moves: [P('MOVE_SPLASH')] }, 'Lucas', P('ITEM_POKE_BALL'))];
    const log = new CountingStubLog(() => {});
    /** Uses the item from the bag's screen; the outcome, or what the bag says. */
    const use = (setup: Pick<BattleSetup, 'kind' | 'trainers' | 'wild'>) => {
      const b = createBattle(
        { ...setup, background: null, terrain: null, time: 'day' },
        { registries, party, bag: structuredClone(state.bag), pc: { current: { box: 0, name: 'BOX 1' }, free: { box: 0, name: 'BOX 1' }, metBebe: false }, met: { zone: null, date: null }, player: { name: 'Lucas', gender: 'male', trainerId: 1, rival: 'Barry' }, money: 0, badges: 8, caught: [], seed: 3, textSpeed: 1, log },
      );
      for (let i = 0; i < 30000 && !b.view().prompt; i++) b.step(IDLE);
      b.choose({ kind: 'bag' });
      for (let i = 0; i < 100 && !b.app(); i++) b.step(IDLE);
      const bag = createApp(b.app()!, { registries, state, log, host: { options: () => DEFAULT_DEVICE_OPTIONS } as unknown as AppHost });
      bag.step({ ...IDLE, tap: 'pocket:3' });
      const result = bag.step({ ...IDLE, tap: 'row:0' });
      if (!result) {
        for (let i = 0; i < 100; i++) bag.step(IDLE);
        return (bag.view() as BagView).message!.text;
      }
      b.appDone(result);
      for (let i = 0; i < 30000 && !b.done(); i++) b.step(IDLE);
      return b.done()!.outcome;
    };
    expect(use({ kind: 'wild', trainers: [], wild: [{ species: P('SPECIES_MAGIKARP'), level: 5 }] })).toBe('fled');
    expect(use({ kind: 'trainer', trainers: [P('TRAINER_LEADER_ROARK')], wild: [] })).toContain('Lucas');
  }, 60_000);
});
