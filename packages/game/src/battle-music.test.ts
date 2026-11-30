/** Battle and victory music by encounter (decomp enc_effects.c, battle_controller_player.c) and the red gauge rule. */
import { describe, expect, it } from 'vitest';
import type { BattleSetup, Registries } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { battleBgm, redHp, victoryBgm } from './battle-music.ts';
import { loadGamePacks } from './packs.ts';
import { readPack } from '../test/packs.ts';

const F = (s: string) => `fixture:${s}` as Id;
const base = loadGamePacks([readPack('fixture')]).registries;

function reg(classId: string, double = false, ns = 'platinum'): Registries {
  const t = [...base.trainers.values()][0]!;
  return { ...base, trainers: new Map([[F('T'), { ...t, id: F('T'), class: `${ns}:${classId}` as Id, double }]]) } as Registries;
}
const hg = (classId: string, double = false) => reg(classId, double, 'heartgold');
const HG = (seq: string) => `heartgold:SEQ_GS_${seq}`;

const setup = (kind: 'wild' | 'trainer', species = 'platinum:SPECIES_BIDOOF'): BattleSetup => ({
  kind,
  trainers: kind === 'wild' ? [] : [F('T')],
  wild: kind === 'wild' ? [{ species: species as Id, level: 5 }] : [],
  background: null,
  terrain: null,
  time: 'day',
});

describe('battle music', () => {
  it('picks the battle music by trainer class and wild species (decomp sequence numbers)', () => {
    expect(battleBgm(setup('wild'), reg('X'))).toBe(1116);
    expect(battleBgm(setup('wild', 'platinum:SPECIES_GIRATINA'), reg('X'))).toBe(1201);
    expect(battleBgm(setup('trainer'), reg('TRAINER_CLASS_YOUNGSTER'))).toBe(1119);
    expect(battleBgm(setup('trainer'), reg('TRAINER_CLASS_LEADER_ROARK'))).toBe(1117);
    expect(battleBgm(setup('trainer'), reg('TRAINER_CLASS_RIVAL'))).toBe(1124);
    // Galactic before doubles; a double battle plays the trainer music, except Volkner's.
    expect(battleBgm(setup('trainer'), reg('TRAINER_CLASS_GALACTIC_GRUNT_MALE', true))).toBe(1123);
    expect(battleBgm(setup('trainer'), reg('TRAINER_CLASS_LEADER_ROARK', true))).toBe(1119);
    expect(battleBgm(setup('trainer'), reg('TRAINER_CLASS_LEADER_VOLKNER', true))).toBe(1117);
  });

  it('picks the victory music by trainer class', () => {
    expect(victoryBgm(setup('wild'), reg('X'))).toBe(1127);
    expect(victoryBgm(setup('trainer'), reg('TRAINER_CLASS_YOUNGSTER'))).toBe(1128);
    expect(victoryBgm(setup('trainer'), reg('TRAINER_CLASS_LEADER_ROARK'))).toBe(1129);
    expect(victoryBgm(setup('trainer'), reg('TRAINER_CLASS_COMMANDER_MARS'))).toBe(1131);
    expect(victoryBgm(setup('trainer'), reg('TRAINER_CLASS_GALACTIC_BOSS'))).toBe(1132);
  });

  it("picks HeartGold's battle and victory music by its classes and species (BattleSetup_GetTransitionAndMusicParam)", () => {
    expect(battleBgm(setup('wild', 'heartgold:SPECIES_PIDGEY'), hg('X'))).toBe(HG('VS_NORAPOKE'));
    expect(battleBgm(setup('wild', 'heartgold:SPECIES_SUICUNE'), hg('X'))).toBe(HG('VS_SUICUNE'));
    expect(battleBgm(setup('wild', 'heartgold:SPECIES_KYOGRE'), hg('X'))).toBe(HG('VS_KODAI'));
    expect(battleBgm(setup('trainer'), hg('TRAINERCLASS_YOUNGSTER'))).toBe(HG('VS_TRAINER'));
    expect(battleBgm(setup('trainer'), hg('TRAINERCLASS_LEADER_FALKNER'))).toBe(HG('VS_GYMREADER'));
    expect(battleBgm(setup('trainer'), hg('TRAINERCLASS_LEADER_BROCK'))).toBe(HG('VS_GYMREADER_KANTO'));
    expect(battleBgm(setup('trainer'), hg('TRAINERCLASS_RIVAL'))).toBe(HG('VS_RIVAL'));
    expect(battleBgm(setup('trainer'), hg('TRAINERCLASS_TEAM_ROCKET'))).toBe(HG('VS_ROCKET'));
    // A double keeps the Rockets', Red's and the Kimono Girls' music; everyone else's is the trainer music.
    expect(battleBgm(setup('trainer'), hg('TRAINERCLASS_TEAM_ROCKET', true))).toBe(HG('VS_ROCKET'));
    expect(battleBgm(setup('trainer'), hg('TRAINERCLASS_LEADER_CLAIR', true))).toBe(HG('VS_TRAINER'));
    expect(victoryBgm(setup('wild', 'heartgold:SPECIES_PIDGEY'), hg('X'))).toBe(HG('WIN2'));
    expect(victoryBgm(setup('trainer'), hg('TRAINERCLASS_YOUNGSTER'))).toBe(HG('WIN1'));
    expect(victoryBgm(setup('trainer'), hg('TRAINERCLASS_CHAMPION'))).toBe(HG('WIN3'));
  });

  it("plays the hgss add-on's Johto music in Platinum's scene: its trainers' classes, and Platinum's species in its zones", () => {
    const johto = 'hgss:MAP_ROUTE_29' as Id;
    expect(battleBgm(setup('wild', 'platinum:SPECIES_PIDGEY'), reg('X'), johto)).toBe('hgss:SEQ_GS_VS_NORAPOKE');
    expect(victoryBgm(setup('wild', 'platinum:SPECIES_PIDGEY'), reg('X'), johto)).toBe('hgss:SEQ_GS_WIN2');
    expect(battleBgm(setup('trainer'), reg('TRAINERCLASS_YOUNGSTER', false, 'hgss'), johto)).toBe('hgss:SEQ_GS_VS_TRAINER');
    // In Sinnoh the same wild Pokémon plays Platinum's; a Platinum trainer in Johto plays Platinum's (a mod's).
    expect(battleBgm(setup('wild', 'platinum:SPECIES_PIDGEY'), reg('X'), 'platinum:MAP_HEADER_ROUTE_201' as Id)).toBe(1116);
    expect(battleBgm(setup('trainer'), reg('TRAINER_CLASS_YOUNGSTER'), johto)).toBe(1119);
  });

  it('the low-HP beep: a red gauge is 1–9 of 48 pixels, never at full HP', () => {
    expect(redHp(20, 100)).toBe(true);
    expect(redHp(21, 100)).toBe(false);
    expect(redHp(1, 100)).toBe(true);
    expect(redHp(0, 100)).toBe(false);
    expect(redHp(1, 1)).toBe(false);
  });
});
