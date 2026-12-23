/**
 * Johto J3 headless (docs/research/johto-expansion.md §4; both ROMs): Falkner and the first Johto badge.
 *
 * - `j3-falkner`: from Sprout Tower's top, Violet Gym's elevator, its trainers and Falkner, Elm's call, the Togepi Egg
 *   from his aide, the mart's stock for one Johto badge, the Ruins of Alph outside, Route 32 to its Pokémon Center and
 *   Union Cave's closed mouth; twice on seeds 1–3, with save round trips.
 * - `j3-hatch`: the Egg hatches in the party on Route 32; Elm gives the Everstone for it.
 * - `j3-blackout`: a battle lost on Route 32 returns to its Pokémon Center.
 * - The trainer card shows Sinnoh's eight badges and, on its own page, Johto's.
 * - A J2 save (the expansion at 0.2.0) goes on into J3 from anywhere in what J2 opened, and so does a J1 save.
 * - Every person and sign of the zones J3 opens runs to its end.
 */
import { describe, expect, it } from 'vitest';
import { baseBadgeCount, levelledTrainer, type AppView } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import type { Game } from '@opensinnoh/game';
import { johtoGame, playedFrom, playedTo, playJohto, readJohtoReplay, savedGame, talkSweep } from '../johto-game.ts';
import { DETERMINISM } from '../replay.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { SEEDS, SOAK } from '../soak.ts';

/** The stubs on J3's path: J1's (see johto-trip.rom.test.ts), and `door:no-clip`, Violet Gym's door (its texture animation is not imported: it opens at once, with its sound). */
const STUBS = ['battle:wild-flee', 'cmd:hg_cmd_599', 'cmd:mom_gift_check', 'cmd:mystery_gift', 'cmd:nop_var490', 'door:no-clip'];

/** The zones J3 opens, and Violet City's again: its Gym and mart have changed. */
const ZONES = /^hgss:MAP_(VIOLET$|VIOLET_(GYM|POKEMART)|ROUTE_32$|ROUTE_32_(RUINS_OF_ALPH_GATEHOUSE|POKECENTER)|RUINS_OF_ALPH$)/;
const CLERKS = ['hgss:scr_seq_T22FS0101_000', 'hgss:scr_seq_T22FS0101_001'];

const ZEPHYR = 'hgss:BADGE_ZEPHYR' as Id;
const falkner = JOHTO_ROMS ? readJohtoReplay('j3-falkner.replay') : '';
const errand = JOHTO_ROMS ? readJohtoReplay('j2-errand.replay') : '';

/** Presses a button and gives the engine a few ticks. */
function press(game: Game, button: 'a' | 'b' | 'x' | 'up' | 'down' | 'left' | 'right') {
  game.press(button);
  game.tick();
  game.release(button);
  for (let i = 0; i < 8; i++) game.tick();
}

/** The trainer card, from the start menu. */
function openCard(game: Game): Extract<AppView, { app: 'trainer-card' }> {
  press(game, 'x');
  for (let i = 0; i < 20 && game.app()?.app !== 'trainer-card'; i++) {
    const v = game.app();
    if (v?.app !== 'start-menu') throw new Error(`the start menu is not open: ${v?.app}`);
    if (v.entries[v.cursor]!.id === 'trainer') press(game, 'a');
    else press(game, 'down');
  }
  return game.app() as Extract<AppView, { app: 'trainer-card' }>;
}
const card = (game: Game) => game.app() as Extract<AppView, { app: 'trainer-card' }>;

describe.skipIf(!JOHTO_ROMS)('Johto J3: Falkner and the first Johto badge (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  for (const seed of SEEDS)
    it(`j3-falkner: seed ${seed}, with save round trips`, async () => {
      const { game, result, started } = await playJohto('j3-falkner.replay', seed);
      console.log(`j3-falkner seed ${seed}: ${result.ticks} ticks, ${result.assertions} asserts; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
      expect(result.error).toBeUndefined();
      expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
      expect(game.log.report().map((s) => s.key).sort()).toEqual(STUBS);
      for (const seq of ['hgss:SEQ_GS_GYM', 'hgss:SEQ_GS_VS_GYMREADER', 'hgss:SEQ_GS_R_2_30']) expect(started, seq).toContain(seq);
      // The Zephyr Badge beside Sinnoh's eight, which stay eight where the base game counts them.
      expect(game.state.badges).toHaveLength(9);
      expect(game.state.badges).toContain(ZEPHYR);
      expect(baseBadgeCount(game.state.badges, game.registries)).toBe(8);
      const view = openCard(game);
      expect(view.badges).toHaveLength(8);
      expect(view.badges.every(Boolean)).toBe(true);
      expect(view.extra).toMatchObject({ title: 'Johto', open: false });
      expect(view.extra!.badges).toHaveLength(8);
      expect(view.extra!.badges.map((b) => b.got)).toEqual([true, ...Array(7).fill(false)]);
      press(game, 'right');
      expect(card(game).extra!.open).toBe(true);
      press(game, 'left');
      expect(card(game).extra!.open).toBe(false);
    }, 600_000);

  for (const seed of SEEDS)
    it(`j3-hatch: the Togepi Egg hatches in the party, seed ${seed}`, async () => {
      const { game, result } = await playJohto('j3-hatch.replay', seed);
      expect(result.error).toBeUndefined();
      expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
      expect(game.log.report().map((s) => s.key).sort()).toEqual(STUBS);
      if (seed !== 1) return;
      // Elm sees the Togepi at the head of the party: HeartGold's Everstone.
      const save = savedGame(game);
      save.state.party.unshift(save.state.party.splice(5, 1)[0]!);
      save.state.player = { zone: 'hgss:MAP_NEW_BARK_ELMS_LAB_1F' as Id, x: 6, z: 11, y: 0, facing: 'up' };
      const { game: after } = await playedFrom(save, 'until idle\n+0 press up\nuntil position 6 6 300\n+4 release up\nuntil idle\n+1 press a\n+1 release a\nuntil message 300\nadvance text 3000\nuntil idle 900', 'arrival');
      expect(after.state.bag.items).toContainEqual({ item: 'platinum:ITEM_EVERSTONE', count: 1 });
    }, 600_000);

  for (const seed of SEEDS)
    it(`j3-blackout: a battle lost on Route 32 returns to its Pokémon Center, seed ${seed}`, async () => {
      const { game, result } = await playJohto('j3-blackout.replay', seed);
      expect(result.error).toBeUndefined();
      expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
      expect(game.state.party[0]!.hp).toBe(game.state.party[0]!.stats.hp);
    }, 300_000);

  it('Falkner stands 5 above the band with his stronger party; the badge moves the band', () => {
    const { registries } = johtoGame(1);
    const party = (badges: Id[], t: string) => levelledTrainer(registries, badges, registries.trainers.get(`hgss:TRAINER_${t}` as Id)!).party;
    const best = (badges: Id[], t: string) => Math.max(...party(badges, t).map((m) => m.level));
    console.log(`Falkner: ${JSON.stringify(party([], 'LEADER_FALKNER_FALKNER').map((m) => [m.species, m.level]))}`);
    expect(party([], 'LEADER_FALKNER_FALKNER').length).toBeGreaterThan(2);
    expect(best([], 'LEADER_FALKNER_FALKNER')).toBe(50);
    expect(best([], 'BIRD_KEEPER_GS_ABE')).toBe(45);
    // Sinnoh's badges count for nothing here; Johto's first does.
    expect(best(['platinum:BADGE_ID_COAL' as Id], 'BIRD_KEEPER_GS_PETER')).toBe(45);
    expect(best([ZEPHYR], 'BIRD_KEEPER_GS_PETER')).toBeGreaterThan(45);
  });

  it("Violet's mart sells by Johto's badges: none, then one", async () => {
    const stock = async (badges: Id[]) => {
      const game = await playedTo(`party 0 platinum:SPECIES_INFERNAPE 70\nset state badges ${JSON.stringify(badges)}\nset var johto:VAR_JOHTO 4\nwarp hgss:MAP_VIOLET_POKEMART 4 6 left\nuntil idle\n+1 press a\n+1 release a\nadvance text 600\nuntil menu 60\n+5 press a\n+1 release a\nuntil app mart 300`);
      return (game.app() as Extract<AppView, { app: 'mart' }>).rows.length;
    };
    const sinnoh = ['COAL', 'FOREST', 'COBBLE', 'FEN', 'RELIC', 'MINE', 'ICICLE', 'BEACON'].map((b) => `platinum:BADGE_ID_${b}` as Id);
    const none = await stock(sinnoh);
    const one = await stock([...sinnoh, ZEPHYR]);
    expect([none, one]).toEqual([4, 10]);
  }, 300_000);

  /** The save as the expansion's 0.2.0 wrote it. */
  const asJ2 = (game: Game) => {
    const save = savedGame(game);
    save.state.packs.find((p) => p.id === 'johto')!.version = '0.2.0';
    return save;
  };

  // The soak's: j3-falkner again from an older save. The gate checks the upgrades below and in johto-errand.
  it.runIf(SOAK)('a J2 save atop Sprout Tower plays j3-falkner to the end', async () => {
    const save = asJ2(await playedTo(falkner.slice(0, falkner.indexOf('+0 wild flee'))));
    const { game, change } = await playedFrom(save, falkner.slice(falkner.indexOf('# down Sprout Tower')));
    expect(change.updated).toEqual(['johto@0.2.0→0.3.0']);
    expect(game.state.badges).toContain(ZEPHYR);
  }, 600_000);

  it('a J2 save anywhere in what J2 opened loads, moves on and reaches the Gym', async () => {
    const done = await playedTo(errand);
    // The errand's end, and the places it passed: each loads where it was saved, idle and with nothing waiting.
    for (const [zone, x, z] of [['NEW_BARK', 689, 398], ['CHERRYGROVE', 551, 392], ['ROUTE_30', 560, 348], ['ROUTE_31', 520, 268], ['VIOLET', 497, 273], ['VIOLET', 471, 285], ['VIOLET', 479, 260]] as const) {
      const save = asJ2(done);
      save.state.player = { zone: `hgss:MAP_${zone}` as Id, x, z, y: 48, facing: 'down' };
      delete save.state.partyFollower;
      const { game } = await playedFrom(save, 'until idle 600', 'arrival');
      expect([game.state.player.zone, game.state.player.x, game.state.player.z]).toEqual([`hgss:MAP_${zone}`, x, z]);
    }
    const save = asJ2(done);
    save.state.player = { zone: 'hgss:MAP_VIOLET' as Id, x: 479, z: 260, y: 48, facing: 'up' };
    delete save.state.partyFollower;
    await playedFrom(save, 'until idle\n+0 press up\nuntil state player.zone "hgss:MAP_VIOLET_GYM" 600\n+0 release up\nuntil idle 1200', 'arrival');
  }, 600_000);

  it.runIf(SOAK)("a J1 save reaches Violet's Gym and Route 32 only through Elm's errand", async () => {
    // J1's end, as 0.1.0 wrote it: the errand, then J3's story, all from that one save.
    const game = await playedTo(readJohtoReplay('j1-trip.replay'));
    const save = structuredClone(savedGame(game));
    save.state.vars['johto:VAR_JOHTO' as Id] = 2;
    delete save.state.vars['johto:VAR_ROUTE_30_NORTH' as Id];
    save.state.packs.find((p) => p.id === 'johto')!.version = '0.1.0';
    save.state.party.push(...(await playedTo('party 0 platinum:SPECIES_LUXRAY 66 platinum:MOVE_DISCHARGE platinum:MOVE_ICE_FANG\nparty 1 platinum:SPECIES_MAGNEZONE 64 platinum:MOVE_THUNDERBOLT\nset flag platinum:FLAG_GAME_COMPLETED true\nwarp platinum:MAP_HEADER_CANALAVE_CITY 44 751 right\nuntil idle')).state.party);
    const leave = errand.indexOf('# along Route 29 and through Cherrygrove');
    const boat = errand.slice(errand.indexOf('# back to Johto'), leave);
    const call = 'until message 6000\n+0 assert text johto:Text_CallElmBack 0\nadvance text\nuntil idle\n+0 assert var johto:VAR_JOHTO 3\n+0 reload\n';
    const { game: end, change } = await playedFrom(
      save,
      `${boat.slice(0, boat.lastIndexOf('advance text'))}until message\nadvance message\n${call}${errand.slice(leave)}${falkner.slice(falkner.indexOf('# down Sprout Tower')).replace('state badges[8]', 'state badges[0]')}`,
    );
    expect(change.updated).toEqual(['johto@0.1.0→0.3.0']);
    expect(end.state.badges).toEqual([ZEPHYR]);
  }, 600_000);

  it('every person and sign of the zones J3 opens runs to its end, before the badge and after: no throw, no scene stuck', async () => {
    // Falkner before his badge is a whole battle: j3-falkner fights it.
    for (const [text, skip] of [[errand, ['hgss:scr_seq_T22GYM0101_001']], [falkner, []]] as const) {
      const game = await playedTo(text);
      const { talked, stuck } = talkSweep(game, ZONES, [...CLERKS, ...skip]);
      console.log(`J3 talk sweep: ${talked} scripts; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
      expect(talked).toBeGreaterThan(50);
      expect(stuck).toEqual([]);
    }
  }, 600_000);
});
