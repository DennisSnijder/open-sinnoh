import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { cheatItem, cheatsNow, cheatsPaused, cheatTapId, readCheatTap, type CheatTap } from './cheats.ts';
import type { Item } from './records.ts';
import type { GameState } from './state.ts';

const at = (zone: string, on = true) => ({ player: { zone }, cheats: { on, since: '2009-03-22', walls: true } }) as unknown as GameState;

describe('the taps of the Cheats page', () => {
  it('each is read back as what it asked', () => {
    const taps: CheatTap[] = [
      { do: 'on' }, { do: 'off' }, { do: 'heal' }, { do: 'center' },
      { do: 'set', key: 'walls', on: true }, { do: 'set', key: 'noWild', on: false }, { do: 'set', key: 'catch', on: true }, { do: 'set', key: 'shiny', on: true },
      { do: 'exp', times: 1 }, { do: 'exp', times: 4 },
      { do: 'money', amount: 999_999 },
      { do: 'item', item: 'a-mod:ITEM_THING' as Id, count: 99 },
    ];
    expect(taps.map((t) => readCheatTap(cheatTapId(t)))).toEqual(taps);
  });
  it('anything else is none', () => {
    for (const tap of ['cheat:', 'cheat:fly', 'cheat:set:gravity:1', 'cheat:set:walls:2', 'cheat:set:exp:8', 'cheat:money:-1', 'cheat:money:1000000', 'cheat:item:100:p:ITEM_A', 'cheat:item:1', 'settings:back']) expect(readCheatTap(tap), tap).toBeNull();
  });
});

describe('when cheats work', () => {
  it('not while they are off, and in no facility of the Battle Frontier', () => {
    expect(cheatsNow({ player: { zone: 'platinum:MAP_HEADER_JUBILIFE_CITY' } } as unknown as GameState)).toBeNull();
    expect(cheatsNow(at('platinum:MAP_HEADER_JUBILIFE_CITY', false))).toBeNull();
    expect(cheatsNow(at('platinum:MAP_HEADER_JUBILIFE_CITY'))).toMatchObject({ walls: true });
    for (const z of ['TOWER', 'TOWER_BATTLE_ROOM', 'FACTORY', 'HALL', 'CASTLE_CORRIDOR', 'ARCADE']) expect(cheatsPaused(at(`platinum:MAP_HEADER_BATTLE_${z}`)), z).toBe(true);
    // The grounds before them are a map like any other.
    for (const z of ['BATTLE_FRONTIER', 'BATTLE_PARK', 'FIGHT_AREA']) expect(cheatsPaused(at(`platinum:MAP_HEADER_${z}`)), z).toBe(false);
  });
});

it('"Get an item" keeps out key items, HMs, mail, the balls of one place and number 0', () => {
  const item = (id: string, pocket: string, more: Partial<Item> = {}) => ({ id, pocket, preventToss: false, sourceIndex: 5, ...more }) as unknown as Item;
  const given = [item('p:ITEM_RARE_CANDY', 'medicine'), item('p:ITEM_TM01', 'tmhms'), item('a-mod:ITEM_THING', 'items', { sourceIndex: undefined })];
  const kept = [item('p:ITEM_BICYCLE', 'key_items'), item('p:ITEM_HM01', 'tmhms', { preventToss: true }), item('p:ITEM_GRASS_MAIL', 'mail'), item('p:ITEM_SAFARI_BALL', 'balls'), item('p:ITEM_NONE', 'items', { sourceIndex: 0 })];
  expect(given.map(cheatItem)).toEqual([true, true, true]);
  expect(kept.map(cheatItem)).toEqual([false, false, false, false, false]);
});
