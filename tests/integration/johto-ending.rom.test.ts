/**
 * Johto J11, the end and what comes after it, headless (docs/research/johto-expansion.md; both ROMs).
 *
 * - `j11-ending`: Lance, the Hall of Fame, HeartGold's credits, the reset and Elm's lab. `j11-home`: the ship and Canalave.
 *   `j11-shrine` and `j11-rematch`: the Den's second visit and the friend in the League's hall.
 * - Two Leagues: what Johto's clear writes, for a player with Sinnoh cleared and without; Sinnoh's clear after it.
 * - A second clear, the legends that come back, a loss beside the friend in the Den, and every person and sign of Johto once the flag is set.
 */
import { describe, expect, it } from 'vitest';
import { dexOf, gameTables, scriptGame, setupPokemon } from '@opensinnoh/contracts';
import { DEFAULT_CLOCK, heal, type Id } from '@opensinnoh/core';
import { startClearGame } from '../../packages/game/src/clear-game.ts';
import { at, expectJohtoStubs, johtoGame, part, playedEnd, playedFrom, playJohto, savedGame, talkSweep, upToBattle } from '../johto-game.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { johtoWalk } from '../johto-walk.ts';
import { DETERMINISM } from '../replay.ts';
import { SEEDS } from '../soak.ts';

const STUBS = ['battle:wild-flee', 'cmd:hg_cmd_599', 'cmd:mom_gift_check', 'cmd:mystery_gift', 'cmd:nop_var490', 'duplicate-local-id'];
const LEAGUE = 'johto:VAR_LEAGUE' as Id;
const CLEAR = 'hgss:FLAG_GAME_CLEAR' as Id;
const COMPLETED = 'platinum:FLAG_GAME_COMPLETED' as Id;
const flag = (n: string) => `hgss:FLAG_${n}` as Id;
type Save = ReturnType<typeof savedGame>;
/** Will's whole battle: `j11-league` plays it. */
const WILL = 'hgss:scr_seq_T10R0201_001';
/** HeartGold's own people at the edges (johto-ring.rom.test.ts). */
const EDGES = ['D48R0101_001', 'D48R0101_002', 'W40R0101_000', 'P01R0101_000'].map((l) => `hgss:scr_seq_${l}`);

/** From Lance's room to Elm's lab, up to the scene there. */
const ENDING = `until idle\n${part('j11-ending.replay')}`;

/** What belongs to Sinnoh in a save: its flags and vars, its clear's dates, records and places, and the ribbons. */
const sinnohs = ({ state }: Save) => ({
  flags: Object.entries(state.flags).filter(([k]) => k.startsWith('platinum:')).sort(),
  // The friendship steps go on with every step.
  vars: Object.entries(state.vars).filter(([k]) => k.startsWith('platinum:') && !k.endsWith('_STEP_COUNTER')).sort(),
  hallOfFame: state.hallOfFame,
  debut: state.records.hallOfFame,
  entered: state.records.counts[73],
  blackOut: state.blackOut,
  escape: state.escapeLocation,
  ribbons: state.party.map((m) => m.ribbons),
});

describe.skipIf(!JOHTO_ROMS)("Johto J11: the ending and after it (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)", () => {
  for (const file of ['j11-ending.replay', 'j11-home.replay', 'j11-shrine.replay', 'j11-rematch.replay'])
    for (const seed of SEEDS)
      it(`${file}: seed ${seed}, with save round trips`, async () => {
        const { game, result, battles, started } = await playJohto(file, seed);
        console.log(`${file} seed ${seed}: ${result.ticks} ticks; battles ${battles.map((b) => b.levels.join('/')).join(', ')}; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
        expect(result.error).toBeUndefined();
        expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
        expectJohtoStubs(game, STUBS);
        if (file === 'j11-ending.replay') expect(started).toEqual(expect.arrayContaining(['hgss:SEQ_GS_VS_CHAMP', gameTables(game.registries, scriptGame('hgss')).staffCredits!.music, 'hgss:SEQ_GS_UTSUGI_RABO']));
        if (file === 'j11-shrine.replay') expect(battles.at(-1)!.species.slice(0, 2)).toHaveLength(2);
      }, 900_000);

  it("the clear writes Johto's own and leaves Sinnoh's as it was, cleared or not", async () => {
    const start = savedGame(await playedEnd('j11-four.replay'));
    start.state.party = structuredClone((await playedEnd('j11-ending.replay')).state.party);
    for (const cleared of [true, false]) {
      const save = structuredClone(start);
      if (cleared) {
        save.state.flags[COMPLETED] = true;
        save.state.records.hallOfFame = '2009-01-02';
      } else {
        delete save.state.flags[COMPLETED];
        save.state.records.hallOfFame = null;
        save.state.hallOfFame = { total: 0, entries: [] };
      }
      const { game } = await playedFrom(save, ENDING);
      const after = savedGame(game);
      expect(sinnohs(after), `Sinnoh cleared: ${cleared}`).toEqual(sinnohs(save));
      expect(after.state.flags[CLEAR]).toBe(true);
      expect(after.state.leagues).toMatchObject({ hgss: { total: 1, entries: [{ party: expect.any(Array) }] } });
      expect(Object.keys(after.state.flags).filter((k) => /^johto:.*(RESUME|CONTINUE)/.test(k))).toEqual([]);
      // Sinnoh's own clear after it writes the same as without Johto's.
      const clock = { ...DEFAULT_CLOCK, date: '2009-05-06' };
      const [own, both] = [structuredClone(save.state), structuredClone(after.state)];
      expect(startClearGame(game.registries, both, clock)).toEqual(startClearGame(game.registries, own, clock));
      const of = (state: Save['state']) => ({ ...sinnohs({ state } as Save), place: state.specialLocation });
      expect(of(both)).toEqual(of(own));
      expect(both.leagues).toEqual(after.state.leagues);
    }
  }, 600_000);

  it('a second clear: one more entry, credits that Start skips, and none of the ending twice', async () => {
    const home = savedGame(await playedEnd('j11-home.replay'));
    // Before Lance again (the way there is `j11-league`'s), with all that the first clear and the way home left.
    const save = savedGame(await playedEnd('j11-four.replay'));
    const four = Object.fromEntries(Object.entries(save.state.flags).filter(([k]) => k.startsWith('hgss:FLAG_DEFEATED_')));
    save.state.party = structuredClone((await playedEnd('j11-ending.replay')).state.party);
    save.state.flags = { ...home.state.flags, ...four };
    save.state.vars = structuredClone(home.state.vars);
    save.state.leagues = structuredClone(home.state.leagues!);
    const text = part('j11-ending.replay')
      .replace(/\+0 assert state leagues.*\n/, '+0 assert state leagues["hgss"].total 2\n+60 press start\n+1 release start\n')
      .replace(/until state app.end 1 20000/, 'until state app.end 1 300')
      .replace(/\+0 assert var johto:VAR_LEAGUE 2\n[^]*$/, '+300 assert message closed\nuntil idle');
    const { game } = await playedFrom(save, `until idle\n${text}`, 'arrival');
    expect(game.state.player.zone).toBe('hgss:MAP_NEW_BARK_ELMS_LAB_1F');
    expect(game.state.vars[LEAGUE]).toBe(4);
    expect(game.state.leagues!.hgss).toMatchObject({ total: 2, first: home.state.leagues!.hgss!.first });
    expect(sinnohs(savedGame(game))).toEqual({ ...sinnohs(save), blackOut: game.state.blackOut });
  }, 300_000);

  it("losing beside the friend in the Dragon's Den: he does not walk along after it, and the two wait there again", async () => {
    const { registries } = johtoGame(1);
    const play = `until idle\n${part('j11-shrine.replay')}`;
    const inTheDen = (save: Save, party: Save['state']['party']) => {
      const there = at(save, 'DRAGONS_DEN', 24, 41, 'down');
      there.state.party = structuredClone(party);
      for (const mon of there.state.party) heal(dexOf(registries), mon);
      return there;
    };
    const start = savedGame(await playedEnd('j11-ending.replay'));
    const weak = [0, 1].map((slot) => setupPokemon(start.state, registries, slot, 'platinum:SPECIES_MAGIKARP' as Id, 5, ['platinum:MOVE_SPLASH' as Id]));
    const { game } = await playedFrom(inTheDen(start, weak), `${upToBattle(play)}battle auto 90000\nadvance text 6000\nuntil idle 1200`, 'arrival');
    expect(game.state.player.zone).toMatch(/POKECENTER|LEAGUE_ENTRANCE/);
    expect([game.state.hasPartner, game.state.follower ?? null]).toEqual([false, null]);
    // The replay's own team, there again: its asserts say the battle was won.
    await playedFrom(inTheDen(savedGame(game), (await playedEnd('j11-shrine.replay')).state.party), play, 'arrival');
  }, 600_000);

  it('Ho-Oh and Lugia, defeated, are back after the League; caught, they are not', async () => {
    const won = savedGame(await playedEnd('j11-ending.replay'));
    const birds = async (s: Save) => {
      const out: number[] = [];
      for (const [zone, x, z] of [['WHIRL_ISLANDS_B3F_LUGIA_CAVE', 16, 38], ['BELL_TOWER_ROOF', 11, 20]] as const) {
        const { game } = await playedFrom(at(s, zone, x, z, 'up'), 'until idle', 'arrival');
        out.push(game.state.objects.filter((o) => o.zone === `hgss:MAP_${zone}`).length);
      }
      return out;
    };
    const before = savedGame(await playedEnd('j11-four.replay'));
    const seen = [await birds(before), await birds(won)];
    before.state.flags[flag('CAUGHT_LUGIA')] = true;
    before.state.flags[flag('CAUGHT_HO_OH')] = true;
    before.state.party = structuredClone(won.state.party);
    seen.push(await birds(savedGame((await playedFrom(before, ENDING)).game)));
    // Lugia lies in its cave as six objects.
    expect(seen).toEqual([[0, 0], [6, 1], [0, 0]]);
  }, 300_000);

  it('every person and sign of Johto runs to its end before, during and after the League: no throw, no scene stuck', async () => {
    const walk = johtoWalk(johtoGame(1).registries, EDGES);
    const zones = [...walk.zonesOf(walk.flood('waterfalls'))].filter((z) => !/ELEVATOR/.test(z));
    for (const file of ['j10-lugia.replay', 'j11-four.replay', 'j11-ending.replay', 'j11-rematch.replay']) {
      const game = await playedEnd(file);
      for (const mon of game.state.party) heal(dexOf(game.registries), mon);
      const { talked, stuck } = talkSweep(game, new RegExp(`^(${zones.join('|')})$`), [WILL]);
      console.log(`J11 talk sweep at the end of ${file}: ${talked} scripts; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
      expect(stuck).toEqual([]);
      expect(talked).toBeGreaterThan(900);
    }
  }, 900_000);
});
