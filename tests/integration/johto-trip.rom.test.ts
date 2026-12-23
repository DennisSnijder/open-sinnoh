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
 * - Saves: a Platinum save without Johto loads with it, a save in Sinnoh loads without it, a save in New Bark refuses.
 * - Without the add-on the expansion does not load; its text fits the message box.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { PackError, type Id, type PackData } from '@opensinnoh/core';
import { gameDriver, loadGamePacks, PackMismatchError } from '@opensinnoh/game';
import { DETERMINISM, runReplay } from '../replay.ts';
import { levelledTrainer } from '@opensinnoh/contracts';
import { layoutMessage, measureWith, overflow } from '../../packages/text/src/layout.ts';
import { johtoGame, johtoPacks, playedTo, playJohto, readJohtoReplay, savedGame, talkSweep } from '../johto-game.ts';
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
      const { game, result, battles, started } = await playJohto('j1-trip.replay', seed, true);
      console.log(`j1-trip seed ${seed}: ${result.ticks} ticks, ${result.assertions} asserts; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}; battles ${JSON.stringify(battles.map((b) => b.levels))}`);
      expect(result.error).toBeUndefined();
      expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
      expect(game.log.report().map((s) => s.key).sort()).toEqual(STUBS);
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
      const { game, result } = await playJohto('j1-blackout.replay', seed, true);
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

  it("every line of the expansion's text fits the message box in the ROM font, a 7-letter name included", () => {
    const { registries } = loadGamePacks([platinum, hgss, johto]);
    const font = registries.fonts.get('platinum:FONT_MESSAGE' as Id)!;
    const glyph = new Map([...font.chars].map((c, i) => [c, { index: i, width: font.widths[i]! }]));
    const measure = measureWith({ cellWidth: font.cellWidth, glyph });
    const texts = (johto.registries.texts ?? []) as unknown as { id: Id; text: string }[];
    expect(texts.length).toBeGreaterThan(30);
    expect(texts.flatMap((t) => overflow(layoutMessage(t.text, ['WWWWWWW'], measure)).map((o) => `${t.id}: ${o}`))).toEqual([]);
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

  it('saves: a Platinum save loads with Johto; a save in Sinnoh loads without it; a save in New Bark refuses', async () => {
    const plain = savedGame(newGame(1, [platinum]));
    // Without Johto made, with Johto loaded: the add-on and the expansion are added.
    const withJohto = newGame(1);
    expect(withJohto.load(structuredClone(plain)).added.sort()).toEqual(['hgss@1.1.0', 'johto@0.3.0']);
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
    expect(back.load(structuredClone(savedGame(sinnoh))).removed.sort()).toEqual(['hgss@1.1.0', 'johto@0.3.0']);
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

