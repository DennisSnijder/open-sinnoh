/**
 * Johto J1 to J11 as a map, headless (docs/research/johto-expansion.md §4; both ROMs).
 *
 * - A search on foot, by Surf, over the whirlpools and up and down the falls over all of J1 to J11, with every tree, boulder and
 *   person gone: no way past the edges, and always a way back.
 * - Blackthorn Gym's gondolas in every state a player can bring them to: always a way out.
 * - Every person and sign of the zones J10 opens or changes runs to its end, before, during and after.
 */
import type { GameState } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { describe, expect, it } from 'vitest';
import type { FeatureHost } from '../../packages/world/src/gyms/feature.ts';
import { BlackthornGym, initMapFeatures } from '../../packages/world/src/gyms/index.ts';
import { johtoGame, playedEnd, talkSweep } from '../johto-game.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { johtoWalk } from '../johto-walk.ts';

const STUBS = ['battle:wild-flee', 'cmd:hg_cmd_599', 'cmd:mom_gift_check', 'cmd:mystery_gift', 'cmd:nop_var490', 'duplicate-local-id'];
/** What J10 opens or changes. */
const ZONES = /^hgss:MAP_(BLACKTHORN(?!_POKECENTER_B1F)|DRAGONS_DEN|ROUTE_4[56]|DARK_CAVE|NEW_BARK($|_ELMS)|ECRUTEAK($|_DANCE|_BELL|_POKECENTER_1F)|BELLCHIME|BELL_TOWER|MOUNT_MORTAR|WHIRL_ISLANDS|GOLDENROD_RADIO_TOWER_5F)/;
/** HeartGold's own people at the edges: the Cliff Edge Gate's workmen, the Battle Frontier's man and the port's sailor. */
const EDGES = ['D48R0101_001', 'D48R0101_002', 'W40R0101_000', 'P01R0101_000'].map((l) => `hgss:scr_seq_${l}`);

describe.skipIf(!JOHTO_ROMS)('Johto J1 to J11: the whole map (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  it('no way past the edges on foot or over water, with every tree and boulder gone, and a way back from every place reached', () => {
    const lighthouse = (tile: string) => `hgss:MAP_OLIVINE_LIGHTHOUSE_${tile}`;
    const road = (tile: string) => `hgss:MAP_VICTORY_ROAD_${tile}`;
    const ice = (tile: string) => `hgss:MAP_ICE_PATH_${tile}`;
    const { registries } = johtoGame(1);
    const walk = johtoWalk(registries, EDGES, {
      [lighthouse('4F|16|9')]: lighthouse('EXTERIOR|15|3'),
      [lighthouse('LIGHT_ROOM|8|4')]: lighthouse('1F|8|5'),
      [ice('B1F|11|10')]: ice('B2F|12|12'),
      [ice('B1F|10|18')]: ice('B2F|10|21'),
      [ice('B1F|18|7')]: ice('B2F|20|10'),
      [ice('B1F|19|19')]: ice('B2F|21|23'),
      [road('3F|55|42')]: road('2F|57|42'),
      [road('3F|26|38')]: road('2F|28|38'),
      [road('3F|29|44')]: road('2F|31|44'),
      [road('3F|20|18')]: road('2F|22|17'),
      [road('3F|56|28')]: road('2F|58|28'),
    });
    for (const surf of [false, true, 'whirlpools', 'waterfalls'] as const) {
      const tiles = walk.flood(surf);
      const zones = [...walk.zonesOf(tiles)];
      console.log(`Johto walk (${surf === false ? 'on foot' : surf === true ? 'Surf' : surf}): ${tiles.size} tiles, ${zones.length} zones`);
      const reached = [
        'ROUTE_46', 'BELL_TOWER_ROOF', 'ECRUTEAK_DANCE_THEATER',
        ...(surf ? ['BLACKTHORN_GYM', 'DRAGONS_DEN', 'ROUTE_45', 'DARK_CAVE_ROUTE_45_SIDE', 'ROUTE_27'] : []),
        ...(surf === 'whirlpools' || surf === 'waterfalls' ? ['DRAGONS_DEN_SHRINE', 'WHIRL_ISLANDS_B3F_LUGIA_CAVE'] : []),
        ...(surf === 'waterfalls' ? ['MOUNT_MORTAR_2F', 'ROUTE_26', 'ROUTE_26_WEEK_SIBLINGS_HOUSE', 'VICTORY_ROAD_3F', 'INDIGO_PLATEAU', 'POKEMON_LEAGUE_WILL_ROOM'] : []),
      ];
      expect(reached.filter((n) => !zones.includes(`hgss:MAP_${n}`)), String(surf)).toEqual([]);
      expect(zones.filter((z) => /ROUTE_(2[28]|4[78])$|MT_SILVER|SS_AQUA_\d|MAP_BATTLE_FRONTIER|SAFARI|NATIONAL_PARK|POKEATHLON|GAME_CORNER|GLOBAL_TERMINAL/.test(z)), String(surf)).toEqual([]);
      // The League is behind Tohjo Falls; a scene, not a step, leads through each of the four's doors (`j11-league`).
      if (surf !== 'waterfalls') expect(zones.filter((z) => /ROUTE_26|VICTORY|INDIGO|LEAGUE/.test(z)), String(surf)).toEqual([]);
      expect(walk.stranded(tiles, surf), String(surf)).toEqual([]);
      // Whitney behind the low walls of her Gym, and the two others whose Gyms have some.
      for (const gym of ['GOLDENROD', 'ECRUTEAK', ...(surf ? ['CIANWOOD'] : [])]) {
        const zone = registries.zones.get(`hgss:MAP_${gym}_GYM` as Id)!;
        const { x, z } = zone.events.objects.find((o) => String(o.sprite).includes('GSLEADER'))!;
        expect([...tiles].some((t) => t.startsWith(`${zone.id}|${x}|${z + 1}|`)), `${gym}, ${String(surf)}`).toBe(true);
      }
    }
  }, 300_000);

  it("Blackthorn Gym: from every place and turn of the gondolas a player can reach, a way to the door or a pad back to it", () => {
    const { grid } = johtoWalk(johtoGame(1).registries).space('hgss:MAP_BLACKTHORN_GYM');
    const state = { mapFeatures: null } as unknown as GameState;
    initMapFeatures(state, null as never, 'blackthorn-gym');
    const slot = state.mapFeatures as Extract<GameState['mapFeatures'], { kind: 'blackthorn-gym' }>;
    const hero = { x: 13, z: 81 };
    const gym = new BlackthornGym({
      state,
      zone: () => ({ id: 'hgss:MAP_BLACKTHORN_GYM' }),
      hero: () => hero,
      behaviour: (x: number, z: number) => grid.behaviour(x, z),
      blocked: (x: number, z: number) => grid.blocked(x, z),
      carryPlayer: () => {},
      placePlayer: (x: number, z: number) => Object.assign(hero, { x, z }),
      sound: { playNative: () => {}, stopNative: () => {} },
    } as unknown as FeatureHost);
    const key = () => JSON.stringify([hero.x, hero.z, ...slot.gondolas.map((g) => [g.x, g.z, g.turn])]);
    // The three pads that lead back to the door, and Clair's place in front of her.
    const pads = new Set(['5,9', '23,41', '3,62']);
    const seen = new Map<string, string[]>([[key(), []]]);
    const out: string[] = [];
    let clair = false;
    for (const at of seen.keys()) {
      const [x, z, ...gondolas] = JSON.parse(at) as [number, number, ...[number, number, number][]];
      if (pads.has(`${x},${z}`) || z >= 81) {
        out.push(at);
        if (pads.has(`${x},${z}`)) continue;
      }
      if (z <= 5) clair = true;
      for (const [dx, dz] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
        Object.assign(hero, { x, z });
        gondolas.forEach(([x, z, turn], i) => Object.assign(slot.gondolas[i]!, { x, z, turn }));
        const [nx, nz] = [x + dx, z + dz];
        if (nz > 86 || gym.collides(nx, nz)) continue;
        Object.assign(hero, { x: nx, z: nz });
        gym.stepped();
        while (gym.busy()) gym.step();
        const to = key();
        if (!seen.has(to)) seen.set(to, []);
        seen.get(to)!.push(at);
      }
    }
    expect(clair).toBe(true);
    const free = new Set(out);
    for (const at of free) for (const from of seen.get(at)!) free.add(from);
    console.log(`Blackthorn Gym: ${seen.size} states`);
    expect([...seen.keys()].filter((s) => !free.has(s))).toEqual([]);
  }, 120_000);

  it('every person and sign of the zones J10 opens or changes runs to its end, before, during and after: no throw, no scene stuck', async () => {
    // Whole battles.
    const battles = ['T30GYM0101_000', 'T27R0501_007', 'D17R0110_000', 'D40R0107_000', 'D42R0104_000'].map((l) => `hgss:scr_seq_${l}` as Id);
    for (const file of ['j9-takeover.replay', 'j9-icepath.replay', 'j10-gym.replay', 'j10-den.replay', 'j10-ring.replay', 'j10-bell.replay', 'j10-hooh.replay', 'j10-wing.replay', 'j10-lugia.replay']) {
      const game = await playedEnd(file);
      // The shrine asks its questions of whoever comes in without the Badge, until they are right; and nobody enters the
      // theater between Elm's present and the rival's word before its door.
      const shut = !game.state.badges.includes('hgss:BADGE_RISING' as Id) ? 'DRAGONS_DEN_SHRINE' : file === 'j10-ring.replay' ? 'ECRUTEAK_DANCE_THEATER' : null;
      const zones = shut ? new RegExp(ZONES.source.replace('MAP_', `MAP_(?!${shut})`)) : ZONES;
      const { talked, stuck } = talkSweep(game, zones, battles);
      console.log(`J10 talk sweep after ${file}: ${talked} scripts; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
      expect(stuck).toEqual([]);
      expect(game.log.report().map((s) => s.key).filter((k) => !STUBS.includes(k))).toEqual([]);
    }
  }, 900_000);
});
