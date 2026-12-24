/**
 * Johto J7 headless (docs/research/johto-expansion.md §4; both ROMs): Olivine City, Cianwood City and two badges.
 *
 * - `j7-olivine`: Route 38, Baoba, Moomoo Farm's Miltank, the rival, Olivine's Center.
 * - `j7-lighthouse`: up the Lighthouse, by the window's fall and the balcony, to Jasmine and Ampharos; down by the lift.
 * - `j7-storm`: over the sea to Cianwood: the SecretPotion, Eusine, Chuck's Gym with its winch, the Storm Badge, Fly.
 * - `j7-mineral`: Ampharos well again, Jasmine's Gym, the Mineral Badge.
 * - The leaders' levels, the shelves of the Mart and the pharmacy, the givers for a trainer who has their gift, Chuck
 *   under his waterfall, Cianwood before the Lighthouse, a whirlpool's roar.
 * - A search on foot and by Surf, with every tree and boulder gone: no way past the edges, and always a way back.
 * - A J6 save (the expansion at 0.6.0) goes on into J7; every person and sign of the zones J7 opens runs to its end.
 */
import { describe, expect, it } from 'vitest';
import { levelledTrainer, type AppView } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { expectJohtoStubs, johtoGame, playedEnd, playedFrom, playedTo, playJohto, readJohtoReplay, savedGame, talkSweep } from '../johto-game.ts';
import { johtoWalk } from '../johto-walk.ts';
import { DETERMINISM } from '../replay.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { SEEDS } from '../soak.ts';

/** The stubs on J7's path: J1's (see johto-trip.rom.test.ts). */
const STUBS = ['battle:wild-flee', 'cmd:hg_cmd_599', 'cmd:mom_gift_check', 'cmd:mystery_gift', 'cmd:nop_var490'];
/** What J7 opens: Routes 38 to 41, Olivine City and its pier, Cianwood City, and the gate the workmen keep shut. */
const ZONES = /^hgss:MAP_(ROUTE_38($|_ECRUTEAK)|ROUTE_39|ROUTE_4[01]$|(OLIVINE|CIANWOOD)(?!_POKECENTER_B1F)|SS_AQUA_OLIVINE_PORT_EXTERIOR|CLIFF_EDGE_GATE)/;
/** HeartGold's own people at the edges: Bell Tower's sage, the Cliff Edge Gate's workmen, the Battle Frontier's man and the port's sailor. */
const EDGES = ['D17R0101_001', 'D48R0101_001', 'D48R0101_002', 'W40R0101_000', 'P01R0101_000'].map((l) => `hgss:scr_seq_${l}`);
const lighthouse = (tile: string) => `hgss:MAP_OLIVINE_LIGHTHOUSE_${tile}`;
const FOUR = ['ZEPHYR', 'HIVE', 'PLAIN', 'FOG'].map((b) => `hgss:BADGE_${b}` as Id);
const STORM = 'hgss:BADGE_STORM' as Id;
const JASMINE = 'hgss:VAR_SCENE_LIGHTHOUSE_JASMINE' as Id;
const TALK = '+1 press a\n+1 release a\n';

type Save = ReturnType<typeof savedGame>;
const at = (save: Save, zone: string, x: number, z: number, facing: 'up' | 'down' | 'left' | 'right'): Save => {
  const s = structuredClone(save);
  s.state.player = { zone: `hgss:MAP_${zone}` as Id, x, z, y: 0, facing };
  delete s.state.partyFollower;
  return s;
};
const count = (save: Save['state'], item: string) => Object.values(save.bag).flat().filter((i) => i.item === `platinum:ITEM_${item}`).reduce((n, i) => n + i.count, 0);

/** The shelf a clerk sells. */
function shelf(save: Save, zone: string, label: string): string {
  const game = johtoGame(1);
  game.load(at(save, zone, 5, 8, 'up'), 'arrival');
  savedGame(game);
  game.scripts.start({ label: `hgss:scr_seq_${label}` as Id, lastTalked: 0, source: 'object', zone: `hgss:MAP_${zone}` as Id });
  for (let t = 0; t < 2000 && game.app()?.app !== 'mart'; t++) {
    if (t % 8 === 0) game.press('a');
    if (t % 8 === 1) game.release('a');
    game.tick();
  }
  return (game.app() as Extract<AppView, { app: 'mart' }>).rows.map((r) => r.item.replace('platinum:ITEM_', '')).join(' ');
}

describe.skipIf(!JOHTO_ROMS)('Johto J7: Olivine, Cianwood, and the Storm and Mineral Badges (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  for (const file of ['j7-olivine.replay', 'j7-lighthouse.replay', 'j7-storm.replay', 'j7-mineral.replay'])
    for (const seed of SEEDS)
      it(`${file}: seed ${seed}, with save round trips`, async () => {
        const { game, result, battles } = await playJohto(file, seed);
        console.log(`${file} seed ${seed}: ${result.ticks} ticks, ${result.assertions} asserts; battles ${battles.map((b) => b.levels.join('/')).join(', ')}; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
        expect(result.error).toBeUndefined();
        expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
        expectJohtoStubs(game, STUBS);
        expect(game.state.badges.includes(STORM)).toBe(/storm|mineral/.test(file));
        expect(game.state.badges.includes('hgss:BADGE_MINERAL' as Id)).toBe(file === 'j7-mineral.replay');
      }, 900_000);

  it('Chuck and Jasmine stand 5 above their bands with their stronger parties', () => {
    const { registries } = johtoGame(1);
    const party = (badges: readonly Id[], t: string) => levelledTrainer(registries, [...badges], registries.trainers.get(`hgss:TRAINER_${t}` as Id)!).party;
    const best = (badges: readonly Id[], t: string) => Math.max(...party(badges, t).map((m) => m.level));
    for (const [badges, t, level] of [[FOUR, 'LEADER_CHUCK_CHUCK', 58], [[...FOUR, STORM], 'LEADER_JASMINE_JASMINE', 60]] as const) {
      console.log(`${t}: ${JSON.stringify(party(badges, t).map((m) => [m.species, m.level]))}`);
      expect(best(badges, t)).toBe(level);
      expect(party(badges, t).length).toBeGreaterThan(3);
    }
    for (const t of ['BLACK_BELT_YOSHI', 'SAILOR_HUEY', 'POKEFAN_M_DEREK', 'SWIMMER_M_SIMON', 'MYSTERY_MAN_EUSINE']) expect(best(FOUR, t), t).toBe(53);
  });

  it("Olivine's Mart and Cianwood's pharmacy: their shelves; no SecretPotion before Jasmine has asked for it", async () => {
    const save = savedGame(await playedEnd('j7-lighthouse.replay'));
    expect([shelf(save, 'OLIVINE_POKEMART', 'T26FS0101_000'), shelf(save, 'OLIVINE_POKEMART', 'T26FS0101_003')]).toEqual([
      'POKE_BALL GREAT_BALL POTION SUPER_POTION REVIVE ANTIDOTE PARLYZ_HEAL AWAKENING BURN_HEAL ICE_HEAL ESCAPE_ROPE REPEL SUPER_REPEL',
      'HEART_MAIL HEAL_BALL NET_BALL',
    ]);
    save.state.vars[JASMINE] = 0;
    expect(shelf(save, 'CIANWOOD_PHARMACY', 'T24R0501_000')).toBe('POTION SUPER_POTION HYPER_POTION FULL_HEAL REVIVE');
  }, 300_000);

  it('a trainer who has the Seal Case, the Good Rod and Fly from Sinnoh gets a line, not a second one', async () => {
    // The farm with Miltank well and the twin not yet thanked.
    const farm = savedGame(await playedEnd('j7-olivine.replay'));
    expect(count(farm.state, 'SEAL_CASE')).toBe(1);
    delete farm.state.flags['hgss:FLAG_UNK_100' as Id];
    const { game: twin } = await playedFrom(at(farm, 'ROUTE_39_MOOMOO_FARM_STABLE', 6, 6, 'up'), `until idle\n${TALK}until message 300\nadvance text 1800\nuntil idle 900`, 'arrival');
    expect(count(twin.state, 'SEAL_CASE')).toBe(1);
    expect(twin.state.flags['hgss:FLAG_UNK_100' as Id]).toBeTruthy();

    const house = at(savedGame(await playedEnd('j7-olivine.replay')), 'OLIVINE_NORTHWEST_HOUSE', 5, 6, 'up');
    const talk = `until idle\n${TALK}until message 300\nadvance text 1800\n`;
    const { game: rod } = await playedFrom(house, `${talk}until yesno 600\n${TALK}advance text 1800\nuntil idle 900`, 'arrival');
    expect(count(rod.state, 'GOOD_ROD')).toBe(1);
    house.state.bag.key_items!.push({ item: 'platinum:ITEM_GOOD_ROD' as Id, count: 1 });
    const { game: own } = await playedFrom(house, `${talk}until idle 900`, 'arrival');
    expect(count(own.state, 'GOOD_ROD')).toBe(1);

    const storm = readJohtoReplay('j7-storm.replay');
    const cut = storm.indexOf('# out of the Gym');
    const won = savedGame(await playedTo(storm.slice(0, cut)));
    won.state.bag.tmhms!.push({ item: 'platinum:ITEM_HM02' as Id, count: 1 });
    const { game: fly } = await playedFrom(won, `until idle\n${storm.slice(cut, storm.indexOf('# and to the Pokemon Center'))}`);
    expect(count(fly.state, 'HM02')).toBe(1);
    expect(fly.state.vars['hgss:VAR_UNK_4116' as Id]).toBe(2);
  }, 600_000);

  it('Chuck does not battle under his waterfall: the winch comes first', async () => {
    const save = savedGame(await playedEnd('j7-lighthouse.replay'));
    const { game } = await playedFrom(at(save, 'CIANWOOD_GYM', 13, 11, 'up'), `until idle\n${TALK}until message 300\nadvance text 1800\nuntil idle 900`, 'arrival');
    expect(game.state.badges).not.toContain(STORM);
    expect(game.state.mapFeatures).toMatchObject({ kind: 'cianwood-gym', winch: false });
  }, 300_000);

  it("a whirlpool roars, by HeartGold's own script, and lets nobody through", async () => {
    const save = at(savedGame(await playedEnd('j7-storm.replay')), 'ROUTE_41', 217, 332, 'left');
    save.state.playerState = 'surf';
    const { game } = await playedFrom(save, `until idle\n+0 press left\n+30 release left\nuntil idle\n${TALK}until message 300`, 'arrival');
    expect(game.state.player).toMatchObject({ x: 217, z: 332 });
    expect(game.scripts.view().message!.text).toBe(game.registries.texts.get('hgss:msg_0211_00031' as Id)!.text);
  }, 300_000);

  it('no way past the edges on foot or by Surf, with every tree and boulder gone, and a way back from every place reached', () => {
    // The Lighthouse: the fourth floor's window is a fall to the balcony, and Jasmine opens the lift down from her room.
    const walk = johtoWalk(johtoGame(1).registries, EDGES, {
      [lighthouse('4F|16|9')]: lighthouse('EXTERIOR|15|3'),
      [lighthouse('LIGHT_ROOM|8|4')]: lighthouse('1F|8|5'),
    });
    for (const surf of [false, true]) {
      const tiles = walk.flood(surf);
      const zones = [...walk.zonesOf(tiles)];
      expect(zones).toEqual(expect.arrayContaining(['ECRUTEAK_GYM', 'BURNED_TOWER_B1F', 'OLIVINE_GYM', 'ROUTE_40', ...(surf ? ['ROUTE_41', 'CIANWOOD', 'CIANWOOD_GYM'] : [])].map((z) => `hgss:MAP_${z}`)));
      expect(zones).toContain(lighthouse('LIGHT_ROOM'));
      expect(zones.filter((z) => /ROUTE_4[2-8]$|SS_AQUA_\d|WHIRL_ISLAND|MAP_BATTLE_FRONTIER|SAFARI|NATIONAL_PARK|POKEATHLON|BELL_TOWER_\d*[02-9]F|GAME_CORNER|GLOBAL_TERMINAL/.test(z))).toEqual([]);
      expect(walk.stranded(tiles, surf)).toEqual([]);
      console.log(`J7 walk: ${tiles.size} tiles${surf ? ' with Surf' : ' on foot'}`);
    }
  }, 300_000);

  it('a J6 save goes on through the gatehouse J6 kept shut', async () => {
    const save = at(savedGame(await playedEnd('j6-fog.replay')), 'ROUTE_38_ECRUTEAK_GATEHOUSE', 6, 7, 'left');
    save.state.packs.find((p) => p.id === 'johto')!.version = '0.6.0';
    const { game, change } = await playedFrom(save, 'until idle\n+0 press left\nuntil state player.zone "hgss:MAP_ROUTE_38" 600\n+0 release left\nuntil idle 900', 'arrival');
    expect(change.updated).toEqual(['johto@0.6.0→0.7.0']);
    expect(game.state.player.zone).toBe('hgss:MAP_ROUTE_38');
  }, 600_000);

  it('every person and sign of the zones J7 opens runs to its end, before each badge and after: no throw, no scene stuck', async () => {
    // The S.S. Aqua's sailor stands past the port's shut hall. Jasmine is a whole battle before her badge (j7-mineral).
    const sailor = 'hgss:scr_seq_P01R0102_000';
    for (const [file, skip] of [
      ['j6-fog.replay', []],
      ['j7-lighthouse.replay', []],
      ['j7-storm.replay', ['hgss:scr_seq_T26GYM0101_000']],
      ['j7-mineral.replay', []],
    ] as const) {
      const game = await playedEnd(file);
      const { talked, stuck } = talkSweep(game, ZONES, [sailor, ...skip]);
      console.log(`J7 talk sweep after ${file}: ${talked} scripts; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
      expect(talked).toBeGreaterThan(70);
      expect(stuck).toEqual([]);
      expect(game.log.report().map((s) => s.key).filter((k) => !STUBS.includes(k))).toEqual([]);
    }
  }, 900_000);
});
