/**
 * HeartGold's wild encounter tables (pokeheartgold include/wild_encounter.h `EncounterData`, 196 bytes; g_enc_data):
 * one set of land levels with morning, day and night species, Surf, Rock Smash and the three rods, the Hoenn and Sinnoh
 * Sound radio species and the swarm species. src/field/encounter_check.c says which slots each one replaces.
 */
import { Reader } from '@opensinnoh/nds';
import type { RawEncounterSlot, RawWaterEncounters } from '../formats/encounters.ts';

export const HGSS_ENCOUNTER_SIZE = 0xc4;
const LAND_SLOTS = 12;
const WATER_SLOTS = 5;

export interface RawHgssEncounters {
  landRate: number;
  /** The morning species with the shared levels (min = max). */
  land: RawEncounterSlot[];
  /** Day (and evening) and night species, per land slot (EncSlotArray_Init_Land). */
  day: number[];
  night: number[];
  /** The radio's Hoenn and Sinnoh Sound species: land slots 2–3 take the first, 4–5 the second. */
  hoenn: [number, number];
  sinnoh: [number, number];
  surf: RawWaterEncounters;
  rockSmash: RawWaterEncounters;
  oldRod: RawWaterEncounters;
  goodRod: RawWaterEncounters;
  superRod: RawWaterEncounters;
  /** A swarm's land (slots 0–1), Surf (slot 0) and rod species, and the night's good and super rod species. */
  swarm: { land: number; surf: number; fish: number; nightFish: number };
}

/**
 * Layout: u8 rates (walk, Surf, Rock Smash, old, good, super rod), 2 pad; 12 u8 land levels, 3 × 12 u16 species
 * (morning, day, night); u16 Hoenn × 2, Sinnoh × 2; {u8 min, u8 max, u16 species} × (5 Surf, 2 Rock Smash, 5 × 3 rods);
 * u16 land swarm, Surf swarm, night fishing, fishing swarm.
 */
export function readHgssEncounters(bytes: Uint8Array): RawHgssEncounters {
  if (bytes.length !== HGSS_ENCOUNTER_SIZE) throw new Error(`encounter data: ${bytes.length} bytes, expected ${HGSS_ENCOUNTER_SIZE}`);
  const r = new Reader(bytes);
  const rates = [0, 1, 2, 3, 4, 5].map((i) => r.u8(i));
  const levels = Array.from({ length: LAND_SLOTS }, (_, i) => r.u8(8 + i));
  const species = (set: number) => Array.from({ length: LAND_SLOTS }, (_, i) => r.u16(0x14 + set * LAND_SLOTS * 2 + i * 2));
  const water = (at: number, count: number, rate: number): RawWaterEncounters => ({
    rate,
    slots: Array.from({ length: count }, (_, i) => ({ minLevel: r.u8(at + i * 4), maxLevel: r.u8(at + i * 4 + 1), species: r.u16(at + i * 4 + 2) })),
  });
  const morning = species(0);
  return {
    landRate: rates[0]!,
    land: morning.map((s, i) => ({ species: s, minLevel: levels[i]!, maxLevel: levels[i]! })),
    day: species(1),
    night: species(2),
    hoenn: [r.u16(0x5c), r.u16(0x5e)],
    sinnoh: [r.u16(0x60), r.u16(0x62)],
    surf: water(0x64, WATER_SLOTS, rates[1]!),
    rockSmash: water(0x78, 2, rates[2]!),
    oldRod: water(0x80, WATER_SLOTS, rates[3]!),
    goodRod: water(0x94, WATER_SLOTS, rates[4]!),
    superRod: water(0xa8, WATER_SLOTS, rates[5]!),
    swarm: { land: r.u16(0xbc), surf: r.u16(0xbe), nightFish: r.u16(0xc0), fish: r.u16(0xc2) },
  };
}

/**
 * The replacement slots of each kind (`EncounterTable.variants`), as encounter_check.c applies them: `day` and `night`
 * replace the land slots; `hoenn` and `sinnoh` land slots 2–5; `swarm` land slots 0–1; `surfSwarm` Surf slot 0;
 * `oldRodSwarm`, `goodRodSwarm` and `superRodSwarm` those rods' slots; `goodRodNight` and `superRodNight` one rod slot.
 */
export const HGSS_REPLACEMENT_SLOTS = {
  hoenn: [2, 3, 4, 5],
  sinnoh: [2, 3, 4, 5],
  swarm: [0, 1],
  surfSwarm: [0],
  oldRodSwarm: [2],
  goodRodSwarm: [0, 2, 3],
  superRodSwarm: [0, 1, 2, 3, 4],
  goodRodNight: [3],
  superRodNight: [1],
} as const;

/** The replacement species per kind and slot (0 = none), from a table. */
export function hgssReplacements(raw: RawHgssEncounters): Record<string, { slot: number; species: number }[]> {
  const one = (kind: keyof typeof HGSS_REPLACEMENT_SLOTS, species: number | ((k: number) => number)) =>
    HGSS_REPLACEMENT_SLOTS[kind].map((slot, k) => ({ slot, species: typeof species === 'number' ? species : species(k) }));
  return {
    day: raw.day.map((species, slot) => ({ slot, species })),
    night: raw.night.map((species, slot) => ({ slot, species })),
    hoenn: one('hoenn', (k) => raw.hoenn[k >> 1]!),
    sinnoh: one('sinnoh', (k) => raw.sinnoh[k >> 1]!),
    swarm: one('swarm', raw.swarm.land),
    surfSwarm: one('surfSwarm', raw.swarm.surf),
    oldRodSwarm: one('oldRodSwarm', raw.swarm.fish),
    goodRodSwarm: one('goodRodSwarm', raw.swarm.fish),
    superRodSwarm: one('superRodSwarm', raw.swarm.fish),
    goodRodNight: one('goodRodNight', raw.swarm.nightFish),
    superRodNight: one('superRodNight', raw.swarm.nightFish),
  };
}
