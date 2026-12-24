/**
 * Johto J6 headless (docs/research/johto-expansion.md §4; both ROMs): Route 36, Ecruteak City and the Fog Badge.
 *
 * - `j6-route36`: the strange tree, Rock Smash's giver, Route 37 and Ecruteak's Center with Bill.
 * - `j6-tower`: the Dance Theater and the Burned Tower: the rival, and the beasts' release.
 * - `j6-fog`: Morty's Gym in the dark: the Fog Badge and TM30.
 * - Morty's levels, the Mart's stock, the tree without the SquirtBottle, the HM givers for a trainer who has the HMs, the
 *   way off the Gym's floor, the beasts' moves, battle, escape and catch.
 * - A search on foot and by Surf, with every tree and boulder gone: no way past the edges, and always a way back.
 * - A J5 save (the expansion at 0.5.0) goes on into J6; every person and sign of the zones J6 opens runs to its end.
 */
import { describe, expect, it } from 'vitest';
import { JOHTO_ROAMING_ROUTES, levelledTrainer, type AppView } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { fieldMoveError } from '@opensinnoh/game';
import { expectJohtoStubs, johtoGame, playedEnd, playedFrom, playJohto, readJohtoReplay, savedGame, talkSweep } from '../johto-game.ts';
import { johtoWalk } from '../johto-walk.ts';
import { DETERMINISM } from '../replay.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { SEEDS } from '../soak.ts';

/** The stubs on J6's path: J1's (see johto-trip.rom.test.ts). */
const STUBS = ['battle:wild-flee', 'cmd:hg_cmd_599', 'cmd:mom_gift_check', 'cmd:mystery_gift', 'cmd:nop_var490'];
/** What J6 opens, and where Bill and Floria are back home in Goldenrod. Bell Tower's upper floors wait for the Rainbow Wing. */
const ZONES = /^hgss:MAP_(ROUTE_36($|_RUINS)|ROUTE_37$|ECRUTEAK($|_(GYM|POKECENTER_1F|POKEMART|DANCE|DOWSING|SOUTHWEST|BELL_TOWER))|BURNED_TOWER|BELLCHIME_TOWER$|BELL_TOWER_1F$|ROUTE_(38|42)_ECRUTEAK|GOLDENROD_(BILLS|FLOWER))/;
const FOG = 'hgss:BADGE_FOG' as Id;
const THREE = ['hgss:BADGE_ZEPHYR', 'hgss:BADGE_HIVE', 'hgss:BADGE_PLAIN'] as Id[];
const TALK = '+1 press a\n+1 release a\n';

type Save = ReturnType<typeof savedGame>;
const at = (save: Save, zone: string, x: number, z: number, facing: 'up' | 'down' | 'left' | 'right'): Save => {
  const s = structuredClone(save);
  s.state.player = { zone: `hgss:MAP_${zone}` as Id, x, z, y: 0, facing };
  delete s.state.partyFollower;
  return s;
};
const count = (save: Save['state'], item: string) => Object.values(save.bag).flat().filter((i) => i.item === item).reduce((n, i) => n + i.count, 0);

describe.skipIf(!JOHTO_ROMS)('Johto J6: Ecruteak and the Fog Badge (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  for (const file of ['j6-route36.replay', 'j6-tower.replay', 'j6-fog.replay'])
    for (const seed of SEEDS)
      it(`${file}: seed ${seed}, with save round trips`, async () => {
        const { game, result, battles, started } = await playJohto(file, seed);
        console.log(`${file} seed ${seed}: ${result.ticks} ticks, ${result.assertions} asserts; battles ${battles.map((b) => b.levels.join('/')).join(', ')}; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
        expect(result.error).toBeUndefined();
        expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
        expectJohtoStubs(game, STUBS);
        expect(game.state.badges.includes(FOG)).toBe(file === 'j6-fog.replay');
        if (file !== 'j6-route36.replay') expect(game.state.roamers.johto!.slots.map((s) => [s!.species, s!.level])).toEqual([['platinum:SPECIES_RAIKOU', 46], ['platinum:SPECIES_ENTEI', 46]]);
        if (file === 'j6-fog.replay') expect(started).toContain('hgss:SEQ_GS_VS_GYMREADER');
      }, 900_000);

  it('Morty stands 5 above the band with his stronger party', () => {
    const { registries } = johtoGame(1);
    const party = (t: string) => levelledTrainer(registries, THREE, registries.trainers.get(`hgss:TRAINER_${t}` as Id)!).party;
    const best = (t: string) => Math.max(...party(t).map((m) => m.level));
    console.log(`Morty: ${JSON.stringify(party('LEADER_MORTY_MORTY').map((m) => [m.species, m.level]))}`);
    expect(best('LEADER_MORTY_MORTY')).toBe(56);
    expect(party('LEADER_MORTY_MORTY').length).toBeGreaterThan(4);
    for (const t of ['SCHOOL_KID_M_ALAN', 'MEDIUM_MARTHA', 'RIVAL_SILVER_8', 'TEAM_ROCKET_GRUNT_26']) expect(best(t), t).toBe(51);
  });

  it("Ecruteak's Mart: the common shelf and its own", async () => {
    const save = savedGame(await playedEnd('j6-tower.replay'));
    const shelves: string[] = [];
    for (const label of ['hgss:scr_seq_T27FS0101_000', 'hgss:scr_seq_T27FS0101_001'] as Id[]) {
      const game = johtoGame(1);
      game.load(at(save, 'ECRUTEAK_POKEMART', 4, 9, 'up'), 'arrival');
      savedGame(game);
      game.scripts.start({ label, lastTalked: 0, source: 'object', zone: 'hgss:MAP_ECRUTEAK_POKEMART' as Id });
      for (let t = 0; t < 2000 && game.app()?.app !== 'mart'; t++) {
        if (t % 8 === 0) game.press('a');
        if (t % 8 === 1) game.release('a');
        game.tick();
      }
      const app = game.app() as Extract<AppView, { app: 'mart' }>;
      shelves.push(app.rows.map((r) => r.item.replace('platinum:ITEM_', '')).join(' '));
    }
    expect(shelves).toEqual([
      'POKE_BALL GREAT_BALL POTION SUPER_POTION REVIVE ANTIDOTE PARLYZ_HEAL AWAKENING BURN_HEAL ICE_HEAL ESCAPE_ROPE REPEL SUPER_REPEL',
      'AIR_MAIL HEAL_BALL NET_BALL',
    ]);
  }, 300_000);

  it('the strange tree only wiggles without the SquirtBottle; it stands at the wild band, and is gone however its battle ends', async () => {
    const save = at(savedGame(await playedEnd('j5-route35.replay')), 'ROUTE_36', 415, 247, 'up');
    const dry = structuredClone(save);
    dry.state.bag.key_items = dry.state.bag.key_items!.filter((i) => i.item !== 'hgss:ITEM_SQUIRTBOTTLE');
    const { game: wiggled } = await playedFrom(dry, `until idle\n${TALK}+4 assert state player.zone "hgss:MAP_ROUTE_36"\nuntil idle 600`, 'arrival');
    expect(wiggled.state.objects.some((o) => o.zone === 'hgss:MAP_ROUTE_36' && o.localId === 4)).toBe(true);
    const water = `until idle\n${TALK}until yesno 900\n${TALK}advance text 900\n`;
    const { game: fight } = await playedFrom(save, `${water}until battle 900`, 'arrival');
    expect(fight.battleSetup()!.wild![0]).toMatchObject({ species: 'platinum:SPECIES_SUDOWOODO', level: 46 });
    const { game: ran } = await playedFrom(save, `${water}until battle 900\nuntil battle 3000\n+0 battle run\nuntil battle end 3000\nadvance text 3000\nuntil idle 3000`, 'arrival');
    expect(ran.state.objects.some((o) => o.zone === 'hgss:MAP_ROUTE_36' && (o.localId === 4 || o.localId === 5))).toBe(false);
    expect(count(ran.state, 'platinum:ITEM_ORAN_BERRY')).toBe(3);
  }, 300_000);

  it('a trainer who has Rock Smash and Surf from Sinnoh gets a line, not a second HM', async () => {
    const save = savedGame(await playedEnd('j5-route35.replay'));
    save.state.bag.tmhms!.push({ item: 'platinum:ITEM_HM03' as Id, count: 1 }, { item: 'platinum:ITEM_HM06' as Id, count: 1 });
    const { game: smash } = await playedFrom(at(save, 'ROUTE_36', 426, 247, 'up'), `until idle\n${TALK}until message 300\nadvance text 1800\nuntil idle 900`, 'arrival');
    expect(count(smash.state, 'platinum:ITEM_HM06')).toBe(1);
    // The theater as j6-tower plays it, then the thanks on the hall's other side.
    const arrived = savedGame(await playedEnd('j6-route36.replay'));
    arrived.state.bag.tmhms!.push({ item: 'platinum:ITEM_HM03' as Id, count: 1 });
    const tower = readJohtoReplay('j6-tower.replay');
    const { game: west } = await playedFrom(arrived, `until idle\n${tower.slice(tower.indexOf('# the Dance Theater'), tower.indexOf('# the Burned Tower'))}`);
    const east = johtoGame(1);
    east.load(at(savedGame(west), 'ECRUTEAK_DANCE_THEATER', 11, 8, 'down'), 'arrival');
    savedGame(east);
    east.scripts.start({ label: 'johto:Theater_ThanksEast' as Id, source: 'coord', zone: 'hgss:MAP_ECRUTEAK_DANCE_THEATER' as Id });
    east.tick();
    savedGame(east);
    for (const game of [west, east]) {
      expect(count(game.state, 'platinum:ITEM_HM03')).toBe(1);
      expect(game.state.vars['hgss:VAR_UNK_410C' as Id]).toBe(3);
    }
  }, 300_000);

  it('Bill, met in Ecruteak, is home in Goldenrod with an Eevee', async () => {
    const save = at(savedGame(await playedEnd('j6-route36.replay')), 'GOLDENROD_BILLS_HOUSE', 7, 5, 'right');
    save.state.party.pop();
    const { game } = await playedFrom(save, `until idle\n${TALK}until message 300\nadvance text 600\nuntil yesno 600\n${TALK}until message 600\nadvance text 1200\nuntil yesno 900\n+1 press b\n+1 release b\nadvance text 900\nuntil idle 900`, 'arrival');
    expect(game.state.party.at(-1)).toMatchObject({ species: 'platinum:SPECIES_EEVEE', level: 5 });
  }, 300_000);

  it('Surf in Johto asks for the Fog Badge', async () => {
    const game = await playedEnd('j6-fog.replay');
    const surf = 'platinum:MOVE_SURF' as Id;
    const save = at(savedGame(game), 'ECRUTEAK', 395, 156, 'right');
    save.state.party[0]!.moves[0] = surf;
    const { game: on } = await playedFrom(save, `until idle\n${TALK}until yesno 900\n${TALK}advance text 1200\nuntil idle 1200`, 'arrival');
    expect(on.state.player.x).toBe(396);
    expect(on.state.playerState).toBe('surf');
    expect(fieldMoveError(on.registries, { ...save.state, badges: save.state.badges.filter((b) => b !== FOG) }, 0, surf)).toBe('badge');
  }, 300_000);

  it("before the tower the Gym's old man shows the player out, and lets everyone in after it", async () => {
    const enter = 'until idle\n+0 press up\nuntil state player.zone "hgss:MAP_ECRUTEAK_GYM" 600\n+0 release up\n';
    const early = at(savedGame(await playedEnd('j6-route36.replay')), 'ECRUTEAK', 376, 184, 'up');
    const { game: out } = await playedFrom(early, `${enter}until message 900\nadvance text 1800\nuntil state player.zone "hgss:MAP_ECRUTEAK" 900\nuntil idle 1800`, 'arrival');
    const { game: again } = await playedFrom(savedGame(out), `until idle\n+0 press up\nuntil state player.zone "hgss:MAP_ECRUTEAK_GYM" 600\n+0 release up\nuntil message 900\nadvance text 1800\nuntil state player.zone "hgss:MAP_ECRUTEAK" 900\nuntil idle 1800`);
    expect(again.state.player).toMatchObject({ zone: 'hgss:MAP_ECRUTEAK', x: 376, z: 184 });
    const after = at(savedGame(await playedEnd('j6-tower.replay')), 'ECRUTEAK', 376, 184, 'up');
    const { game: open } = await playedFrom(after, `${enter}until idle 1800`, 'arrival');
    expect(open.state.player.zone).toBe('hgss:MAP_ECRUTEAK_GYM');
    expect(open.world.view().features).toMatchObject({ clearActors: true, models: [{}, {}, {}, {}] });
  }, 300_000);

  it('Raikou on Route 37: met at the band, it flees with its wounds to another route, and is caught for good', async () => {
    const save = savedGame(await playedEnd('j6-tower.replay'));
    const here = at(save, 'ROUTE_37', 391, 201, 'up');
    here.state.roamers.johto!.routes[0] = JOHTO_ROAMING_ROUTES.indexOf('MAP_ROUTE_37');
    here.state.roamers.johto!.slots[0]!.hp = 60;
    here.state.encounterRng = { seed: 1 }; // Raikou comes before another battle sends it off
    // The Egg would hatch on the way.
    here.state.party = here.state.party.filter((m) => !m.isEgg);
    const meet = 'until idle\n+0 wild battle\nuntil wild platinum:SPECIES_RAIKOU left right 30000\n';
    const { game: met } = await playedFrom(here, meet, 'arrival');
    expect(met.battleSetup()!.wild![0]).toMatchObject({ species: 'platinum:SPECIES_RAIKOU', level: 46 });
    const { game: away } = await playedFrom(here, `${meet}until battle 3000\n+0 battle run\nuntil battle end 6000\nuntil idle 3000`, 'arrival');
    expect(away.state.roamers.johto!.slots[0]).toMatchObject({ species: 'platinum:SPECIES_RAIKOU', hp: 60 });
    expect(JOHTO_ROAMING_ROUTES[away.state.roamers.johto!.routes[0]!]).not.toBe('MAP_ROUTE_37');
    here.state.bag.balls = [{ item: 'platinum:ITEM_MASTER_BALL' as Id, count: 1 }];
    const { game: caught } = await playedFrom(here, `${meet}battle catch platinum:ITEM_MASTER_BALL 9000\nuntil idle 6000`, 'arrival');
    expect(caught.state.roamers.johto!.slots.map((r) => r?.species ?? null)).toEqual([null, 'platinum:SPECIES_ENTEI']);
    expect(caught.state.vars['hgss:VAR_ROAMER_RAIKOU_STATUS' as Id]).toBe(1);
  }, 300_000);

  it('no way past the edges on foot or by Surf, with every tree and boulder gone, and a way back from every place reached', () => {
    // Bell Tower's sage turns everyone without the Rainbow Wing back.
    const walk = johtoWalk(johtoGame(1).registries, ['hgss:scr_seq_D17R0101_001']);
    for (const surf of [false, true]) {
      const tiles = walk.flood(surf);
      const zones = [...walk.zonesOf(tiles)];
      expect(zones).toEqual(expect.arrayContaining(['hgss:MAP_ECRUTEAK_GYM', 'hgss:MAP_BELL_TOWER_1F', 'hgss:MAP_BURNED_TOWER_B1F']));
      expect(zones.filter((z) => /ROUTE_(3[89]|4\d)$|NATIONAL_PARK|POKEATHLON|BELL_TOWER_\d*[02-9]F|GAME_CORNER|GLOBAL_TERMINAL/.test(z))).toEqual([]);
      expect(walk.stranded(tiles, surf)).toEqual([]);
      console.log(`J6 walk: ${tiles.size} tiles${surf ? ' with Surf' : ' on foot'}`);
    }
  }, 300_000);

  it('a J5 save at the old edge goes on to Route 36', async () => {
    const save = savedGame(await playedEnd('j5-route35.replay'));
    save.state.packs.find((p) => p.id === 'johto')!.version = '0.5.0';
    expect(save.state.roamers.johto).toBeUndefined();
    const { game, change } = await playedFrom(save, 'until idle\n+0 press up\nuntil position 380 261 600\n+0 release up\n+0 press left\nuntil position 379 261 600\n+0 release left\n+0 press up\nuntil state player.zone "hgss:MAP_ROUTE_36" 600\n+0 release up\nuntil idle', 'arrival');
    expect(change.updated).toEqual(['johto@0.5.0→0.6.0']);
    expect(game.state.player.zone).toBe('hgss:MAP_ROUTE_36');
  }, 600_000);

  it('every person and sign of the zones J6 opens runs to its end, before the badge and after: no throw, no scene stuck', async () => {
    // Morty is a whole battle before the badge (j6-fog fights him), and so is the tree (j6-route36).
    for (const [file, skip] of [['j5-route35.replay', ['hgss:scr_seq_T27GYM0101_001', 'hgss:scr_seq_R36_000']], ['j6-fog.replay', []]] as const) {
      const game = await playedEnd(file);
      const { talked, stuck } = talkSweep(game, ZONES, skip);
      console.log(`J6 talk sweep: ${talked} scripts; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
      expect(talked).toBeGreaterThan(70);
      expect(stuck).toEqual([]);
      expect(game.log.report().map((s) => s.key).filter((k) => !STUBS.includes(k))).toEqual([]);
    }
  }, 600_000);
});
