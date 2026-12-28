import { describe, expect, it } from 'vitest';
import { addHallOfFameEntry, HALL_OF_FAME_ENTRIES, HALL_OF_FAME_TOTAL_MAX, journalDate, journalOpensOnContinue, journalOwned, setupPokemon, type Registries } from '@opensinnoh/contracts';
import { DEFAULT_CLOCK, type Id } from '@opensinnoh/core';
import { journalOfOldSave } from './clear-game.ts';
import { createGame } from './game.ts';
import { CountingStubLog } from './stub-log.ts';
import { createFakeScriptRunner, createFakeWorld } from '../test/fakes.ts';
import { readPack } from '../test/packs.ts';

const newGame = () => createGame({ packs: [readPack('fixture')], createWorld: createFakeWorld, createScriptRunner: createFakeScriptRunner, seed: 1, log: new CountingStubLog(() => {}), now: () => 'now' });

describe('Hall of Fame history (decomp HallOfFame_AddEntry)', () => {
  it('leaves Eggs out, keeps the last 30 teams oldest first, counts every entry and stops at 9999', () => {
    const game = newGame();
    const s = game.state;
    s.party = [setupPokemon(s, game.registries, 0, 'fixture:SPECIES_EMBERKIT' as Id, 5), setupPokemon(s, game.registries, 1, 'fixture:SPECIES_DRIPLING' as Id, 7)];
    s.party[0]!.isEgg = true;
    addHallOfFameEntry(s, '2009-03-22');
    expect(s.hallOfFame.total).toBe(1);
    expect(s.hallOfFame.entries[0]).toMatchObject({ date: '2009-03-22', party: [{ species: 'fixture:SPECIES_DRIPLING', level: 7 }] });
    for (let i = 2; i <= 31; i++) addHallOfFameEntry(s, `2009-04-${String(i % 28 + 1).padStart(2, '0')}`);
    expect(s.hallOfFame.total).toBe(31);
    expect(s.hallOfFame.entries).toHaveLength(HALL_OF_FAME_ENTRIES);
    expect(s.hallOfFame.entries[0]!.date).toBe('2009-04-03');
    s.hallOfFame.total = HALL_OF_FAME_TOTAL_MAX;
    addHallOfFameEntry(s, '2010-01-01');
    expect(s.hallOfFame.total).toBe(HALL_OF_FAME_TOTAL_MAX);
    expect(s.hallOfFame.entries.at(-1)!.date).not.toBe('2010-01-01');
  });
});

describe("v0.9.0-beta's Journal (`give_journal` gave the item without its flag)", () => {
  // The fixture pack has no journal: these registries name one, with its item and flag.
  const { registries: fixture, state: fresh } = newGame();
  const flag = 'fixture:FLAG_JOURNAL' as Id;
  const [key, record] = [...fixture.newGame][0]!;
  const registries = { ...fixture, newGame: new Map([[key, { ...record, journal: { flag } }]]) } as unknown as Registries;
  const pocket = Object.keys(fresh.bag)[0] as Id;

  const clock = { ...DEFAULT_CLOCK, date: '2009-03-22' };
  const withItem = () => {
    const state = structuredClone(fresh);
    state.bag[pocket]!.push({ item: 'fixture:ITEM_JOURNAL' as Id, count: 1 });
    return state;
  };

  it("is owned from the load on by whoever has the item, with that day's page to show", () => {
    const state = withItem();
    expect(journalOwned(registries, state)).toBe(false);
    journalOfOldSave(registries, state, clock);
    expect(state.flags).toEqual({ ...fresh.flags, [flag]: true });
    expect(state.journal).toEqual([{ date: journalDate(clock), zone: state.player.zone, events: [], mon: null, trainer: null }]);
    // Its page is today's, so CONTINUE does not open the journal over the field.
    expect(journalOpensOnContinue(state, journalDate(clock))).toBe(false);
    // The next load has nothing to do.
    const again = structuredClone(state);
    journalOfOldSave(registries, again, { ...clock, date: '2009-03-25' });
    expect(again).toEqual(state);
  });

  it('is not given to a player Mom has not met yet, nor in a pack without a journal', () => {
    const before = structuredClone(fresh);
    journalOfOldSave(registries, before, clock);
    expect(before).toEqual(fresh);
    const state = withItem();
    journalOfOldSave(fixture, state, clock);
    expect(state).toEqual(withItem());
  });
});
