/**
 * HeartGold H3's data half on the real ROM (OPENSINNOH_HGSS_ROM; docs/research/heartgold-1.md): every trainer party and
 * wild encounter slot resolves to real species, moves and items the battle maps, the trainers' gender and ability
 * override byte reaches the battle, HeartGold's own trainer AI is imported and decodes, and wild battles on Route 29's
 * grass and trainer battles on that AI run to their end through the controller (headless, the soak's seeded player), on
 * HeartGold's backdrops, platforms, healthboxes, buttons and pictures, with its battle, victory and eyes-meet music.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { PRNG } from '@pkmn/sim';
import { abilityFor, createPokemon, createTrainerPokemon, monGender, Prng, type Id, type Pokemon } from '@opensinnoh/core';
import { dexOf, pokeBallOf, type Battle, type BattleSetup, type Registries, type Trainer } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks } from '@opensinnoh/game';
import { NitroFs, readNarc } from '@opensinnoh/nds';
import { createBattle } from './controller.ts';
import { simData, simSet } from './sim/dex.ts';
import { createAiDex } from './ai/dex.ts';
import { decodeAiScript } from './ai/opcodes.ts';
import { readTrainerHeader, readTrainerParty } from '../../importer/src/formats/data.ts';
import { encounterSlots } from '../../world/src/encounters.ts';
import { battleScene } from '../../world/src/battle-setup.ts';
import { battleBgm, victoryBgm } from '../../game/src/battle-music.ts';
import { playSoak, type SoakFacility, type SoakWorld } from '../../../tests/battle-soak.ts';
import { HEARTGOLD_ROM, hgssSlice } from '../../../tests/hgss-rom.ts';
import { idle } from './controller/idle.ts';

const H = (s: string) => `heartgold:${s}` as Id;
const NOT_POKEMON = [H('SPECIES_NONE'), H('SPECIES_EGG'), H('SPECIES_BAD_EGG')];

describe.skipIf(!HEARTGOLD_ROM)('HeartGold battle data (OPENSINNOH_HGSS_ROM)', () => {
  let reg: Registries;
  const log = new CountingStubLog(() => {});
  let data: ReturnType<typeof simData>;
  beforeAll(() => {
    const { pack } = hgssSlice();
    reg = loadGamePacks([pack]).registries;
    data = simData(reg, log);
  });

  /** A party of one for the player: `species` at `level`, its default moves. */
  const playerMon = (species: string, level: number): Pokemon =>
    createPokemon(dexOf(reg), { species: H(`SPECIES_${species}`), level, pid: 0x1234_5679, ivs: 20, otId: 0x0001_0002, otName: 'Ethan', otGender: 'male', ball: pokeBallOf(reg) });
  const world = (): SoakWorld => ({ reg }) as SoakWorld;

  it('imports the battle records and maps every species, move and item to the sim', () => {
    expect([reg.species.size, reg.moves.size, reg.abilities.size, reg.types.size, reg.natures.size, reg.items.size, reg.trainers.size, reg.encounters.size]).toEqual([496, 467, 123, 18, 25, 515, 738, 142]);
    const unmapped = [...reg.species.keys()].filter((id) => {
      try {
        data.species(id);
        return false;
      } catch {
        return true;
      }
    });
    expect(unmapped).toEqual(NOT_POKEMON);
    for (const m of reg.moves.values()) expect(() => data.move(m.id), m.id).not.toThrow();
    for (const i of reg.items.values()) expect(() => data.item(i.id), i.id).not.toThrow();
    // The Johto starters and the Apricorn balls are HeartGold's own records.
    expect(reg.species.get(H('SPECIES_CYNDAQUIL'))!.regionalDex).toBe(4);
    expect(reg.items.get(H('ITEM_FAST_BALL'))!.pocket).toBe('balls');
    expect(log.report().map((s) => s.key)).toEqual([]);
  });

  it("imports HeartGold's trainer AI: Platinum's script and tables, HeartGold's item routine, every move and item readable", () => {
    const dex = createAiDex(reg);
    const s = dex.script;
    expect(s.id).toBe(H('TRAINER_AI'));
    expect(s.itemAi).toBe('heartgold');
    expect(s.code).toHaveLength(10607);
    expect(s.flags).toHaveLength(32);
    expect(decodeAiScript(s.code, s.flags.map((f) => f.entry)).errors).toEqual([]);
    expect([s.noDamageCalcEffects.length, s.altPowerEffects.length, s.weightToPower.length]).toEqual([13, 11, 5]);
    // The AI reads every move's effect and every item's hold effect by decomp number: HeartGold's names give them all.
    for (const m of reg.moves.values()) expect(() => dex.move(m.sourceIndex!), m.id).not.toThrow();
    for (const i of reg.items.values()) if (i.sourceIndex) expect(() => dex.item(i.sourceIndex!), i.id).not.toThrow();
    for (const t of reg.trainers.values()) for (const it of t.items) expect(dex.itemNumber(it), `${t.id} ${it}`).toBeGreaterThan(0);
  });

  it("imports the battle scene's art: every zone's backdrop and platforms, the healthboxes and buttons, every Pokémon and trainer class", () => {
    const sheet = (path: string) => expect(reg.ui2d.has(H(`ui2d/${path}`)), path).toBe(true);
    expect([reg.battleBackgrounds.size, reg.battleTerrains.size]).toEqual([23, 24]);
    for (const z of reg.zones.values()) {
      const scene = battleScene(z, 'NONE', false, 'night');
      expect(reg.battleBackgrounds.has(scene.background!), z.id).toBe(true);
      expect(reg.battleTerrains.has(scene.terrain!), z.id).toBe(true);
    }
    // Route 29's grass: the plain backdrop over the grass platforms (BattleBg 0, the tall grass under the player).
    expect(battleScene(reg.zones.get(H('MAP_ROUTE_29'))!, 'TALL_GRASS', false, 'day')).toEqual({ background: H('BACKGROUND_PLAIN'), terrain: H('TERRAIN_GRASS'), time: 'day' });
    for (const t of reg.battleTerrains.values()) for (const side of [t.player, t.enemy]) for (const time of ['day', 'twilight', 'night'] as const) expect(reg.ui2d.has(side[time]), t.id).toBe(true);
    for (const n of ['enemy', 'player_singles', 'player_doubles', 'safari', 'parts', 'digits']) sheet(`battle/healthbox/${n}`);
    for (const n of ['fight', 'bag', 'pokemon', 'run', 'cancel', 'yes', 'no', 'move_fire', 'move_empty', 'target_0', 'target_link']) sheet(`battle/buttons/${n}`);
    for (const n of ['type_icons', 'party_gauge', 'shadows', 'ball_throws/poke_ball', 'ball_throws/master_ball', 'ball_throws/sport_ball']) sheet(`battle/${n}`);
    // Every Pokémon (the egg included) has its pictures; Spiky-eared Pichu is HeartGold's own form.
    expect(reg.pokemonSprites.size).toBe(494);
    expect(reg.pokemonSprites.get(H('SPECIES_PICHU'))!.forms.map((f) => f.name)).toEqual(['base', 'spiky_eared']);
    expect(reg.trainerSprites.size).toBe(129);
    for (const t of reg.trainers.values()) expect(reg.trainerSprites.get(t.class)?.front, t.id).toBeDefined();
    for (const c of ['PKMN_TRAINER_ETHAN', 'PKMN_TRAINER_LYRA']) expect(reg.trainerSprites.get(H(`TRAINERCLASS_${c}`))!.back).toBeDefined();
  });

  it('picks the battle, victory and eyes-meet music among its own sequences', () => {
    const wild: BattleSetup = { kind: 'wild', trainers: [], wild: [{ species: H('SPECIES_PIDGEY'), level: 3 }], background: null, terrain: null, time: 'day' };
    expect([battleBgm(wild, reg), victoryBgm(wild, reg)]).toEqual([H('SEQ_GS_VS_NORAPOKE'), H('SEQ_GS_WIN2')]);
    for (const t of reg.trainers.values()) {
      const setup: BattleSetup = { kind: 'trainer', trainers: [t.id], wild: [], background: null, terrain: null, time: 'day' };
      for (const m of [battleBgm(setup, reg), victoryBgm(setup, reg), t.encounterBgm!]) expect(reg.sequences.has(m as Id), `${t.id} ${String(m)}`).toBe(true);
    }
    const falkner = [...reg.trainers.values()].find((t) => t.class === H('TRAINERCLASS_LEADER_FALKNER'))!;
    expect(battleBgm({ kind: 'trainer', trainers: [falkner.id], wild: [], background: null, terrain: null, time: 'day' }, reg)).toBe(H('SEQ_GS_VS_GYMREADER'));
    // Youngster Joey's eyes-meet music is the Johto boy's.
    const youngster = [...reg.trainers.values()].find((t) => t.class === H('TRAINERCLASS_YOUNGSTER'))!;
    expect(youngster.encounterBgm).toBe(H('SEQ_GS_EYE_J_SHOUNEN'));
  });

  it('every trainer party resolves and builds a legal sim team', () => {
    const dex = dexOf(reg);
    let mons = 0;
    for (const t of reg.trainers.values()) {
      for (const m of t.party) {
        expect(NOT_POKEMON, t.id).not.toContain(m.species);
        for (const mv of m.moves ?? []) expect(reg.moves.has(mv), `${t.id} ${mv}`).toBe(true);
        if (m.item) expect(reg.items.has(m.item), `${t.id} ${m.item}`).toBe(true);
      }
      for (const it of t.items) expect(reg.items.has(it), `${t.id} ${it}`).toBe(true);
      if (!t.party.length) continue;
      const party = t.party.map((m) => createTrainerPokemon(dex, m, t.name, pokeBallOf(reg)));
      const sim = data.createBattle('trainer', 'singles', { prng: new PRNG('sodium,00000000000000000000000000000000') } as never);
      sim.setPlayer('p1', { name: 'trainer', team: party.map((m) => simSet(data, dex, m, t.name)) } as never);
      sim.setPlayer('p2', { name: 'player', team: [simSet(data, dex, party[0]!, 'x')] } as never);
      party.forEach((m, i) => {
        const s = sim.p1.pokemon[i]!;
        expect(s.species.id, `${t.id} #${i + 1}`).toBe(data.species(m.species, m.form));
        expect(s.baseMoveSlots.map((x) => x.id), `${t.id} #${i + 1}`).toEqual(m.moves.map((x) => data.move(x)));
        mons++;
      });
    }
    expect(mons).toBeGreaterThan(1500);
    expect(log.report().map((s) => s.key)).toEqual([]);
  });

  it('every encounter slot and replacement resolves to a Pokémon, and every zone names a table there is', () => {
    let slots = 0;
    for (const e of reg.encounters.values()) {
      const all = [...e.land, ...e.surf, ...e.oldRod.slots, ...e.goodRod.slots, ...e.superRod.slots, ...(e.rockSmash?.slots ?? [])].map((s) => s.species);
      for (const list of Object.values(e.variants)) all.push(...list.map((v) => v.species));
      for (const sp of all) {
        expect(NOT_POKEMON, e.id).not.toContain(sp);
        expect(() => data.species(sp), `${e.id} ${sp}`).not.toThrow();
      }
      slots += all.length;
    }
    expect(slots).toBeGreaterThan(3000);
    const route29 = reg.zones.get(H('MAP_ROUTE_29'))!;
    expect(route29.encounters).toBe(H('encounters_r29'));
    for (const z of reg.zones.values()) if (z.encounters) expect(reg.encounters.has(z.encounters), z.id).toBe(true);
    // Route 29 at night: Hoothoot instead of Pidgey (the night species).
    const r29 = reg.encounters.get(H('encounters_r29'))!;
    expect(r29.landRate).toBeGreaterThan(0);
    expect(r29.variants.night!.some((v) => v.species === H('SPECIES_HOOTHOOT'))).toBe(true);
  });

  it("applies the override byte: each overridden Pokémon has the forced gender and ability slot (read from the ROM's parties)", () => {
    const fs = new NitroFs(new Uint8Array(readFileSync(HEARTGOLD_ROM!)));
    const trData = readNarc(fs.file('/a/0/5/5'));
    const trPoke = readNarc(fs.file('/a/0/5/6'));
    const dex = dexOf(reg);
    let overridden = 0;
    trData.forEach((m, i) => {
      const raw = readTrainerParty(trPoke[i]!, readTrainerHeader(m), true);
      const t = [...reg.trainers.values()].find((x) => x.sourceIndex === i)!;
      raw.forEach((p, k) => {
        if (!p.override) return;
        overridden++;
        const mon = createTrainerPokemon(dex, t.party[k]!, t.name, pokeBallOf(reg));
        const stats = dex.form(mon.species, mon.form);
        const gender = p.override & 0xf;
        if (gender && stats.genderRatio > 0 && stats.genderRatio < 254) expect(monGender(dex, mon), `${t.id} #${k + 1}`).toBe(gender === 1 ? 'male' : 'female');
        const ability = p.override >> 4;
        if (ability && stats.abilities[1]) expect(mon.ability, `${t.id} #${k + 1}`).toBe(stats.abilities[ability - 1]);
      });
    });
    expect(overridden).toBeGreaterThan(0);
  });

  it('a trainer whose lead has the override byte battles with it through the controller, to the end', () => {
    const dex = dexOf(reg);
    const fs = new NitroFs(new Uint8Array(readFileSync(HEARTGOLD_ROM!)));
    const trData = readNarc(fs.file('/a/0/5/5'));
    const trPoke = readNarc(fs.file('/a/0/5/6'));
    // The first single-battle trainer whose lead's gender override decides (a species with both genders).
    const index = trData.findIndex((m, i) => {
      const header = readTrainerHeader(m);
      const lead = readTrainerParty(trPoke[i]!, header, true)[0];
      const t = [...reg.trainers.values()].find((x) => x.sourceIndex === i);
      if (!lead || !(lead.override! & 0xf) || !t || t.double) return false;
      const ratio = dex.form(t.party[0]!.species, t.party[0]!.form ?? 0).genderRatio;
      return ratio > 0 && ratio < 254;
    });
    expect(index).toBeGreaterThanOrEqual(0);
    const trainer = [...reg.trainers.values()].find((x) => x.sourceIndex === index)!;
    const lead = createTrainerPokemon(dex, trainer.party[0]!, trainer.name, pokeBallOf(reg));
    const forced = (readTrainerParty(trPoke[index]!, readTrainerHeader(trData[index]!), true)[0]!.override! & 0xf) === 1 ? 'male' : 'female';
    expect(monGender(dex, lead)).toBe(forced);
    expect(lead.ability).toBe(abilityFor(dex.form(lead.species, lead.form), lead.pid));

    const setup: BattleSetup = { kind: 'trainer', trainers: [trainer.id], wild: [], background: null, terrain: null, time: 'day' };
    const top = Math.max(...trainer.party.map((m) => m.level));
    const party = [playerMon('TYPHLOSION', Math.min(100, top + 10)), playerMon('FERALIGATR', Math.min(100, top + 10))];
    // The controller's own enemy lead: the gender the battle shows.
    const b = createBattle(setup, { registries: reg, party: structuredClone(party), bag: {}, pc: { current: { box: 0, name: 'BOX 1' }, free: { box: 0, name: 'BOX 1' }, metBebe: false }, met: { zone: null, date: null }, player: { name: 'Ethan', gender: 'male', trainerId: 1, rival: 'Silver' }, money: 3000, badges: 0, caught: [], seed: 7, textSpeed: 1, log: new CountingStubLog(() => {}) }) as Battle;
    let shown: string | undefined;
    for (let i = 0; i < 5000 && !shown; i++) {
      shown = b.view().battlers.find((x) => x.side === 'enemy' && x.visible)?.gender;
      b.step(idle(b));
    }
    expect(shown).toBe(forced);

    const result = playSoak(world(), { facility: 'late-game' as SoakFacility, seed: 1, setup, party, bag: {}, label: trainer.id });
    expect(['won', 'lost']).toContain(result.outcome);
  });

  /** The first trainers by number that match: a party, AI flags past AI_FLAG_BASIC, and the filter's own test. */
  const pick = (n: number, ok: (t: Trainer) => boolean): Trainer[] =>
    [...reg.trainers.values()]
      .filter((t) => t.party.length && t.ai > 1 && ok(t))
      .sort((a, b) => a.sourceIndex! - b.sourceIndex!)
      .slice(0, n);

  it("trainer battles run to their end on HeartGold's AI, items and doubles included, with no stub", () => {
    // Trainers with battle items, trainers with the expert flags, and a double battle.
    const cases = [...pick(3, (t) => !t.double && t.items.length > 0), ...pick(2, (t) => !t.double && t.ai >= 7), ...pick(1, (t) => t.double)];
    expect(cases).toHaveLength(6);
    for (const trainer of cases) {
      const label = trainer.id;
      const lvl = Math.min(100, Math.max(...trainer.party.map((m) => m.level)) + 5);
      const party = [playerMon('TYPHLOSION', lvl), playerMon('FERALIGATR', lvl), playerMon('MEGANIUM', lvl)];
      const setup: BattleSetup = { kind: 'trainer', trainers: [trainer.id], wild: [], ...battleScene(reg.zones.get(H('MAP_ROUTE_30'))!, 'NONE', false, 'day'), ...(trainer.double ? { topology: 'double' as const } : {}) };
      const result = playSoak(world(), { facility: 'late-game' as SoakFacility, seed: 3, setup, party, bag: {}, label });
      expect(['won', 'lost'], label).toContain(result.outcome);
      // Only the moves' animations are missing (the scene's half of H3): they play none and are counted.
      expect(Object.keys(result.stubs).filter((k) => !k.startsWith('[stub] anim:')), label).toEqual([]);
    }
  });

  it.each([1, 2, 3, 4, 5])("a wild battle on Route 29's grass runs to its end (seed %i)", (seed) => {
    const table = reg.encounters.get(reg.zones.get(H('MAP_ROUTE_29'))!.encounters!)!;
    const { roll } = encounterSlots(table, 'TALL_GRASS', new Prng(seed), { count: 0 }, 'day', false);
    expect(table.land.map((s) => s.species).concat(table.variants.day!.map((v) => v.species))).toContain(roll.species);
    const setup: BattleSetup = { kind: 'wild', trainers: [], wild: [{ species: roll.species, level: roll.level }], ...battleScene(reg.zones.get(H('MAP_ROUTE_29'))!, 'TALL_GRASS', false, 'day') };
    const result = playSoak(world(), { facility: 'late-game' as SoakFacility, seed, setup, party: [playerMon('CYNDAQUIL', 5)], bag: {}, label: `Route 29 ${roll.species} L${roll.level}` });
    expect(['won', 'lost', 'fled', 'enemy-fled', 'caught']).toContain(result.outcome);
    // Nothing is stubbed: the moves play HeartGold's own animations (hgss-anim.rom.test.ts covers them all).
    expect(Object.keys(result.stubs)).toEqual([]);
  });
});
