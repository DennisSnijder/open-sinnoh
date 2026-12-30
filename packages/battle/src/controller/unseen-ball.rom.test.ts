/**
 * No ball at a wild Pokémon that Fly or Dig took away or that stands behind a Substitute (OPENSINNOH_NDS_ROM; decomp
 * BattleController_EmitShowBagMenu: the bag says it is not in sight). A roamer's battle is not looked at there.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_DEVICE_OPTIONS, giveItem, type AppHost, type BagView, type InputFrame, type WildSpec } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks, newGameState } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import type { PackData } from '@opensinnoh/core';
import { ROM, romSlice } from '../../../../tests/rom.ts';
import { P, romBattle, romRecords, tell } from './rom-battle.ts';

const IDLE: InputFrame = { held: [], pressed: [], touch: null };

describe.skipIf(!ROM)('a ball at a wild Pokémon out of sight (OPENSINNOH_NDS_ROM)', () => {
  /** Opens the bag after the foe's first move and picks a ball: what the bag says, or null when it gives the ball. */
  const ball = (foe: { species: string; move: string }, more: Partial<WildSpec> = {}) => {
    const { registries, loaded } = loadGamePacks([romSlice().pack as PackData]);
    const state = newGameState([...registries.newGame.values()][0]!, registries, loaded.order, 1);
    giveItem(state, registries, P('ITEM_POKE_BALL'), 5);
    const wild = [{ species: P(`SPECIES_${foe.species}`), level: 50, moves: [P(`MOVE_${foe.move}`)], ...more }] as WildSpec[];
    const b = romBattle([{ species: 'SNORLAX', moves: ['SPLASH'] }], [], { wild: true, reg: romRecords().reg, setup: { wild }, deps: { bag: structuredClone(state.bag) } });
    tell(b);
    tell(b, { kind: 'move', slot: 0 });
    b.choose({ kind: 'bag' });
    for (let i = 0; i < 100 && !b.app(); i++) b.step(IDLE);
    const bag = createApp(b.app()!, { registries, state, log: new CountingStubLog(() => {}), host: { options: () => DEFAULT_DEVICE_OPTIONS } as unknown as AppHost });
    bag.step({ ...IDLE, tap: 'pocket:2' });
    const result = bag.step({ ...IDLE, tap: 'row:0' });
    if (result) {
      b.appDone(result);
      return null;
    }
    for (let i = 0; i < 300; i++) bag.step(IDLE);
    expect(() => b.choose({ kind: 'item', item: P('ITEM_POKE_BALL') })).toThrow('out of sight');
    return (bag.view() as BagView).message!.text;
  };
  it.each([
    ['STARAPTOR', 'FLY'],
    ['DUGTRIO', 'DIG'],
    ['SNORLAX', 'SUBSTITUTE'],
  ])('%s after %s: refused', (species, move) => {
    expect(ball({ species, move })).toBe(romRecords().reg.texts.get(P('BattleBag_Text_CantUseBallPokemonHidden'))!.text);
  });

  it('any other wild Pokémon: thrown', () => expect(ball({ species: 'SNORLAX', move: 'SPLASH' })).toBeNull());
});
