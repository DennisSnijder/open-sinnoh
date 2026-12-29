/**
 * Johto J10, the Silver Wing and Lugia, headless (docs/research/johto-expansion.md §4; both ROMs).
 *
 * - `j10-wing`: the Radio Tower's director calls after Ho-Oh, and gives the other feather on the fifth floor.
 * - `j10-lugia`: the Whirl Islands, the monk, and Lugia in its cave, defeated.
 * - The director before Ho-Oh, the cave without the feather, Lugia caught, fled from and lost to.
 */
import { describe, expect, it } from 'vitest';
import { dexOf, setupPokemon } from '@opensinnoh/contracts';
import { heal, type Id } from '@opensinnoh/core';
import { at, expectJohtoStubs, johtoGame, part, playedEnd, playedFrom, playJohto, savedGame } from '../johto-game.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { DETERMINISM } from '../replay.ts';
import { SEEDS } from '../soak.ts';

const STUBS = ['battle:wild-flee', 'cmd:hg_cmd_599', 'cmd:mom_gift_check', 'cmd:mystery_gift', 'cmd:nop_var490', 'duplicate-local-id'];
const LUGIA = 'platinum:SPECIES_LUGIA' as Id;
const WING = 'hgss:ITEM_SILVER_WING' as Id;
const CAVE = 'WHIRL_ISLANDS_B3F_LUGIA_CAVE';
const flag = (n: string) => `hgss:FLAG_${n}` as Id;
const TALK = '+1 press a\n+1 release a\nadvance text 6000\n';

type Save = ReturnType<typeof savedGame>;
const wings = (s: Save['state']) => Object.values(s.bag).flat().filter((i) => i.item === WING).length;

describe.skipIf(!JOHTO_ROMS)('Johto J10: the Silver Wing and Lugia (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  for (const file of ['j10-wing.replay', 'j10-lugia.replay'])
    for (const seed of SEEDS)
      it(`${file}: seed ${seed}, with save round trips`, async () => {
        const { game, result, battles, started } = await playJohto(file, seed);
        console.log(`${file} seed ${seed}: ${result.ticks} ticks, ${result.assertions} asserts; battles ${battles.map((b) => b.levels.join('/')).join(', ')}; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
        expect(result.error).toBeUndefined();
        expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
        expectJohtoStubs(game, STUBS);
        expect(wings(game.state)).toBe(1);
        if (file === 'j10-wing.replay') return;
        expect(started).toContain('hgss:SEQ_GS_VS_LUGIA');
        expect(battles.at(-1)).toMatchObject({ levels: [70], species: [LUGIA] });
      }, 900_000);

  it('the director: his own words before Ho-Oh, one call and one feather after it', async () => {
    const talk = `until idle\n${TALK}until idle 900`;
    const { game: early } = await playedFrom(at(savedGame(await playedEnd('j10-bell.replay')), 'GOLDENROD_RADIO_TOWER_5F', 5, 14, 'up'), talk, 'arrival');
    expect([wings(early.state), early.state.flags[flag('UNK_094')] ?? false]).toEqual([0, false]);
    const met = savedGame(await playedEnd('j10-hooh.replay'));
    for (const [zone, x, z] of [['BELLCHIME_TOWER', 37, 18], ['ECRUTEAK', 397, 186], ['GOLDENROD', 342, 352]] as const) {
      const { game: called } = await playedFrom(at(met, zone, x, z, 'down'), 'until message 600\n+0 assert text johto:Text_CallDirector 0\nadvance text 6000\nuntil idle 900', 'arrival');
      const { game: quiet } = await playedFrom(at(savedGame(called), 'GOLDENROD', 342, 352, 'down'), 'until idle 600\n+60 assert message closed', 'arrival');
      expect(quiet.state.player.zone, zone).toBe('hgss:MAP_GOLDENROD');
    }
    const { game: again } = await playedFrom(savedGame(await playedEnd('j10-wing.replay')), talk);
    expect(wings(again.state)).toBe(1);
  }, 300_000);

  it('the cave is empty without the feather', async () => {
    const save = savedGame(await playedEnd('j10-hooh.replay'));
    const { game } = await playedFrom(at(save, CAVE, 16, 38, 'up'), 'until idle', 'arrival');
    expect(game.state.objects.filter((o) => o.zone === game.state.player.zone)).toEqual([]);
  }, 300_000);

  it('Lugia caught, fled from and lost to, and what is left in the cave', async () => {
    const { game: before } = await playedFrom(at(savedGame(await playedEnd('j10-wing.replay')), 'ROUTE_41', 237, 342, 'up'), part('j10-lugia.replay', undefined, 'Lugia'), 'arrival');
    const save = savedGame(before);
    const party = save.state.party;
    const way = part('j10-lugia.replay', 'Lugia');
    const met = `until idle\n${way.slice(0, way.indexOf('battle auto'))}`;
    const birds = async (s: Save) => {
      const { game } = await playedFrom(at(s, CAVE, 16, 38, 'up'), 'until idle', 'arrival');
      return game.state.objects.filter((o) => o.zone === `hgss:MAP_${CAVE}`).length;
    };
    expect(await birds(save)).toBe(6);
    const { game: caught } = await playedFrom(save, `${met}battle catch platinum:ITEM_MASTER_BALL 9000\nadvance text 6000\nuntil idle 6000`);
    const all = [...caught.state.party, ...caught.state.boxes.flatMap((b) => b.slots)];
    expect(all.filter((m) => m?.species === LUGIA).map((m) => m!.level)).toEqual([70]);
    expect([caught.state.flags[flag('CAUGHT_LUGIA')], caught.state.flags[flag('UNK_109')]]).toEqual([true, true]);
    const { game: fled } = await playedFrom(save, `${met}until battle 3000\n+0 battle run\nuntil battle end 6000\nadvance text 6000\nuntil idle 6000`);
    expect([fled.state.flags[flag('CAUGHT_LUGIA')] ?? false, fled.state.flags[flag('UNK_109')]]).toEqual([false, true]);
    for (const game of [caught, fled]) expect(await birds(savedGame(game))).toBe(0);
    // Lost to: it is still there.
    const weak = structuredClone(save);
    weak.state.party = [setupPokemon(weak.state, before.registries, 0, 'platinum:SPECIES_MAGIKARP' as Id, 5, ['platinum:MOVE_SPLASH' as Id])];
    const { game: over } = await playedFrom(weak, `${met}battle auto 9000\nadvance text 6000\nuntil idle 6000`);
    const lost = savedGame(over);
    expect(lost.state.flags[flag('UNK_109')] ?? false).toBe(false);
    expect(await birds(lost)).toBe(6);
    lost.state.party = structuredClone(party);
    for (const mon of lost.state.party) heal(dexOf(johtoGame(1).registries), mon);
    const there = at(lost, CAVE, save.state.player.x, save.state.player.z, 'up');
    there.state.playerState = 'surf';
    const { game: again } = await playedFrom(there, `until idle\n${way}`, 'arrival');
    expect(again.state.flags[flag('UNK_109')]).toBe(true);
  }, 300_000);
});
