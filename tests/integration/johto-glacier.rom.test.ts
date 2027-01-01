/**
 * Johto J8 headless (docs/research/johto-expansion.md §4; both ROMs): Mahogany, the Lake of Rage and the Glacier Badge.
 *
 * - `j8-route42`: Route 42 with the hiker's Strength and Suicune, to Mahogany Town.
 * - `j8-lake`: Route 43 and its toll, the red Gyarados, Lance.
 * - `j8-hideout`, `j8-rockets`: Team Rocket's hideout under the souvenir shop, to Whirlpool's HM.
 * - `j8-glacier`: Mahogany's Gym with its ice blocks, the Glacier Badge.
 * - The leader's and the Rockets' levels, Lance beside the player, the shelves, the givers, the lake at low water, the
 *   whirlpools with and without the badge.
 * - A search on foot and by Surf, with every tree and boulder gone: no way past the edges, and always a way back.
 * - A J7 save (the expansion at 0.7.0) goes on into J8; every person and sign of the zones J8 opens runs to its end.
 */
import { describe, expect, it } from 'vitest';
import { levelledTrainer, type AppView } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { expectJohtoStubs, johtoGame, playedEnd, playedFrom, playJohto, savedGame, talkSweep } from '../johto-game.ts';
import { johtoWalk } from '../johto-walk.ts';
import { DETERMINISM } from '../replay.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { SEEDS } from '../soak.ts';

/** The stubs on J8's path: J7's, and the hideout's own second grunt, added while the first still stands there. */
const STUBS = ['battle:wild-flee', 'cmd:hg_cmd_599'];
/** The alarm of the hideout's Persian sends its second grunt in twice. */
const HIDEOUT_STUBS = [...STUBS, 'duplicate-local-id'];
/** What J8 opens. */
const ZONES = /^hgss:MAP_(ROUTE_4[23]($|_)|MOUNT_MORTAR|MAHOGANY(?!_POKECENTER_B1F)|LAKE_OF_RAGE|TEAM_ROCKET_HEADQUARTERS|WHIRL_ISLANDS?)/;
/**
 * HeartGold's own people at the edges: Bell Tower's sage, the Cliff Edge Gate's workmen, the Battle Frontier's man, the port's sailor and the
 * RageCandyBar man before Route 44.
 */
const EDGES = ['D17R0101_001', 'D48R0101_001', 'D48R0101_002', 'W40R0101_000', 'P01R0101_000', 'T28_000', 'T28_001'].map((l) => `hgss:scr_seq_${l}`);
const SIX = ['ZEPHYR', 'HIVE', 'PLAIN', 'FOG', 'STORM', 'MINERAL'].map((b) => `hgss:BADGE_${b}` as Id);
const GLACIER = 'hgss:BADGE_GLACIER' as Id;
const TALK = '+1 press a\n+1 release a\n';

type Save = ReturnType<typeof savedGame>;
const at = (save: Save, zone: string, x: number, z: number, facing: 'up' | 'down' | 'left' | 'right'): Save => {
  const s = structuredClone(save);
  s.state.player = { zone: `hgss:MAP_${zone}` as Id, x, z, y: 0, facing };
  delete s.state.partyFollower;
  return s;
};
const count = (save: Save['state'], item: string) => Object.values(save.bag).flat().filter((i) => i.item === item).reduce((n, i) => n + i.count, 0);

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

describe.skipIf(!JOHTO_ROMS)('Johto J8: Mahogany, the Lake of Rage, Team Rocket\'s hideout and the Glacier Badge (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  for (const file of ['j8-route42.replay', 'j8-lake.replay', 'j8-hideout.replay', 'j8-rockets.replay', 'j8-glacier.replay'])
    for (const seed of SEEDS)
      it(`${file}: seed ${seed}, with save round trips`, async () => {
        const { game, result, battles } = await playJohto(file, seed);
        console.log(`${file} seed ${seed}: ${result.ticks} ticks, ${result.assertions} asserts; battles ${battles.map((b) => b.levels.join('/')).join(', ')}; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
        expect(result.error).toBeUndefined();
        expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
        expectJohtoStubs(game, /j8-(route42|lake)/.test(file) ? STUBS : HIDEOUT_STUBS);
        expect(game.state.badges.includes(GLACIER)).toBe(file === 'j8-glacier.replay');
      }, 900_000);

  it('Pryce stands 5 above his band with his stronger party, the rest at it', () => {
    const { registries } = johtoGame(1);
    const party = (t: string) => levelledTrainer(registries, [...SIX], registries.trainers.get(`hgss:TRAINER_${t}` as Id)!).party;
    const best = (t: string) => Math.max(...party(t).map((m) => m.level));
    console.log(`Pryce: ${JSON.stringify(party('LEADER_PRYCE_PRYCE').map((m) => [m.species, m.level]))}`);
    expect(best('LEADER_PRYCE_PRYCE')).toBe(62);
    expect(party('LEADER_PRYCE_PRYCE')).toHaveLength(6);
    for (const t of ['EXECUTIVE_PETREL_PETREL_2', 'EXECUTIVE_ARIANA_ARIANA_2', 'PKMN_TRAINER_LANCE_LANCE', 'TEAM_ROCKET_GRUNT_16', 'FISHERMAN_TULLY', 'SKIER_JILL', 'BLACK_BELT_KIYO']) expect(best(t), t).toBe(57);
  });

  it("the souvenir shop's shelves, before the hideout is cleared and after", async () => {
    const before = savedGame(await playedEnd('j8-route42.replay'));
    const after = savedGame(await playedEnd('j8-rockets.replay'));
    expect([shelf(before, 'MAHOGANY_SOUVENIR_SHOP', 'D35R0101_002'), shelf(after, 'MAHOGANY_SOUVENIR_SHOP', 'D35R0101_004')]).toEqual([
      'TINYMUSHROOM POKE_BALL POTION',
      'GREAT_BALL SUPER_POTION HYPER_POTION ANTIDOTE PARLYZ_HEAL SUPER_REPEL REVIVE AIR_MAIL',
    ]);
  }, 300_000);

  it("the hiker's Strength: a trainer who has it from Sinnoh gets a line, not a second one", async () => {
    const save = at(savedGame(await playedEnd('j7-mineral.replay')), 'ROUTE_42', 432, 175, 'right');
    const walk = 'until idle\n+0 press right\nuntil message 600\n+0 release right\nadvance text 3000\nuntil idle 900';
    const { game: gift } = await playedFrom(save, walk, 'arrival');
    expect(count(gift.state, 'platinum:ITEM_HM04')).toBe(1);
    save.state.bag.tmhms!.push({ item: 'platinum:ITEM_HM04' as Id, count: 1 });
    const { game: own } = await playedFrom(save, walk, 'arrival');
    expect(count(own.state, 'platinum:ITEM_HM04')).toBe(1);
    for (const game of [gift, own]) expect(game.state.vars['hgss:VAR_UNK_4091' as Id]).toBe(1);
  }, 300_000);

  it('the Lake of Rage is low on a Wednesday once the hideout is cleared', async () => {
    const saves = [savedGame(await playedEnd('j8-lake.replay')), savedGame(await playedEnd('j8-glacier.replay'))];
    const low = (save: Save, date: string) => {
      const game = johtoGame(1);
      game.setClock(date, '12:00');
      game.load(at(save, 'LAKE_OF_RAGE', 530, 84, 'up'), 'arrival');
      savedGame(game);
      return [game.state.weather, (game.state.vars['hgss:VAR_UNK_4037' as Id] ?? 0) !== 0];
    };
    // 2009-03-25 was a Wednesday.
    expect([low(saves[0]!, '2009-03-25'), low(saves[1]!, '2009-03-25'), low(saves[1]!, '2009-03-26')]).toEqual([
      ['hgss:WEATHER_RAIN', false],
      ['hgss:WEATHER_SUNNY', true],
      ['hgss:WEATHER_RAIN', false],
    ]);
  }, 300_000);

  it('a Pokémon with Whirlpool crosses a whirlpool, with the Glacier Badge and not without', async () => {
    const save = at(savedGame(await playedEnd('j8-glacier.replay')), 'ROUTE_41', 217, 332, 'left');
    save.state.playerState = 'surf';
    save.state.party[3]!.moves[0] = 'platinum:MOVE_WHIRLPOOL' as Id;
    save.state.party[3]!.pp[0] = 15;
    const cross = `until idle\n${TALK}until yesno 600\n${TALK}advance text 1800\nuntil idle 1800`;
    const { game } = await playedFrom(save, cross, 'arrival');
    expect(game.state.player).toMatchObject({ x: 213, z: 332 });
    save.state.badges = save.state.badges.filter((b) => b !== GLACIER);
    const { game: shut } = await playedFrom(save, `until idle\n${TALK}until message 600\nadvance text 1800\nuntil idle 600`, 'arrival');
    expect(shut.state.player).toMatchObject({ x: 217, z: 332 });
    // HMs untaught (the `fieldHms` option): with the HM in the bag and the badge nobody needs to know it.
    save.state.party[3]!.moves[0] = 'platinum:MOVE_TACKLE' as Id;
    expect(count(save.state, 'hgss:ITEM_HM05')).toBe(1);
    expect(save.state.party.some((m) => m.moves.includes('platinum:MOVE_WHIRLPOOL' as Id))).toBe(false);
    const still = `until idle\n${TALK}until message 600\nadvance text 1800\nuntil idle 600`;
    const { game: noBadge } = await playedFrom(save, still, 'arrival', { fieldHms: 0 });
    expect(noBadge.state.player).toMatchObject({ x: 217, z: 332 });
    save.state.badges.push(GLACIER);
    const { game: untaught } = await playedFrom(save, cross, 'arrival', { fieldHms: 0 });
    expect(untaught.state.player).toMatchObject({ x: 213, z: 332 });
    const { game: off } = await playedFrom(save, still, 'arrival');
    expect(off.state.player).toMatchObject({ x: 217, z: 332 });
  }, 300_000);

  it('no way past the edges on foot or by Surf, with every tree and boulder gone, and a way back from every place reached', () => {
    const lighthouse = (tile: string) => `hgss:MAP_OLIVINE_LIGHTHOUSE_${tile}`;
    // The Lighthouse: the fourth floor's window is a fall to the balcony, and Jasmine opens the lift down from her room.
    const walk = johtoWalk(johtoGame(1).registries, EDGES, {
      [lighthouse('4F|16|9')]: lighthouse('EXTERIOR|15|3'),
      [lighthouse('LIGHT_ROOM|8|4')]: lighthouse('1F|8|5'),
    });
    for (const surf of [false, true, 'whirlpools'] as const) {
      const tiles = walk.flood(surf);
      const zones = [...walk.zonesOf(tiles)];
      console.log(`J8 walk: ${tiles.size} tiles${surf === true ? ' with Surf' : surf ? ' with Whirlpool too' : ' on foot'}`);
      const reached = (names: string[]) => names.map((n) => `hgss:MAP_${n}`);
      expect(zones).toEqual(expect.arrayContaining(reached(['ECRUTEAK_GYM', 'OLIVINE_GYM', 'OLIVINE_LIGHTHOUSE_LIGHT_ROOM', 'TEAM_ROCKET_HEADQUARTERS_B3F', 'MAHOGANY_GYM_LEADER_ROOM', 'LAKE_OF_RAGE', ...(surf ? ['CIANWOOD_GYM', 'MOUNT_MORTAR_B1F', 'LAKE_OF_RAGE_HIDDEN_POWER_HOUSE'] : []), ...(surf === 'whirlpools' ? ['WHIRL_ISLANDS_B3F'] : [])])));
      expect(zones.filter((z) => /ROUTE_4[478]$|BLACKTHORN|SS_AQUA_\d|MAP_BATTLE_FRONTIER|SAFARI|NATIONAL_PARK|POKEATHLON|BELL_TOWER_\d*[02-9]F|GAME_CORNER|GLOBAL_TERMINAL|ICE_PATH/.test(z))).toEqual([]);
      expect(walk.stranded(tiles, surf)).toEqual([]);
    }
  }, 300_000);

  it("Lugia's cave is empty: its people and Lugia itself come with a later part", async () => {
    const { game } = await playedFrom(at(savedGame(await playedEnd('j8-glacier.replay')), 'WHIRL_ISLANDS_B3F_LUGIA_CAVE', 16, 36, 'up'), 'until idle', 'arrival');
    expect(game.state.objects.filter((o) => o.zone === game.state.player.zone)).toEqual([]);
  }, 300_000);

  it('a J7 save goes on through the gatehouse J7 kept shut', async () => {
    const save = at(savedGame(await playedEnd('j7-mineral.replay')), 'ROUTE_42_ECRUTEAK_GATEHOUSE', 6, 7, 'right');
    save.state.packs.find((p) => p.id === 'johto')!.version = '0.7.0';
    const { game, change } = await playedFrom(save, 'until idle\n+0 press right\nuntil state player.zone "hgss:MAP_ROUTE_42" 600\n+0 release right\nuntil idle 900', 'arrival');
    expect(change.updated).toEqual(['johto@0.7.0→0.11.1']);
    expect(game.state.player.zone).toBe('hgss:MAP_ROUTE_42');
  }, 600_000);

  it('every person and sign of the zones J8 opens runs to its end, before each part and after: no throw, no scene stuck', async () => {
    // Pryce, and Mt. Mortar's Karate King, are whole battles.
    const battles = ['hgss:scr_seq_T28GYM0101_000', 'hgss:scr_seq_D38R0104_000'];
    for (const file of ['j7-mineral.replay', 'j8-lake.replay', 'j8-rockets.replay', 'j8-glacier.replay']) {
      const game = await playedEnd(file);
      const { talked, stuck } = talkSweep(game, ZONES, battles);
      console.log(`J8 talk sweep after ${file}: ${talked} scripts; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
      expect(stuck).toEqual([]);
      expect(game.log.report().map((s) => s.key).filter((k) => !HIDEOUT_STUBS.includes(k))).toEqual([]);
    }
  }, 900_000);
});
