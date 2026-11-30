/**
 * Johto J1 headless (docs/research/johto-expansion.md §4; both ROMs: OPENSINNOH_NDS_ROM and OPENSINNOH_HGSS_ROM): the
 * `hgss` add-on's Johto beside Platinum, and the bundled `johto` expansion.
 *
 * - `j1-trip`: a post-game trainer talks to the Canalave sailor, sails to New Bark, takes Elm's partner, walks Route 29
 *   by morning and by night (the species follow the period), meets Cherrygrove's guide, heals at the Center, buys at the
 *   mart (Johto's stock for no Johto badge), beats Route 30's three trainers at the band, is turned back at the open
 *   part's edge and sails home; twice on seeds 1–3, with save round trips. The battles' levels and music are probed.
 * - `j1-blackout`: a blackout on Route 30 returns to Cherrygrove's Pokémon Center.
 * - The stubs met on the way are exactly `STUBS`.
 * - Every J1 zone loads; every person and sign there runs to its end (no throw, no stuck scene).
 * - Saves: a Platinum save without Johto loads with it, a save in Sinnoh loads without it, a save in New Bark refuses.
 * - Without the add-on the expansion does not load; its text fits the message box.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createBattle } from '@opensinnoh/battle';
import type { AudioCommand, Id } from '@opensinnoh/contracts';
import type { PackData, ReplayLine } from '@opensinnoh/core';
import { CountingStubLog, createGame, gameDriver, loadGamePacks, PackError, PackMismatchError, runReplay, type Game } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { layoutMessage, measureWith, overflow } from '../../packages/text/src/layout.ts';
import { spawnPoint } from '../../packages/cli/src/sweep.ts';
import { JOHTO_ROMS, johtoPack, johtoSlice } from '../johto-rom.ts';
import { romSlice } from '../rom.ts';

const dir = join(import.meta.dirname, '../johto-replays');
const read = (file: string) => readFileSync(join(dir, file), 'utf8');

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
    platinum = romSlice().pack;
    hgss = johtoSlice();
    johto = johtoPack();
  }, 120_000);

  const newGame = (seed: number, packs = [platinum, hgss, johto], audio?: { send(c: AudioCommand): void }) =>
    createGame({ packs, createWorld, createScriptRunner, createBattle, createApp, seed, log: new CountingStubLog(() => {}), now: () => '2026-01-01T00:00:00.000Z', ...(audio ? { audio } : {}) });

  /** Plays a replay; the battles' enemy levels and the music started while each is up, by battle. */
  const play = async (file: string, seed: number, repeat: boolean) => {
    const started: Id[] = [];
    const game = newGame(seed, undefined, { send: (c) => void (c.op === 'start' && started.push(c.seq)) });
    const battles: { levels: number[]; species: Id[]; music: Id[] }[] = [];
    let open: (typeof battles)[number] | null = null;
    const beforeLine = (_line: ReplayLine) => {
      const b = game.snapshot().battle;
      if (!b) return void (open = null);
      if (!open) battles.push((open = { levels: [], species: [], music: [...started.slice(-3)] }));
      for (const x of b.battlers) if (x.side === 'enemy' && !open.species.includes(x.species)) open.levels.push(x.level), open.species.push(x.species);
    };
    const result = await runReplay(gameDriver(game), read(file), { registries: game.registries, seed, name: file, repeat, beforeLine });
    return { game, result, battles, started };
  };

  for (const seed of [1, 2, 3])
    it(`j1-trip: twice on seed ${seed}, with save round trips`, async () => {
      const { game, result, battles, started } = await play('j1-trip.replay', seed, true);
      console.log(`j1-trip seed ${seed}: ${result.ticks} ticks, ${result.assertions} asserts; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}; battles ${JSON.stringify(battles.map((b) => b.levels))}`);
      expect(result.error).toBeUndefined();
      expect(result).toMatchObject({ ok: true, determinism: 'identical', roundTrip: 'identical' });
      expect(game.log.report().map((s) => s.key).sort()).toEqual(STUBS);
      // Elm's partner, at the band of no Johto badge (45).
      expect(game.state.party.find((m) => m.species === 'platinum:SPECIES_CYNDAQUIL')?.level).toBe(45);
      // Wild Pokémon 5 below the band and up (Route 29's slots are Lv. 2–4: 40–42); Route 30's trainers' best at 45.
      const wild = game.battles.filter((b) => b.kind === 'wild' && b.result !== 'fled');
      expect(wild.map((b) => b.species[0])).toEqual(['platinum:SPECIES_SENTRET', 'platinum:SPECIES_HOOTHOOT']);
      const levels = battles.map((b) => Math.max(...b.levels));
      expect(levels.slice(0, 2).every((l) => l >= 40 && l <= 42)).toBe(true);
      expect(levels.slice(-3)).toEqual([45, 45, 45]);
      // Johto's music in Platinum's scene: the wild and trainer battle themes, the eyes-meet music, the towns'.
      for (const seq of ['hgss:SEQ_GS_VS_NORAPOKE', 'hgss:SEQ_GS_VS_TRAINER', 'hgss:SEQ_GS_EYE_J_SHOUNEN', 'hgss:SEQ_GS_T_WAKABA', 'hgss:SEQ_GS_R_1_29', 'hgss:SEQ_GS_C_YOSHINO']) expect(started, seq).toContain(seq);
    }, 600_000);

  for (const seed of [1, 2, 3])
    it(`j1-blackout: a blackout on Route 30 returns to Cherrygrove's Pokémon Center, seed ${seed}`, async () => {
      const { game, result } = await play('j1-blackout.replay', seed, true);
      expect(result.error).toBeUndefined();
      expect(result).toMatchObject({ ok: true, determinism: 'identical', roundTrip: 'identical' });
      expect(game.log.report().map((s) => s.key).sort()).toEqual(BLACKOUT_STUBS);
      expect(game.state.party[0]!.hp).toBe(game.state.party[0]!.maxHp);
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

  /** The game after the arrival and Elm's partner (j1-trip's first part), saved. */
  const arrived = async () => {
    const text = read('j1-trip.replay');
    const upTo = text.slice(0, text.indexOf('# out of the lab'));
    const game = newGame(1);
    const result = await runReplay(gameDriver(game), upTo, { registries: game.registries, seed: 1 });
    expect(result.error).toBeUndefined();
    return game;
  };

  it('every person and sign in J1\'s zones runs to its end: no throw, no scene stuck', async () => {
    const game = await arrived();
    const save = game.save();
    const stuck: string[] = [];
    let talked = 0;
    for (const zone of game.registries.zones.values()) {
      if (!J1_ZONES.test(zone.id)) continue;
      const state = structuredClone(save.state);
      const spawn = spawnPoint(zone, game.registries.matrices.get(zone.matrix)!, game.registries);
      state.player = { zone: zone.id, x: spawn.x, z: spawn.z, y: 0, facing: 'down' };
      game.load({ ...save, state }, 'arrival');
      for (let i = 0; i < 30; i++) game.tick();
      const shown = new Set(game.state.objects.filter((o) => o.zone === zone.id).map((o) => o.localId));
      const starts = [
        ...zone.events.objects.filter((o) => o.label && !o.trainer && shown.has(o.localId)).map((o) => ({ label: o.label!, lastTalked: o.localId, source: 'object' as const })),
        ...zone.events.bgs.filter((b) => b.kind !== 'hidden-item').map((b) => ({ label: b.label, source: 'bg' as const })),
      ];
      for (const s of starts) {
        const at = game.save();
        try {
          game.scripts.start({ ...s, zone: zone.id });
          let t = 0;
          for (; t < 6000 && (game.scripts.running() || game.app() || game.inBattle()); t++) {
            const button = game.app() ? 'b' : 'a';
            if (t % 8 === 0) game.press(button);
            if (t % 8 === 1) game.release(button);
            game.tick();
          }
          if (t >= 6000) stuck.push(`${zone.id} ${s.label}`);
          talked++;
        } catch (e) {
          stuck.push(`${zone.id} ${s.label}: ${(e as Error).message}`);
        }
        game.load(at);
      }
    }
    console.log(`J1 talk sweep: ${talked} scripts; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
    expect(talked).toBeGreaterThan(50);
    expect(stuck).toEqual([]);
  }, 600_000);

  it('saves: a Platinum save loads with Johto; a save in Sinnoh loads without it; a save in New Bark refuses', async () => {
    const vanilla = newGame(1, [platinum]);
    vanilla.load({ ...vanilla.save(), state: { ...vanilla.save().state } });
    const plain = vanilla.save();
    // Without Johto made, with Johto loaded: the add-on and the expansion are added.
    const withJohto = newGame(1);
    expect(withJohto.load(structuredClone(plain)).added.sort()).toEqual(['hgss', 'johto']);
    // In New Bark, with a Johto partner and Apricorn Box: refused without them, the refusal naming what still uses them.
    const game = await arrived();
    const inJohto = game.save();
    expect(inJohto.state.player.zone).toBe('hgss:MAP_NEW_BARK_ELMS_LAB_1F');
    expect(() => newGame(1, [platinum]).load(structuredClone(inJohto))).toThrow(PackMismatchError);
    expect(() => newGame(1, [platinum]).load(structuredClone(inJohto))).toThrow(/still uses (hgss|johto)/);
    // Back in Sinnoh with nothing of Johto (a save before the partner): loads without them.
    const sinnoh = newGame(1);
    const r = await runReplay(gameDriver(sinnoh), 'party 0 platinum:SPECIES_INFERNAPE 70\nset flag platinum:FLAG_GAME_COMPLETED true\nwarp platinum:MAP_HEADER_CANALAVE_CITY 44 751 right\nuntil idle', { registries: sinnoh.registries, seed: 1 });
    expect(r.error).toBeUndefined();
    const back = newGame(1, [platinum]);
    expect(back.load(structuredClone(sinnoh.save())).removed.sort()).toEqual(['hgss', 'johto']);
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

export type { Game };
