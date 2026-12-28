/**
 * Johto J9, the way east, headless (docs/research/johto-expansion.md §4; both ROMs).
 *
 * - `j9-route44`: from Goldenrod to Mahogany and over Route 44 into the Ice Path.
 * - `j9-icepath`: its ice, the four boulders and their holes, Waterfall, the Kimono Girl, the way out to Blackthorn City.
 * - Falling after a boulder, the HM for a trainer who has it from Sinnoh, Bell Tower with the Rainbow Wing.
 * - A search on foot and by Surf over all of J1 to J9, with every tree and boulder gone: no way past the edges, and always
 *   a way back.
 * - Every person and sign of the zones J9 opens or changes runs to its end, before, during and after.
 */
import { describe, expect, it } from 'vitest';
import { levelledTrainer } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { expectJohtoStubs, johtoGame, playedEnd, playedFrom, playJohto, savedGame, talkSweep } from '../johto-game.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { johtoWalk } from '../johto-walk.ts';
import { DETERMINISM } from '../replay.ts';
import { SEEDS } from '../soak.ts';

const STUBS = ['battle:wild-flee', 'cmd:hg_cmd_599', 'cmd:mom_gift_check', 'cmd:mystery_gift', 'cmd:nop_var490', 'duplicate-local-id'];
/** What J9 opens or changes. */
const ZONES = /^hgss:MAP_(GOLDENROD($|_(BIKE|FLOWER|POKECENTER_1F|RADIO_TOWER|DEPARTMENT_STORE|MAGNET_TRAIN_STATION_1F|TUNNEL|BILLS|FRIENDSHIP|NORTHEAST|NAME_RATER))|ROUTE_44$|ICE_PATH|MAHOGANY($|_SOUVENIR)|BELL_TOWER_1F|NEW_BARK$|OLIVINE$|CIANWOOD$)/;
/** HeartGold's own people at the edges: Bell Tower's sage, the Cliff Edge Gate's workmen, the Battle Frontier's man and the port's sailor. */
const EDGES = ['D17R0101_001', 'D48R0101_001', 'D48R0101_002', 'W40R0101_000', 'P01R0101_000'].map((l) => `hgss:scr_seq_${l}`);
const SEVEN = ['ZEPHYR', 'HIVE', 'PLAIN', 'FOG', 'STORM', 'MINERAL', 'GLACIER'].map((b) => `hgss:BADGE_${b}` as Id);
const HM07 = 'platinum:ITEM_HM07' as Id;

type Save = ReturnType<typeof savedGame>;
const at = (save: Save, zone: string, x: number, z: number, facing: 'up' | 'down' | 'left' | 'right'): Save => {
  const s = structuredClone(save);
  s.state.player = { zone: `hgss:MAP_${zone}` as Id, x, z, y: 0, facing };
  delete s.state.partyFollower;
  return s;
};
const count = (save: Save['state'], item: string) => Object.values(save.bag).flat().filter((i) => i.item === item).reduce((n, i) => n + i.count, 0);

describe.skipIf(!JOHTO_ROMS)('Johto J9: Route 44 and the Ice Path (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  for (const file of ['j9-route44.replay', 'j9-icepath.replay'])
    for (const seed of SEEDS)
      it(`${file}: seed ${seed}, with save round trips`, async () => {
        const { game, result, battles } = await playJohto(file, seed);
        console.log(`${file} seed ${seed}: ${result.ticks} ticks, ${result.assertions} asserts; battles ${battles.map((b) => b.levels.join('/')).join(', ')}; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
        expect(result.error).toBeUndefined();
        expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
        expectJohtoStubs(game, STUBS);
        expect(game.state.player.zone).toBe('hgss:MAP_ICE_PATH_1F');
      }, 900_000);

  it("Route 44's trainers stand at the band", () => {
    const { registries } = johtoGame(1);
    const trainers = registries.zones.get('hgss:MAP_ROUTE_44' as Id)!.events.objects.flatMap((o) => (o.trainer ? [o.trainer.id] : []));
    expect(trainers).toHaveLength(7);
    for (const id of trainers) expect(Math.max(...levelledTrainer(registries, [...SEVEN], registries.trainers.get(id)!).party.map((m) => m.level)), id).toBe(59);
  });

  it('a boulder lies below its hole once it fell, and the player may fall after it', async () => {
    const save = savedGame(await playedEnd('j9-icepath.replay'));
    const { game: below } = await playedFrom(at(save, 'ICE_PATH_B2F', 24, 10, 'left'), 'until idle', 'arrival');
    const boulders = below.state.objects.filter((o) => o.zone === below.state.player.zone && o.localId < 4).map((o) => [o.x, o.z]);
    expect(boulders).toEqual([[12, 13], [11, 21], [19, 10], [20, 22]]);
    const { game } = await playedFrom(at(save, 'ICE_PATH_B1F', 11, 9, 'down'), 'until idle\n+0 press down\nuntil state player.zone "hgss:MAP_ICE_PATH_B2F" 1200\n+0 release down\nadvance text 3000\nuntil idle 1200', 'arrival');
    expect(game.state.player).toMatchObject({ x: 12, z: 12 });
    // Without its boulder's fall the hole is open all the same.
    const { game: early } = await playedFrom(at(savedGame(await playedEnd('j9-route44.replay')), 'ICE_PATH_B1F', 18, 8, 'up'), 'until idle\n+0 press up\nuntil state player.zone "hgss:MAP_ICE_PATH_B2F" 1200\n+0 release up\nuntil idle 1200', 'arrival');
    expect(early.state.objects.filter((o) => o.zone === early.state.player.zone && o.localId < 4)).toEqual([]);
  }, 300_000);

  it('Waterfall: a trainer who has it from Sinnoh hands the one on the ice back', async () => {
    const save = at(savedGame(await playedEnd('j9-route44.replay')), 'ICE_PATH_1F', 46, 10, 'right');
    const take = 'until idle\n+1 press a\n+1 release a\nadvance text 3000\nuntil idle 900';
    const { game: gift } = await playedFrom(save, take, 'arrival');
    expect([count(gift.state, HM07), gift.state.vars['hgss:VAR_UNK_4100' as Id] ?? 0]).toEqual([1, 0]);
    save.state.bag.tmhms!.push({ item: HM07, count: 1 });
    const { game: own } = await playedFrom(save, take, 'arrival');
    expect([count(own.state, HM07), own.state.vars['hgss:VAR_UNK_4100' as Id]]).toEqual([1, 1]);
    // Its owner stops nobody any more.
    const { game: past } = await playedFrom(at(savedGame(own), 'ICE_PATH_1F', 46, 6, 'right'), 'until idle\n+0 press right\nuntil position 49 6 600\n+0 release right\nuntil idle', 'arrival');
    expect(past.state.player.x).toBeGreaterThanOrEqual(49);
  }, 300_000);

  it('no way past the edges on foot or by Surf, with every tree and boulder gone, and a way back from every place reached', () => {
    const lighthouse = (tile: string) => `hgss:MAP_OLIVINE_LIGHTHOUSE_${tile}`;
    const ice = (tile: string) => `hgss:MAP_ICE_PATH_${tile}`;
    const walk = johtoWalk(johtoGame(1).registries, EDGES, {
      [lighthouse('4F|16|9')]: lighthouse('EXTERIOR|15|3'),
      [lighthouse('LIGHT_ROOM|8|4')]: lighthouse('1F|8|5'),
      // The boulders' holes.
      [ice('B1F|11|10')]: ice('B2F|12|12'),
      [ice('B1F|10|18')]: ice('B2F|10|21'),
      [ice('B1F|18|7')]: ice('B2F|20|10'),
      [ice('B1F|19|19')]: ice('B2F|21|23'),
    });
    for (const surf of [false, true, 'whirlpools'] as const) {
      const tiles = walk.flood(surf);
      const zones = [...walk.zonesOf(tiles)];
      console.log(`J9 walk: ${tiles.size} tiles${surf === true ? ' with Surf' : surf ? ' with Whirlpool too' : ' on foot'}`);
      const reached = ['GOLDENROD_RADIO_TOWER_5F', 'GOLDENROD_TUNNEL_WAREHOUSE', 'GOLDENROD_DEPARTMENT_STORE_BASEMENT', 'MAHOGANY_GYM_LEADER_ROOM', 'TEAM_ROCKET_HEADQUARTERS_B3F', ...(surf ? ['CIANWOOD_GYM', 'ROUTE_44', 'ICE_PATH_1F', 'ICE_PATH_B1F', 'ICE_PATH_B2F', 'ICE_PATH_B3F'] : []), ...(surf === 'whirlpools' ? ['WHIRL_ISLANDS_B3F'] : [])];
      expect(zones).toEqual(expect.arrayContaining(reached.map((n) => `hgss:MAP_${n}`)));
      expect(zones.filter((z) => /ROUTE_4[5-8]$|BLACKTHORN|DRAGONS_DEN|SS_AQUA_\d|MAP_BATTLE_FRONTIER|SAFARI|NATIONAL_PARK|POKEATHLON|BELL_TOWER_\d*[02-9]F|GAME_CORNER|GLOBAL_TERMINAL/.test(z))).toEqual([]);
      expect(walk.stranded(tiles, surf)).toEqual([]);
    }
  }, 300_000);

  it("Bell Tower's sage keeps the stairs shut, with the Rainbow Wing too", async () => {
    for (const [file, text] of [['j8-glacier.replay', ''], ['j9-takeover.replay', '+0 assert text johto:Text_BellTowerWing 0\n']] as const) {
      const save = savedGame(await playedEnd(file));
      const game = johtoGame(1);
      game.load(save);
      const stair = game.registries.zones.get('hgss:MAP_BELL_TOWER_1F' as Id)!.events.coords.find((c) => c.label === 'johto:Edge_BellTowerNorth')!;
      const { game: shut } = await playedFrom(at(save, 'BELL_TOWER_1F', stair.x, stair.z + 1, 'up'), `until idle\n+0 press up\nuntil message 600\n+0 release up\n${text}advance text 3000\nuntil idle 900`, 'arrival');
      expect(shut.state.player, file).toMatchObject({ x: stair.x, z: stair.z + 1 });
    }
  }, 300_000);

  it('every person and sign of the zones J9 opens or changes runs to its end, before, during and after: no throw, no scene stuck', async () => {
    // Whole battles.
    const battles = ['hgss:scr_seq_D23R0104_007', 'hgss:scr_seq_D23R0105_000', 'hgss:scr_seq_D23R0106_001', 'hgss:scr_seq_T28GYM0101_000'];
    for (const file of ['j8-rockets.replay', 'j9-call.replay', 'j9-petrel.replay', 'j9-underground.replay', 'j9-takeover.replay', 'j9-icepath.replay']) {
      const game = await playedEnd(file);
      const { talked, stuck } = talkSweep(game, ZONES, battles);
      console.log(`J9 talk sweep after ${file}: ${talked} scripts; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
      expect(stuck).toEqual([]);
      expect(game.log.report().map((s) => s.key).filter((k) => !STUBS.includes(k))).toEqual([]);
    }
  }, 900_000);
});
