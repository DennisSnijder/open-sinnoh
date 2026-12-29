/**
 * Johto J1 headless (docs/research/johto-expansion.md §4; both ROMs: OPENSINNOH_NDS_ROM and OPENSINNOH_HGSS_ROM): the
 * `hgss` add-on's Johto beside Platinum, and the bundled `johto` expansion.
 *
 * - `j1-trip`: a post-game trainer talks to the Canalave sailor, sails to New Bark, takes Elm's partner, walks Route 29
 *   by morning and by night (the species follow the period), meets Cherrygrove's guide, heals at the Center, buys at the
 *   mart (Johto's stock for no Johto badge), beats Route 30's three trainers at the band, is turned back at the open
 *   part's edge and sails home; on the run's seeds (tests/soak.ts), with save round trips. The battles' levels and music are probed.
 * - `j1-blackout`: a blackout on Route 30 returns to Cherrygrove's Pokémon Center.
 * - The stubs met on the way are exactly `STUBS`.
 * - Every J1 zone loads; every person and sign there runs to its end (no throw, no stuck scene).
 * - The machine beside Elm starts no choice of a first Pokémon, whatever the party's size.
 * - Saves: a Platinum save without Johto loads with it, a save in Sinnoh loads without it, a save in New Bark refuses.
 * - Without the add-on the expansion does not load; its text fits the message box.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { PackError, type Id, type PackData } from '@opensinnoh/core';
import { gameDriver, loadGamePacks, PackMismatchError } from '@opensinnoh/game';
import { DETERMINISM, runReplay } from '../replay.ts';
import { levelledTrainer } from '@opensinnoh/contracts';
import { layoutMessage, measureWith, overflow } from '../../packages/text/src/layout.ts';
import { at, expectJohtoStubs, johtoGame, johtoPacks, part, playedFrom, playedTo, playJohto, readJohtoReplay, savedGame, talkSweep } from '../johto-game.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { SEEDS } from '../soak.ts';

/**
 * The stubs on J1's path (docs/research/johto-expansion.md, J1 as built), each a HeartGold command logged once and
 * counted, none on the story's path:
 * - `battle:wild-flee`: the walks' wild encounters flee (`wild flee`), as in every system replay.
 * - `cmd:mystery_gift`, `cmd:nop_var490`, `cmd:hg_cmd_599`: Cherrygrove's Pokémon Center's wireless corner and its
 *   Mystery Gift deliveryman check (no wireless features; the deliveryman stays away).
 * - `cmd:mom_gift_check`: the mart's check for a gift Mom bought with the player's savings (HeartGold's bank is not
 *   part of Johto in Platinum; no deliveryman comes).
 */
const STUBS = ['battle:wild-flee', 'cmd:hg_cmd_599', 'cmd:mom_gift_check', 'cmd:mystery_gift', 'cmd:nop_var490'];
const BLACKOUT_STUBS = ['battle:wild-flee'];

/** The zones J1 opens (and the gatehouse and Route 46 at its edge). */
const J1_ZONES = /^hgss:MAP_(NEW_BARK|CHERRYGROVE|ROUTE_29|ROUTE_30)/;

describe.skipIf(!JOHTO_ROMS)('Johto J1: the trip to New Bark and Cherrygrove (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  let platinum: PackData;
  let hgss: PackData;
  let johto: PackData;
  beforeAll(() => {
    ({ platinum, hgss, johto } = johtoPacks());
  }, 120_000);

  const newGame = johtoGame;

  for (const seed of SEEDS)
    it(`j1-trip on seed ${seed}, with save round trips`, async () => {
      const { game, result, battles, started } = await playJohto('j1-trip.replay', seed);
      console.log(`j1-trip seed ${seed}: ${result.ticks} ticks, ${result.assertions} asserts; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}; battles ${JSON.stringify(battles.map((b) => b.levels))}`);
      expect(result.error).toBeUndefined();
      expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
      expectJohtoStubs(game, STUBS, STUBS);
      // Elm's partner, at the band of no Johto badge (45).
      expect(game.state.party.find((m) => m.species === 'platinum:SPECIES_CYNDAQUIL')?.level).toBe(45);
      // Wild Pokémon 5 below the band and up (Route 29's slots are Lv. 2–4: 40–42); Route 30's trainers' best at 45.
      // The probe saw the run's five battles: Sentret by morning, Hoothoot at night.
      expect(battles.slice(0, 5).map((b) => b.species[0])).toEqual(['platinum:SPECIES_SENTRET', 'platinum:SPECIES_HOOTHOOT', 'platinum:SPECIES_RATTATA', 'platinum:SPECIES_PIDGEY', 'platinum:SPECIES_CATERPIE']);
      const levels = battles.slice(0, 5).map((b) => Math.max(...b.levels));
      expect(levels.slice(0, 2).every((l) => l >= 40 && l <= 42)).toBe(true);
      // Each trainer's lead as it came out (Mikey's Pidgey stands 2 below his Rattata); every party's best at the band.
      expect(levels.slice(-3).every((l) => l >= 43 && l <= 45)).toBe(true);
      for (const t of ['hgss:TRAINER_YOUNGSTER_JOEY', 'hgss:TRAINER_YOUNGSTER_MIKEY', 'hgss:TRAINER_BUG_CATCHER_DON'] as Id[])
        expect(Math.max(...levelledTrainer(game.registries, game.state.badges, game.registries.trainers.get(t)!).party.map((m) => m.level)), t).toBe(45);
      // Johto's music in Platinum's scene: the wild and trainer battle themes, the eyes-meet music, the towns'.
      for (const seq of ['hgss:SEQ_GS_VS_NORAPOKE', 'hgss:SEQ_GS_VS_TRAINER', 'hgss:SEQ_GS_EYE_J_SHOUNEN', 'hgss:SEQ_GS_T_WAKABA', 'hgss:SEQ_GS_R_1_29', 'hgss:SEQ_GS_C_YOSHINO']) expect(started, seq).toContain(seq);
    }, 600_000);

  for (const seed of SEEDS)
    it(`j1-blackout: a blackout on Route 30 returns to Cherrygrove's Pokémon Center, seed ${seed}`, async () => {
      const { game, result } = await playJohto('j1-blackout.replay', seed);
      expect(result.error).toBeUndefined();
      expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
      expect(game.log.report().map((s) => s.key).sort()).toEqual(BLACKOUT_STUBS);
      expect(game.state.party[0]!.hp).toBe(game.state.party[0]!.stats.hp);
    }, 300_000);

  it('without the hgss add-on the expansion does not load; with it every record and label resolves', () => {
    expect(() => loadGamePacks([platinum, johto])).toThrow(PackError);
    expect(() => loadGamePacks([platinum, johto])).toThrow(/hgss/);
    const game = loadGamePacks([platinum, hgss, johto]);
    expect(game.loaded.order.map((p) => p.id)).toEqual(['platinum', 'hgss', 'johto']);
  });

  it("every line of the expansion's text fits the message box in the ROM font, 7-letter names included", () => {
    const { registries } = loadGamePacks([platinum, hgss, johto]);
    const font = registries.fonts.get('platinum:FONT_MESSAGE' as Id)!;
    const glyph = new Map([...font.chars].map((c, i) => [c, { index: i, width: font.widths[i]! }]));
    const measure = measureWith({ cellWidth: font.cellWidth, glyph });
    const texts = (johto.registries.texts ?? []) as unknown as { id: Id; text: string }[];
    expect(texts.length).toBeGreaterThan(30);
    expect(texts.flatMap((t) => overflow(layoutMessage(t.text, ['WWWWWWW', 'WWWWWWW'], measure)).map((o) => `${t.id}: ${o}`))).toEqual([]);
    // Every glyph is in the font.
    expect(texts.flatMap((t) => [...t.text.replace(/\{[^}]*\}|\n/g, '')].filter((c) => !glyph.has(c)).map((c) => `${t.id}: ${c}`))).toEqual([]);
  });

  /** The game after the arrival and Elm's partner (j1-trip's first part). */
  const arrived = () => {
    const text = readJohtoReplay('j1-trip.replay');
    return playedTo(text.slice(0, text.indexOf('# out of the lab')));
  };

  it('every person and sign in J1\'s zones runs to its end: no throw, no scene stuck', async () => {
    const game = await arrived();
    // The mart's clerk waits for the player across the counter: j1-trip buys there.
    const { talked, stuck } = talkSweep(game, J1_ZONES, ['hgss:scr_seq_T21FS0101_000']);
    console.log(`J1 talk sweep: ${talked} scripts; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
    expect(talked).toBeGreaterThan(50);
    expect(stuck).toEqual([]);
  }, 600_000);

  /** Walks from one lab tile to the next; each leg one straight line. */
  const walk = (...legs: ['up' | 'down' | 'left' | 'right', number, number][]) => legs.map(([dir, x, z]) => `+0 press ${dir}\nuntil position ${x} ${z} 600\n+0 release ${dir}\nuntil idle\n`).join('');
  /** From the lab's row before Elm (z 6) to the machine beside him, and what it says. */
  const machine = (text: string) => `${walk(['right', 8, 6], ['up', 8, 5])}+1 press a\n+1 release a\nuntil message\n+0 assert text ${text} 0\nadvance text\nuntil idle\n${walk(['down', 8, 6], ['left', 6, 6])}`;
  const talkToElm = '+0 press up\n+2 release up\nuntil idle\n+1 press a\n+1 release a\nuntil message\nadvance text\n';
  const takesChikorita = `${talkToElm}until yesno\n+0 assert text johto:Text_ElmAskChikorita 0\n+1 press a\n+1 release a\nadvance text\nuntil idle\n+0 assert var johto:VAR_JOHTO 3\n`;
  /** In Elm's lab, just off the boat, with this many Pokémon. */
  const inLab = async (size: number) => {
    const trip = readJohtoReplay('j1-trip.replay');
    const party = ['INFERNAPE 70', 'STARAPTOR 65', 'BIDOOF 20', 'SHINX 20', 'BUDEW 20', 'ZUBAT 20'].slice(0, size).map((p, i) => `party ${i} platinum:SPECIES_${p}`);
    return playedTo(`${party.join('\n')}\n${trip.slice(trip.indexOf('set flag'), trip.indexOf('+0 press right\nuntil position 6 6'))}`);
  };

  for (const size of [1, 5, 6])
    it(`the machine beside Elm gives no Pokémon before his partner, with ${size} in the party`, async () => {
      const start = savedGame(await inLab(size));
      const { game: before } = await playedFrom(start, `until idle\n${machine('johto:Text_ElmMachine')}`);
      expect(before.state.party.map((m) => m.species)).toEqual(start.state.party.map((m) => m.species));
      expect(before.state.flags['hgss:FLAG_GOT_STARTER' as Id]).toBeFalsy();
      const talked = savedGame(before);
      if (size === 6) return void (await playedFrom(talked, `until idle\n${talkToElm}until idle\n+0 assert var johto:VAR_JOHTO 1`));
      // After Elm's gift the machine says what HeartGold's says.
      const { game: after } = await playedFrom(talked, `until idle\n${takesChikorita}${machine('hgss:msg_0543_T20R0101_00015')}`);
      expect(after.state.party).toHaveLength(size + 1);
      expect(after.state.party.at(-1)).toMatchObject({ species: 'platinum:SPECIES_CHIKORITA', level: 45 });
    }, 300_000);

  it("a save whose player took the machine's Turtwig (0.37.1 and before) keeps it, and Elm's errand goes on to its end", async () => {
    const { game } = await playedFrom(savedGame(await inLab(1)), `until idle\n${walk(['right', 8, 6], ['up', 8, 5])}`);
    // What the machine ran until then: its scene ends with the player at 4,7.
    game.scripts.start({ label: 'hgss:scr_seq_T20R0101_012' as Id, zone: game.state.player.zone, source: 'bg' });
    // The first choice, and no nickname.
    let button: 'a' | 'b' = 'a';
    for (let i = 0; i < 3000 && !game.canSave(); i++) {
      if (i % 8 === 0) button = game.state.party.length > 1 ? 'b' : 'a';
      if (i % 8 === 0) game.press(button);
      if (i % 8 === 1) game.release(button);
      game.tick();
    }
    const wrong = savedGame(game);
    const own = ['platinum:SPECIES_INFERNAPE', 'platinum:SPECIES_TURTWIG'];
    expect(wrong.state.party.map((m) => m.species)).toEqual(own);
    // The machine points to Elm, who gives his partner. On the way out HeartGold's scenes after a first Pokémon play: the aide's Potions, and the friend.
    const out = `${walk(['left', 4, 6])}+0 press down\nuntil message 600\n+0 release down\nadvance text 6000\nuntil idle\n+0 press down\nuntil state player.zone "hgss:MAP_NEW_BARK" 600\n+0 release down\nuntil message 600\nadvance text 6000\nuntil idle\n`;
    const { game: town } = await playedFrom(wrong, `until idle\n${walk(['up', 4, 6])}${machine('johto:Text_ElmMachine')}${takesChikorita}${out}`);
    expect(town.state.party.map((m) => m.species)).toEqual([...own, 'platinum:SPECIES_CHIKORITA']);
    expect(town.state.vars).toMatchObject({ 'hgss:VAR_PLAYER_STARTER': 152, 'hgss:VAR_SCENE_ELMS_LAB': 2, 'hgss:VAR_SCENE_NEW_BARK_TOWN_OW': 2 });
    // Mr. Pokémon, the rival with the starter strong against Chikorita, and the police.
    const errand = part('j2-errand.replay', "HeartGold's meeting", 'north again').replace('TRAINER_PASSERBY_BOY_3', 'TRAINER_PASSERBY_BOY_2');
    await playedFrom(at(savedGame(town), 'ROUTE_30', 568, 297, 'up'), `until idle\n+0 press up\nuntil state player.zone "hgss:MAP_ROUTE_30_MR_POKEMON_HOUSE" 600\n+0 release up\n${errand}`, 'arrival');
  }, 600_000);

  it('saves: a Platinum save loads with Johto; a save in Sinnoh loads without it; a save in New Bark refuses', async () => {
    const plain = savedGame(newGame(1, [platinum]));
    // Without Johto made, with Johto loaded: the add-on and the expansion are added.
    const withJohto = newGame(1);
    expect(withJohto.load(structuredClone(plain)).added.sort()).toEqual(['hgss@1.1.0', 'johto@0.11.1']);
    // In New Bark, with a Johto partner and Apricorn Box: refused without them, the refusal naming what still uses them.
    const game = await arrived();
    const inJohto = savedGame(game);
    expect(inJohto.state.player.zone).toBe('hgss:MAP_NEW_BARK_ELMS_LAB_1F');
    expect(() => newGame(1, [platinum]).load(structuredClone(inJohto))).toThrow(PackMismatchError);
    expect(() => newGame(1, [platinum]).load(structuredClone(inJohto))).toThrow(/still uses (hgss|johto)/);
    // Back in Sinnoh with nothing of Johto (a save before the partner): loads without them.
    const sinnoh = newGame(1);
    const r = await runReplay(gameDriver(sinnoh), 'party 0 platinum:SPECIES_INFERNAPE 70\nset flag platinum:FLAG_GAME_COMPLETED true\nwarp platinum:MAP_HEADER_CANALAVE_CITY 44 751 right\nuntil idle', { registries: sinnoh.registries, seed: 1 });
    expect(r.error).toBeUndefined();
    const back = newGame(1, [platinum]);
    expect(back.load(structuredClone(savedGame(sinnoh))).removed.sort()).toEqual(['hgss@1.1.0', 'johto@0.11.1']);
    expect(back.state.player.zone).toBe('platinum:MAP_HEADER_CANALAVE_CITY');
  }, 300_000);

  it('the sailors stand on tiles the player reaches, the Canalave one beside the ship', () => {
    const { registries } = loadGamePacks([platinum, hgss, johto]);
    const tile = (zoneId: string, x: number, z: number) => {
      const zone = registries.zones.get(zoneId as Id)!;
      const m = registries.matrices.get(zone.matrix)!;
      const chunk = registries.chunks.get(m.chunks[Math.floor(x / 32) + Math.floor(z / 32) * m.width]!)!;
      return chunk.tiles[(x % 32) + (z % 32) * 32]!;
    };
    for (const [zone, x, z] of [['hgss:MAP_NEW_BARK', 700, 400], ['hgss:MAP_NEW_BARK', 699, 400], ['platinum:MAP_HEADER_CANALAVE_CITY', 45, 751], ['platinum:MAP_HEADER_CANALAVE_CITY', 44, 751]] as const) expect(tile(zone, x, z) & 0x8000, `${zone} ${x},${z}`).toBe(0);
  });
});

