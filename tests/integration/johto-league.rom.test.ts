/**
 * Johto J11, the way to the League and the League itself, headless (docs/research/johto-expansion.md; both ROMs).
 *
 * - `j11-coast`: Route 27, Tohjo Falls and Route 26 to the League's gate. `j11-victory`: Victory Road with its boulders and
 *   holes, and the friend at its end. `j11-league` and `j11-four`: the hall and the Elite Four.
 * - The levels; losing to the friend, each of the Elite Four and Lance, and the way back; a J10 save.
 *
 * What comes after Lance is in johto-ending.rom.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { dexOf, levelledTrainer, setupPokemon } from '@opensinnoh/contracts';
import { heal, type Id } from '@opensinnoh/core';
import { at, expectJohtoStubs, johtoGame, part, playedEnd, playedFrom, playJohto, savedGame, upToBattle } from '../johto-game.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { DETERMINISM } from '../replay.ts';
import { SEEDS } from '../soak.ts';

const STUBS = ['battle:wild-flee', 'cmd:hg_cmd_599', 'cmd:mom_gift_check', 'cmd:mystery_gift', 'cmd:nop_var490', 'duplicate-local-id'];
const HALL = 'hgss:MAP_POKEMON_LEAGUE_ENTRANCE';
const flag = (n: string) => `hgss:FLAG_${n}` as Id;
type Save = ReturnType<typeof savedGame>;

describe.skipIf(!JOHTO_ROMS)('Johto J11: the way to the League (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  for (const file of ['j11-coast.replay', 'j11-victory.replay', 'j11-league.replay', 'j11-four.replay'])
    for (const seed of SEEDS)
      it(`${file}: seed ${seed}, with save round trips and a save in every zone`, async () => {
        const other = johtoGame(seed);
        const saved = new Set<Id>();
        const { game, result, battles } = await playJohto(file, seed, (game) => {
          const { zone } = game.state.player;
          if (saved.has(zone) || !game.canSave()) return;
          saved.add(zone);
          const save = JSON.parse(JSON.stringify(game.save())) as Save;
          other.load(save);
          expect(savedGame(other).state.player, zone).toEqual(save.state.player);
        });
        console.log(`${file} seed ${seed}: ${result.ticks} ticks, saved in ${saved.size} zones; battles ${battles.map((b) => b.levels.join('/')).join(', ')}; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
        expect(result.error).toBeUndefined();
        expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
        expectJohtoStubs(game, STUBS);
      }, 900_000);

  it("the League's own ladder of levels, above the band for eight Badges", async () => {
    const { state, registries } = await playedEnd('j10-lugia.replay');
    const best = (id: string) => Math.max(...levelledTrainer(registries, state.badges, registries.trainers.get(`hgss:TRAINER_${id}` as Id)!).party.map((m) => m.level));
    expect(['RIVAL_SILVER_5', 'ELITE_FOUR_WILL_WILL', 'ELITE_FOUR_KOGA_KOGA', 'ELITE_FOUR_BRUNO_BRUNO', 'ELITE_FOUR_KAREN_KAREN', 'CHAMPION_LANCE', 'RIVAL_SILVER_19'].map(best)).toEqual([60, 65, 66, 67, 68, 75, 72]);
    const road = ['ROUTE_26', 'ROUTE_27'].flatMap((z) => registries.zones.get(`hgss:MAP_${z}` as Id)!.events.objects.flatMap((o) => (o.trainer ? [o.trainer.id.slice('hgss:TRAINER_'.length)] : [])));
    expect(road).toHaveLength(12);
    for (const id of road) expect(best(id), id).toBe(60);
  });

  it('losing to the friend, to each of the Elite Four and to Lance leads back to a Center, and the way in works again', async () => {
    const { registries } = johtoGame(1);
    const fights = [
      { file: 'j11-victory.replay', from: 'j11-coast.replay', mark: 'the friend', back: 'hgss:MAP_ECRUTEAK_POKECENTER_1F' },
      ...['Will', 'Koga'].map((mark) => ({ file: 'j11-league.replay', from: 'j11-victory.replay', mark, back: HALL })),
      ...['Bruno', 'Karen'].map((mark) => ({ file: 'j11-four.replay', from: 'j11-league.replay', mark, back: HALL })),
      { file: 'j11-ending.replay', from: 'j11-four.replay', mark: 'Lance', back: HALL },
    ];
    for (const { file, from, mark, back } of fights) {
      const start = savedGame(await playedEnd(from));
      // The replay's own team (its `party` lines).
      start.state.party = structuredClone((await playedEnd(file)).state.party);
      for (const mon of start.state.party) heal(dexOf(registries), mon);
      const { game: before } = await playedFrom(start, part(file, undefined, mark));
      const save = savedGame(before);
      const party = structuredClone(save.state.party);
      const weak = structuredClone(save);
      weak.state.party = [setupPokemon(weak.state, registries, 0, 'platinum:SPECIES_MAGIKARP' as Id, 5, ['platinum:MOVE_SPLASH' as Id])];
      const { game } = await playedFrom(weak, `until idle\n${upToBattle(part(file, mark))}battle auto 90000\nadvance text 6000\nuntil idle 1200`);
      expect(game.state.player.zone, mark).toBe(back);
      if (back !== HALL) continue;
      // The four start over, and the guard stands before their door again.
      for (const who of ['WILL', 'KOGA', 'BRUNO', 'KAREN']) expect(game.state.flags[flag(`DEFEATED_${who}`)] ?? false, `${mark}: ${who}`).toBe(false);
      const lost = savedGame(game);
      lost.state.party = party;
      for (const mon of party) heal(dexOf(registries), mon);
      const { game: will } = await playedFrom(lost, `until idle\n${part('j11-league.replay', 'the guard', 'Koga')}`);
      expect(will.state.flags[flag('DEFEATED_WILL')], mark).toBe(true);
    }
  }, 900_000);

  it('a J10 save goes on, over the sea to the League', async () => {
    const save = savedGame(await playedEnd('j10-lugia.replay'));
    save.state.packs.find((p) => p.id === 'johto')!.version = '0.10.0';
    const there = at(save, 'NEW_BARK', 706, 399, 'right');
    there.state.playerState = 'surf';
    const { game, change } = await playedFrom(there, 'until idle\n+0 press right\nuntil state player.zone "hgss:MAP_ROUTE_27" 1200\n+0 release right\nuntil idle 900', 'arrival');
    expect(change.updated).toEqual(['johto@0.10.0→0.11.0']);
    expect(game.state.player.zone).toBe('hgss:MAP_ROUTE_27');
  }, 300_000);
});
