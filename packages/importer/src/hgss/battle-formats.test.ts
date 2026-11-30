/** HeartGold's battle formats on bytes our own writers make (no ROM): the 196-byte encounters and the party override byte. */
import { describe, expect, it } from 'vitest';
import { trainerMonValues, PID_GENDER_FEMALE, PID_GENDER_MALE } from '@opensinnoh/core';
import { overridePidGender, readTrainerParty } from '../formats/data.ts';
import { HGSS_ENCOUNTER_SIZE, hgssReplacements, readHgssEncounters } from './encounters.ts';

const u16 = (v: number) => [v & 0xff, v >> 8];

/** An encounter table: rates, land levels 2..13, morning species 100+i, day 200+i, night 300+i, then water slots. */
function encounterBytes(): Uint8Array {
  const b: number[] = [25, 10, 5, 30, 40, 50, 0, 0];
  for (let i = 0; i < 12; i++) b.push(2 + i);
  for (const base of [100, 200, 300]) for (let i = 0; i < 12; i++) b.push(...u16(base + i));
  b.push(...u16(400), ...u16(401), ...u16(410), ...u16(411));
  const slot = (min: number, max: number, sp: number) => b.push(min, max, ...u16(sp));
  for (let i = 0; i < 5; i++) slot(10 + i, 20 + i, 500 + i); // Surf
  for (let i = 0; i < 2; i++) slot(30, 31, 600 + i); // Rock Smash
  for (const rod of [700, 800, 900]) for (let i = 0; i < 5; i++) slot(5, 6, rod + i);
  b.push(...u16(450), ...u16(451), ...u16(452), ...u16(453));
  return new Uint8Array(b);
}

describe('HeartGold encounters', () => {
  it('reads the rates, the shared land levels, the three times of day and every water table', () => {
    const bytes = encounterBytes();
    expect(bytes.length).toBe(HGSS_ENCOUNTER_SIZE);
    const e = readHgssEncounters(bytes);
    expect(e.landRate).toBe(25);
    expect(e.land[3]).toEqual({ species: 103, minLevel: 5, maxLevel: 5 });
    expect(e.day[11]).toBe(211);
    expect(e.night[0]).toBe(300);
    expect([e.hoenn, e.sinnoh]).toEqual([[400, 401], [410, 411]]);
    expect(e.surf).toEqual({ rate: 10, slots: [0, 1, 2, 3, 4].map((i) => ({ minLevel: 10 + i, maxLevel: 20 + i, species: 500 + i })) });
    expect(e.rockSmash.rate).toBe(5);
    expect(e.rockSmash.slots.map((s) => s.species)).toEqual([600, 601]);
    expect([e.oldRod.rate, e.goodRod.rate, e.superRod.rate]).toEqual([30, 40, 50]);
    expect(e.superRod.slots[4]!.species).toBe(904);
    expect(e.swarm).toEqual({ land: 450, surf: 451, nightFish: 452, fish: 453 });
  });

  it('places the radio, swarm and night-fishing species on the slots encounter_check.c replaces', () => {
    const r = hgssReplacements(readHgssEncounters(encounterBytes()));
    expect(r.hoenn).toEqual([2, 3, 4, 5].map((slot, k) => ({ slot, species: k < 2 ? 400 : 401 })));
    expect(r.swarm).toEqual([{ slot: 0, species: 450 }, { slot: 1, species: 450 }]);
    expect(r.surfSwarm).toEqual([{ slot: 0, species: 451 }]);
    expect(r.goodRodSwarm!.map((v) => v.slot)).toEqual([0, 2, 3]);
    expect(r.superRodNight).toEqual([{ slot: 1, species: 452 }]);
    expect(r.day).toHaveLength(12);
  });

  it('refuses a table of another size', () => {
    expect(() => readHgssEncounters(new Uint8Array(424))).toThrow(/424 bytes/);
  });
});

describe('HeartGold trainer parties', () => {
  it('reads the IV scale and the override byte from the first two bytes', () => {
    const header = { monDataType: 0, trainerClass: 3, partySize: 2, items: [0, 0, 0, 0], aiMask: 0, battleType: 0 };
    const bytes = new Uint8Array([200, 0x21, ...u16(12), ...u16(152 | (1 << 10)), ...u16(0), 50, 0, ...u16(9), ...u16(25), ...u16(0)]);
    expect(readTrainerParty(bytes, header, true)).toEqual([
      { ivScale: 200, override: 0x21, level: 12, species: 152, form: 1, ballSeal: 0 },
      { ivScale: 50, override: 0, level: 9, species: 25, form: 0, ballSeal: 0 },
    ]);
    // Platinum reads the same two bytes as one u16 IV scale.
    expect(readTrainerParty(bytes, header)[0]!.ivScale).toBe(200 | (0x21 << 8));
  });

  it('forces the gender from the gender ratio and the ability bit, and keeps the value for the next Pokémon', () => {
    // Male: ratio + 2 (a PID low byte above the ratio is male); female: ratio − 2.
    expect(overridePidGender(PID_GENDER_FEMALE, 0x01, 127)).toBe(129);
    expect(overridePidGender(PID_GENDER_MALE, 0x02, 31)).toBe(29);
    // Ability only: bit 0 of the class gender's byte.
    expect(overridePidGender(PID_GENDER_MALE, 0x20, 127)).toBe(PID_GENDER_MALE | 1);
    expect(overridePidGender(PID_GENDER_MALE | 1, 0x10, 127)).toBe(PID_GENDER_MALE);
    // Both: the ratio's byte, then the ability bit.
    expect(overridePidGender(PID_GENDER_MALE, 0x12, 191)).toBe(188);
    // The PID takes the byte as is (a female ratio of 0 wraps below zero, as the DS's u32 does).
    const base = trainerMonValues({ ivScale: 0, level: 5, species: 1, trainer: 1, trainerClass: 2, pidGender: 0 }).pid;
    expect(trainerMonValues({ ivScale: 0, level: 5, species: 1, trainer: 1, trainerClass: 2, pidGender: -2 }).pid).toBe((base - 2) >>> 0);
  });
});
