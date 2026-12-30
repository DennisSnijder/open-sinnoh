/** The Cheats page's taps in the Options app of the start menu (cheats.ts), on the fixture pack. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_CLOCK, type Id } from '@opensinnoh/core';
import { DEFAULT_DEVICE_OPTIONS, setupPokemon, type AppHost, type AppRequest, type GameState } from '@opensinnoh/contracts';
import { loadGamePacks, newGameState } from '@opensinnoh/game';
import { readPack } from '../../game/test/packs.ts';
import { createApp } from './index.ts';

const { registries, loaded } = loadGamePacks([readPack('fixture')]);
const id = (s: string) => `fixture:${s}` as Id;

function options(edit: (s: GameState) => void = () => {}, center: 'partner' | 'location' | null = null) {
  const state = newGameState([...registries.newGame.values()][0]!, registries, loaded.order, 1);
  state.party = [setupPokemon(state, registries, 0, id('SPECIES_EMBERKIT'), 20, [])];
  edit(state);
  const went: string[] = [];
  const device = { ...DEFAULT_DEVICE_OPTIONS };
  const host: AppHost = { options: () => device, setOption: (k, v) => void (device[k] = v), save: () => {}, fieldMoveCheck: () => null, useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK, lastCenterCheck: () => center, goToLastCenter: () => void went.push('center') };
  const app = createApp({ app: 'start-menu' } as AppRequest, { registries, state, host, log: { stub: () => {} } });
  const step = (tap?: string) => app.step({ held: [], pressed: [], touch: null, ...(tap ? { tap } : {}) });
  const entries = (app.view() as { entries: { id: string }[] }).entries;
  step(`entry:${entries.findIndex((e) => e.id === 'options')}`);
  expect(app.view()!.app).toBe('options');
  return { app, state, step, went };
}
const on = (s: GameState) => void (s.cheats = { on: true, since: '2009-03-22' });

describe('the main switch', () => {
  it('a save has nothing of cheats until it is turned on; then the day, and the choices stay while it is off', () => {
    const { state, step } = options();
    step('cheat:set:walls:1');
    step('cheat:money:10000');
    expect('cheats' in state).toBe(false);
    expect(state.money).toBe(registries.newGame.values().next().value!.money);
    step('cheat:on');
    expect(state.cheats).toEqual({ on: true, since: DEFAULT_CLOCK.date });
    step('cheat:set:walls:1');
    step('cheat:set:exp:4');
    step('cheat:off');
    expect(state.cheats).toEqual({ on: false, since: DEFAULT_CLOCK.date, walls: true, exp: 4 });
    step('cheat:on');
    expect(state.cheats).toMatchObject({ on: true, walls: true, exp: 4 });
  });
  it('each switch off again leaves no trace of itself', () => {
    const { state, step } = options(on);
    for (const k of ['walls', 'noWild', 'catch', 'shiny']) step(`cheat:set:${k}:1`);
    step('cheat:set:exp:2');
    expect(state.cheats).toEqual({ on: true, since: '2009-03-22', walls: true, noWild: true, catch: true, shiny: true, exp: 2 });
    for (const k of ['walls', 'noWild', 'catch', 'shiny']) step(`cheat:set:${k}:0`);
    step('cheat:set:exp:1');
    expect(state.cheats).toEqual({ on: true, since: '2009-03-22' });
  });
});

describe('done at once', () => {
  it('Heal: HP, PP and status of the whole team', () => {
    const { state, step } = options((s) => {
      on(s);
      Object.assign(s.party[0]!, { hp: 0, status: 'poison', pp: s.party[0]!.pp.map(() => 0) });
    });
    step('cheat:heal');
    const mon = state.party[0]!;
    expect([mon.hp, mon.status]).toEqual([mon.stats.hp, 'none']);
    expect(mon.pp.every((n) => n > 0)).toBe(true);
  });
  it('Money stops at 999,999', () => {
    const { state, step } = options((s) => (on(s), void (s.money = 950_000)));
    step('cheat:money:10000');
    expect(state.money).toBe(960_000);
    step('cheat:money:100000');
    expect(state.money).toBe(999_999);
  });
  it('an item goes to the bag; what does not fit whole does not go at all, and the story\'s items never do', () => {
    const { state, step } = options((s) => (on(s), void (s.bag.medicine = [{ item: id('ITEM_TONIC'), count: 995 }])));
    step(`cheat:item:5:${id('ITEM_TONIC')}`);
    expect(state.bag.medicine).toEqual([{ item: id('ITEM_TONIC'), count: 995 }]);
    step(`cheat:item:4:${id('ITEM_TONIC')}`);
    expect(state.bag.medicine).toEqual([{ item: id('ITEM_TONIC'), count: 999 }]);
    const before = structuredClone(state.bag);
    for (const tap of [`cheat:item:1:${id('ITEM_TRAIL_BIKE')}`, `cheat:item:1:${id('ITEM_LEAF_LETTER')}`, 'cheat:item:1:gone:ITEM_GONE', `cheat:item:0:${id('ITEM_REPEL')}`]) step(tap);
    expect(state.bag).toEqual(before);
  });
  it('Last Pokémon Center closes every menu, and does nothing where it cannot be used', () => {
    const { step, went } = options(on);
    // The start menu's own answer: the whole app is done.
    expect(step('cheat:center')).toEqual({ app: 'start-menu' });
    expect(went).toEqual(['center']);
    const held = options(on, 'partner');
    held.step('cheat:center');
    expect([held.went, held.app.view()!.app]).toEqual([[], 'options']);
  });
  it('nothing at all in the Battle Frontier', () => {
    const { state, step } = options((s) => (on(s), void (s.player.zone = 'platinum:MAP_HEADER_BATTLE_TOWER' as Id)));
    const before = structuredClone(state);
    for (const tap of ['cheat:off', 'cheat:set:walls:1', 'cheat:heal', 'cheat:money:10000', `cheat:item:1:${id('ITEM_TONIC')}`, 'cheat:center']) step(tap);
    expect([state.cheats, state.money, state.bag, state.party]).toEqual([before.cheats, before.money, before.bag, before.party]);
  });
});
