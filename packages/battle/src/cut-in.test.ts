import { describe, expect, it } from 'vitest';
import { chooseCutIn, CUT_IN_FLASH, CUT_INS, cutInTicks, linear, quadratic, type CutInInput } from './cut-in.ts';

const WILD: CutInInput = { trainerClass: null, species: 'SPECIES_BIDOOF', terrain: 'TERRAIN_GRASS', doubles: false, frontier: false, higher: false, art: true };
const TRAINER: CutInInput = { ...WILD, trainerClass: 'TRAINER_CLASS_YOUNGSTER', species: null };

describe('encounter cut-ins', () => {
  it('goes by the terrain and the higher level, for the wild and for ordinary trainers', () => {
    expect(chooseCutIn(WILD)).toBe('grass-lower');
    expect(chooseCutIn({ ...WILD, higher: true })).toBe('grass-higher');
    expect(chooseCutIn({ ...WILD, terrain: 'TERRAIN_WATER' })).toBe('water-lower');
    expect(chooseCutIn({ ...WILD, terrain: 'TERRAIN_CAVE', higher: true })).toBe('cave-higher');
    expect(chooseCutIn({ ...WILD, terrain: null })).toBe('grass-lower');
    expect(chooseCutIn(TRAINER)).toBe('trainer-grass-lower');
    expect(chooseCutIn({ ...TRAINER, terrain: 'TERRAIN_WATER', higher: true })).toBe('trainer-water-higher');
    expect(chooseCutIn({ ...TRAINER, terrain: 'TERRAIN_CAVE' })).toBe('trainer-cave-lower');
    // Any other place is the grass one's.
    expect(chooseCutIn({ ...TRAINER, terrain: 'TERRAIN_SNOW' })).toBe('trainer-grass-lower');
  });

  it('a Gym Leader, an Elite Four member and the Champion have their own, the rival none', () => {
    const of = (trainerClass: string, more: Partial<CutInInput> = {}) => chooseCutIn({ ...TRAINER, trainerClass, ...more });
    expect(of('TRAINER_CLASS_LEADER_ROARK')).toBe('leader-roark');
    expect(of('TRAINER_CLASS_ELITE_FOUR_FLINT')).toBe('league-flint');
    expect(of('TRAINER_CLASS_CHAMPION_CYNTHIA')).toBe('league-cynthia');
    expect(of('TRAINER_CLASS_RIVAL')).toBe('trainer-grass-lower');
    expect(of('TRAINER_CLASS_LEADER_ROARK', { art: false })).toBe('grass-lower');
    // Cynthia's tremble is the shorter one.
    expect(cutInTicks('league-cynthia')).toBeLessThan(cutInTicks('league-flint'));
  });

  it('doubles, Team Galactic, the Frontier and rare Pokémon', () => {
    const trainer = (more: Partial<CutInInput>) => chooseCutIn({ ...TRAINER, ...more });
    const wild = (species: string, more: Partial<CutInInput> = {}) => chooseCutIn({ ...WILD, species, ...more });
    expect(trainer({ doubles: true })).toBe('double');
    // The DS drops a Leader's own cut-in in a double battle, but not Team Galactic's.
    expect(trainer({ trainerClass: 'TRAINER_CLASS_LEADER_VOLKNER', doubles: true })).toBe('double');
    expect(trainer({ trainerClass: 'TRAINER_CLASS_GALACTIC_GRUNT_FEMALE', doubles: true })).toBe('galactic-grunt');
    expect(trainer({ trainerClass: 'TRAINER_CLASS_COMMANDER_MARS' })).toBe('galactic-boss');
    expect(trainer({ trainerClass: 'TRAINER_CLASS_GALACTIC_BOSS' })).toBe('galactic-boss');
    expect(trainer({ frontier: true })).toBe('frontier');
    expect(trainer({ frontier: true, doubles: true })).toBe('double');
    expect(trainer({ trainerClass: 'TRAINER_CLASS_TOWER_TYCOON', frontier: true, doubles: true })).toBe('frontier');
    expect(wild('SPECIES_BIDOOF', { doubles: true })).toBe('double');
    expect(wild('SPECIES_ROTOM')).toBe('mythical');
    expect(wild('SPECIES_DIALGA')).toBe('legendary');
    expect(wild('SPECIES_MESPRIT', { terrain: 'TERRAIN_CAVE' })).toBe('cave-lower');
    expect(wild('SPECIES_DIALGA', { art: false })).toBe('grass-lower');
  });

  it('a pack without the art keeps the wild ones', () => {
    expect(chooseCutIn({ ...TRAINER, art: false })).toBe('grass-lower');
  });

  it('every part begins before the last, black tick', () => {
    for (const [name, at] of Object.entries(CUT_INS)) {
      for (const v of Object.values(at).flat()) expect(v, name).toBeLessThanOrEqual(at.ticks);
    }
    expect(cutInTicks('grass-higher')).toBe(36);
    expect(cutInTicks('trainer-cave-higher')).toBe(83);
    // The DS's two flashes: 22 frames, each full for three.
    expect(CUT_IN_FLASH.two.map((v) => v * 16)).toEqual([0, 0, 0, 5, 10, 16, 16, 16, 11, 6, 0, 0, 0, 5, 10, 16, 16, 16, 11, 6, 0, 0]);
    expect(CUT_IN_FLASH.one).toHaveLength(12);
  });

  it('moves from one value to the other and holds there', () => {
    expect([-1, 0, 2, 4, 9].map((k) => linear(k, 0, 8, 4))).toEqual([0, 0, 4, 8, 8]);
    expect([0, 6, 7].map((k) => quadratic(k, 0, -500, -10, 6))).toEqual([0, -500, -500]);
    // The rate is the first step's speed: a rate past the target overshoots it.
    expect(quadratic(4, 0, 50, 30, 6)).toBeGreaterThan(50);
  });
});
