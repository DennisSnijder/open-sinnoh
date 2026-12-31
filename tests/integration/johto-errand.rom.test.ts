/**
 * Johto J2 headless (docs/research/johto-expansion.md §4; both ROMs): Elm's errand, to Violet City.
 *
 * - `j2-errand`: from J1's end, Mr. Pokémon and Oak, the Cherrygrove rival, the police and his name, Route 31, Violet
 *   City and Sprout Tower to its top, with save round trips.
 * - `j2-rival-lost`: the rival battle lost: the party is healed and the scene goes on.
 * - The rival's party by the partner taken; his name in his own slot, Barry's in Platinum's text.
 * - A J1 save (the expansion at 0.1.0) goes on into J2, with a partner or with Elm still keeping it.
 * - Every person and sign of the zones J2 opens runs to its end; Dark Cave is dark until Flash.
 */
import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import type { Game } from '@opensinnoh/game';
import { levelledTrainer } from '@opensinnoh/contracts';
import { expectJohtoStubs, johtoGame, playedEnd, playedFrom, playedTo, playJohto, readJohtoReplay, savedGame, talkSweep } from '../johto-game.ts';
import { DETERMINISM } from '../replay.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { typedName } from '../rom.ts';
import { SEEDS, SOAK } from '../soak.ts';

/** The stubs on J2's path: J1's (see johto-trip.rom.test.ts), none on the story's path. */
const STUBS = ['battle:wild-flee', 'cmd:hg_cmd_599'];

/** The zones J1 and J2 open. */
const ZONES = /^hgss:MAP_(NEW_BARK|CHERRYGROVE|ROUTE_29|ROUTE_30|ROUTE_31|VIOLET_(NORTHWEST|BELLSPROUT|POKEMART|POKEMON_SCHOOL|POKECENTER_B?1F|ROUTE_36_GATEHOUSE)|VIOLET$|DARK_CAVE_ROUTE_31_SIDE|SPROUT_TOWER_[123]F)/;
/** The marts' clerks wait for the player across the counter: j1-trip buys at one. */
const CLERKS = ['hgss:scr_seq_T21FS0101_000', 'hgss:scr_seq_T21FS0101_003', 'hgss:scr_seq_T22FS0101_000', 'hgss:scr_seq_T22FS0101_001'];

const errand = JOHTO_ROMS ? readJohtoReplay('j2-errand.replay') : '';

/** The save as the expansion's 0.1.0 wrote it: `partner` taken (2) or not (1), and none of J2's state. */
function asJ1(game: Game, story: 1 | 2) {
  const save = structuredClone(savedGame(game));
  save.state.vars['johto:VAR_JOHTO' as Id] = story;
  delete save.state.vars['johto:VAR_ROUTE_30_NORTH' as Id];
  save.state.packs.find((p) => p.id === 'johto')!.version = '0.1.0';
  return save;
}

describe.skipIf(!JOHTO_ROMS)("Johto J2: Elm's errand, to Violet City (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)", () => {
  for (const seed of SEEDS)
    it(`j2-errand: seed ${seed}, with save round trips`, async () => {
      const { game, result, started } = await playJohto('j2-errand.replay', seed);
      console.log(`j2-errand seed ${seed}: ${result.ticks} ticks, ${result.assertions} asserts; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
      expect(result.error).toBeUndefined();
      expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
      expectJohtoStubs(game, STUBS, ['battle:wild-flee', 'cmd:hg_cmd_599']);
      expect(game.state.player.zone).toBe('hgss:MAP_SPROUT_TOWER_3F');
      const rival = game.registries.texts.get('platinum:RowanIntro_Text_RivalChoiceBarry' as Id)!.text;
      expect(game.state.names).toMatchObject({ rival, extra: { 'hgss:rival': typedName(game.registries, 'Soren') } });
      expect(Object.values(game.state.bag).flat().map((i) => i!.item)).not.toContain('hgss:ITEM_MYSTERY_EGG');
      for (const seq of ['hgss:SEQ_GS_OHKIDO', 'hgss:SEQ_GS_VS_RIVAL', 'hgss:SEQ_GS_C_KIKYOU']) expect(started, seq).toContain(seq);
      // Barry keeps his name in Platinum's text (Oreburgh's passer-by, who names him), the Johto rival in his own.
      game.load(savedGame(game));
      game.scripts.start({ label: 'platinum:OreburghCity/off_82' as Id, zone: 'platinum:MAP_HEADER_OREBURGH_CITY' as Id, source: 'test' });
      let said = '';
      for (let i = 0; i < 4000 && game.scripts.running(); i++) {
        said += game.scripts.view().message?.text ?? '';
        if (i % 8 === 0) game.press('a');
        if (i % 8 === 1) game.release('a');
        game.tick();
      }
      expect(said).toContain(rival);
      expect(said).not.toContain(typedName(game.registries, 'Soren'));
    }, 600_000);

  for (const seed of SEEDS)
    it(`j2-rival-lost: the rival battle lost heals the party and goes on, seed ${seed}`, async () => {
      const { game, result } = await playJohto('j2-rival-lost.replay', seed);
      expect(result.error).toBeUndefined();
      expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
      expect(game.state.party[0]!.hp).toBe(game.state.party[0]!.stats.hp);
    }, 300_000);

  it('the rival has the starter strong against the partner, his best at the band', () => {
    const game = johtoGame(1);
    const party = (t: string) => levelledTrainer(game.registries, [], game.registries.trainers.get(`hgss:TRAINER_${t}` as Id)!).party;
    // By HeartGold's branches on VAR_PLAYER_STARTER: Totodile, Cyndaquil, Chikorita.
    const rivals = ['PASSERBY_BOY', 'PASSERBY_BOY_2', 'PASSERBY_BOY_3'].map(party);
    console.log(`rival parties: ${JSON.stringify(rivals.map((p) => p.map((m) => [m.species, m.level])))}`);
    const lines = [/CHIKORITA|BAYLEEF|MEGANIUM/, /CYNDAQUIL|QUILAVA|TYPHLOSION/, /TOTODILE|CROCONAW|FERALIGATR/];
    expect(rivals.map((p) => lines.findIndex((l) => p.some((m) => l.test(m.species)))).sort()).toEqual([0, 1, 2]);
    for (const p of rivals) expect(Math.max(...p.map((m) => m.level))).toBe(45);
  });

  it('a J1 save with a partner, at home in Canalave: Elm calls on the way back (the soak plays the errand to its end)', async () => {
    const save = asJ1(await playedEnd('j1-trip.replay'), 2);
    const leave = errand.indexOf('# along Route 29 and through Cherrygrove');
    const boat = errand.slice(errand.indexOf('# back to Johto'), leave);
    // The boat's arrival, then the call as soon as the town is up: HeartGold's scenes from there.
    const call = 'until message 6000\n+0 assert text johto:Text_CallElmBack 0\nadvance text\nuntil idle\n+0 assert var johto:VAR_JOHTO 3\n+0 reload\n';
    const { game, change } = await playedFrom(save, `${boat.slice(0, boat.lastIndexOf('advance text'))}until message\nadvance message\n${call}${SOAK ? errand.slice(leave) : ''}`);
    expect(change.updated).toEqual(['johto@0.1.0→0.11.1']);
    if (SOAK) expect(game.state.names.extra).toEqual({ 'hgss:rival': typedName(game.registries, 'Soren') });
  }, 300_000);

  it('a J1 save on Route 30: Elm calls there', async () => {
    const save = asJ1(await playedTo('party 0 platinum:SPECIES_INFERNAPE 70\nset flag platinum:FLAG_GAME_COMPLETED true\nset var johto:VAR_JOHTO 3\nwarp hgss:MAP_ROUTE_30 551 292 up\nuntil idle'), 2);
    await playedFrom(save, 'until message 600\n+0 assert text johto:Text_CallElmBack 0\nadvance text\nuntil idle\n+0 assert var johto:VAR_JOHTO 3\n+0 press up\nuntil message 600\n+0 release up\n+0 assert text johto:Text_Route30ErrandFirst 0\nadvance text\nuntil idle');
  }, 300_000);

  it("a J1 save whose partner Elm still keeps: Elm gives it, and the errand, once there is room", async () => {
    const trip = readJohtoReplay('j1-trip.replay');
    const full = [2, 3, 4, 5].map((i) => `party ${i} platinum:SPECIES_BIDOOF 20`).join('\n');
    const at = trip.indexOf('set flag platinum:FLAG_GAME_COMPLETED');
    const text = `${trip.slice(0, at)}${full}\n${trip.slice(at, trip.indexOf('until message\n+0 assert text johto:Text_ElmWelcome 0'))}`;
    const save = asJ1(await playedTo(`${text}until message\n+0 assert text johto:Text_ElmWelcome 0\nadvance text\nuntil idle\n+0 assert var johto:VAR_JOHTO 1`), 1);
    // Room in the party: Elm gives the partner and the errand.
    save.state.party.pop();
    const { game } = await playedFrom(save, 'until idle\n+1 press a\n+1 release a\nuntil message\nadvance text\nuntil yesno 3000\n+1 press a\n+1 release a\nuntil message\n+0 assert text johto:Text_GotChikorita 0\nadvance text\nuntil idle\n+0 assert var johto:VAR_JOHTO 3');
    expect(game.state.party[5]!.species).toBe('platinum:SPECIES_CHIKORITA');
  }, 300_000);

  it("before Elm's errand the doorstep of Mr. Pokémon's house turns the player back", async () => {
    await playedTo('party 0 platinum:SPECIES_INFERNAPE 70\nset var johto:VAR_JOHTO 1\nwarp hgss:MAP_ROUTE_30 568 297 up\nuntil idle\n+0 press up\nuntil message 600\n+0 release up\n+0 assert text johto:Text_MrPokemonAway 0\nadvance text\nuntil idle\n+0 assert map hgss:MAP_ROUTE_30');
  }, 300_000);

  it("a trainer who has Sinnoh's Vs. Recorder walks through Violet's gatehouse without the friend's", async () => {
    const game = await playedTo('party 0 platinum:SPECIES_INFERNAPE 70\ngive item platinum:ITEM_VS_RECORDER\nset var johto:VAR_JOHTO 4\nwarp hgss:MAP_ROUTE_31_VIOLET_GATEHOUSE 8 7 left\nuntil idle\n+0 press left\nuntil state player.zone "hgss:MAP_VIOLET" 900\n+0 release left\nuntil idle');
    expect(game.state.bag.key_items?.filter((i) => i.item === 'platinum:ITEM_VS_RECORDER')).toHaveLength(1);
  });

  it('Dark Cave is dark until Flash, and stays lit inside', async () => {
    const cave = 'hgss:MAP_DARK_CAVE_ROUTE_31_SIDE' as Id;
    const w = johtoGame(1).registries.zones.get(cave)!.events.warps[0]!;
    const game = await playedTo(`party 0 platinum:SPECIES_BIBAREL 50 platinum:MOVE_FLASH
warp ${cave} ${w.x} ${w.z - 1} up
until idle
+0 assert state weather "platinum:OVERWORLD_WEATHER_DARK_FLASH"
+0 field move 0 platinum:MOVE_FLASH
advance text
until idle
+0 assert state weather "platinum:OVERWORLD_WEATHER_CLEAR"`);
    // A map change into it with Flash still on keeps it lit; without, it is dark again.
    const save = savedGame(game);
    for (const [flash, weather] of [[true, 'CLEAR'], [false, 'DARK_FLASH']] as const) {
      const state = structuredClone(save.state);
      state.flags['platinum:FLAG_FLASH_ACTIVE' as Id] = flash;
      game.load({ ...save, state }, 'arrival');
      expect(game.state.weather).toBe(`platinum:OVERWORLD_WEATHER_${weather}`);
    }
  });

  it('every person and sign of the open zones runs to its end after the errand: no throw, no scene stuck', async () => {
    const game = await playedEnd('j2-errand.replay');
    const { talked, stuck } = talkSweep(game, ZONES, CLERKS);
    console.log(`J2 talk sweep: ${talked} scripts; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
    expect(talked).toBeGreaterThan(120);
    expect(stuck).toEqual([]);
  }, 600_000);
});
