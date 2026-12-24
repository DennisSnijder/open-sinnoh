import { Prng, type DayPeriod, type Id, type PrngState } from '@opensinnoh/core';
import type { EncounterTable, WildSpec } from '@opensinnoh/contracts';
import { isSurfable } from './behaviours.ts';

/**
 * Wild encounter step check (decomp src/overlay006/wild_encounters.c, WildEncounters_TryWildEncounter).
 * Rolls come from `GameState.encounterRng` only (the DS uses its global LCRNG), so encounters never shift
 * other randomness. The lead's ability draws only when it is one that matters here, so without one the stream is the
 * same. Its nature, gender and held-item effects are the battle's (core wild-lead.ts). Not modelled: special dates
 * (Repel, roamers, swarms, the Trophy Garden and the Poké Radar are the world's).
 */

/** The first party Pokémon as an encounter reads it (WildEncounters_FieldParams). */
export interface EncounterLead {
  /** Core `leadAbility`: null for an egg. */
  ability: string | null;
  level: number;
  /** Its item's local name. */
  heldItem: string | null;
  /** Whether a species is of a type (`STEEL`), for Magnet Pull and Static. */
  isType: (species: Id, type: string) => boolean;
}

const SNOW = new Set(['SNOWING', 'HEAVY_SNOW', 'BLIZZARD']);

/**
 * ModifyEncounterRateWithFieldParams, _WithFlute and _WithHeldItem: a tile's rate with the lead's ability (Sand Veil and
 * Snow Cloak in their weather, by name), the flute played last and a Cleanse Tag or Pure Incense on the lead.
 */
export function modifiedRate(rate: number, lead: EncounterLead, weather: string, flute: 'black' | 'white' | undefined): number {
  const a = lead.ability;
  if (a === 'ARENA_TRAP' || a === 'NO_GUARD' || a === 'ILLUMINATE') rate *= 2;
  else if (a === 'WHITE_SMOKE' || a === 'QUICK_FEET' || a === 'STENCH' || (a === 'SAND_VEIL' && weather === 'SANDSTORM') || (a === 'SNOW_CLOAK' && SNOW.has(weather))) rate = Math.floor(rate / 2);
  if (rate > 100) rate = 100;
  if (flute === 'black') rate = Math.floor(rate / 2);
  else if (flute === 'white') rate += Math.floor(rate / 2);
  return lead.heldItem === 'ITEM_CLEANSE_TAG' || lead.heldItem === 'ITEM_PURE_INCENSE' ? Math.floor((rate * 2) / 3) : rate;
}

/**
 * FirstMonAbilityPreventsEncounter: Keen Eye or Intimidate in a lead above level 5 scares off half of the wild Pokémon
 * at least five levels below it.
 */
export function leadScares(lead: EncounterLead, level: number, prng: Prng): boolean {
  if (lead.ability !== 'KEEN_EYE' && lead.ability !== 'INTIMIDATE') return false;
  return lead.level > 5 && level <= lead.level - 5 && prng.below(2) === 0;
}

/** Hustle, Vital Spirit and Pressure: half of the time the highest level there is. */
const raisesLevel = (lead: EncounterLead | undefined, prng: Prng): boolean => (lead?.ability === 'HUSTLE' || lead?.ability === 'VITAL_SPIRIT' || lead?.ability === 'PRESSURE') && prng.below(2) !== 0;

/** GetWildMonLevel: a water slot's level, between its two (which may be swapped). */
export function waterLevel(slot: { minLevel: number; maxLevel: number }, lead: EncounterLead | undefined, prng: Prng): number {
  const min = Math.min(slot.minLevel, slot.maxLevel);
  const max = Math.max(slot.minLevel, slot.maxLevel);
  const level = min + prng.below(max - min + 1);
  return raisesLevel(lead, prng) ? max : level;
}

/**
 * TryGetSlotForTypeMatchAbility: half of the time Static picks among the Electric slots and Magnet Pull, on land only
 * (on water the DS overwrites its slot), among the Steel ones, unless none or all of them are. Null: the usual roll.
 */
export function typeSlot(species: Id[], lead: EncounterLead | undefined, water: boolean, prng: Prng): number | null {
  const type = lead?.ability === 'STATIC' ? 'ELECTRIC' : lead?.ability === 'MAGNET_PULL' && !water ? 'STEEL' : null;
  if (!type || prng.below(2) !== 0) return null;
  const slots = species.flatMap((s, i) => (lead!.isType(s, type) ? [i] : []));
  return slots.length === 0 || slots.length === species.length ? null : slots[prng.below(slots.length)]!;
}

/**
 * FieldSystem_PerformRockSmashEncounterCheck (HeartGold): a smashed rock's wild Pokémon by the zone's rate, 80 and 20
 * percent; the lead's ability and Repel (`repel`, the level it keeps away below) as in grass.
 */
export function rockSmashRoll(table: EncounterTable, lead: EncounterLead, repel: number | null, prng: Prng, modify: (rate: number) => number): WildRoll | null {
  const rocks = table.rockSmash;
  if (!rocks || rocks.rate === 0 || prng.below(100) >= modify(rocks.rate)) return null;
  const slot = rocks.slots[typeSlot(rocks.slots.map((s) => s.species), lead, false, prng) ?? (prng.below(100) >= 80 ? 1 : 0)]!;
  const level = waterLevel(slot, lead, prng);
  return leadScares(lead, level, prng) || (repel !== null && repel > level) ? null : { species: slot.species, level };
}

/** rock_smash_item.c: the odds of each of a table's eight items, in percent. */
const SMASHED_ITEMS = [25, 20, 10, 10, 10, 10, 10, 5];

/** CheckRockSmashItemDrop and DrawRockSmashIdx: which of the eight items a smashed rock hid, or null, by the zone's odds. */
export function smashedItem(odds: number, ability: string | null, prng: Prng): number | null {
  const more = ability === 'SUCTION_CUPS' || ability === 'MAGNET_PULL' || ability === 'KEEN_EYE' ? 5 : 0;
  if (prng.below(100) >= odds + more) return null;
  let r = prng.below(100);
  const i = SMASHED_ITEMS.findIndex((n) => (r -= n) < 0);
  return (ability === 'SERENE_GRACE' || ability === 'SUPER_LUCK') && i < 7 ? i + 1 : i;
}

/**
 * Behaviours with the encounter flag (TileBehavior_HasEncounters, sTileBehaviorFlags); the surfable ones
 * roll the surf table (GetTileEncounterRateAndType).
 */
export const ENCOUNTER_BEHAVIOURS = new Set([
  'WATER_RIVER',
  'UNUSED_x11',
  'UNUSED_x12',
  'WATER_SEA',
  'UNUSED_x22',
  'UNUSED_x2A',
  'UNUSED_x05',
  'UNUSED_x06',
  'UNUSED_x24',
  'UNUSED_x25',
  'TALL_GRASS',
  'VERY_TALL_GRASS',
  'CAVE_FLOOR',
  'OLD_CHATEAU_FLOOR',
  'BRIDGE_OVER_CAVE',
  'BIKE_BRIDGE_N_S_OVER_ENCS',
  'BIKE_BRIDGE_E_W_OVER_ENCS',
  'MUD_WITH_GRASS',
  'MUD_DEEP_WITH_GRASS',
]);

/** Cumulative land slot thresholds out of 100 (GetGroundEncounterSlot: 20,20,10,10,10,10,5,5,4,4,1,1). */
const LAND_SLOT_LIMITS = [20, 40, 50, 60, 70, 80, 85, 90, 94, 98, 99, 100];
/** Cumulative surf slot thresholds (GetWaterEncounterSlot: 60,30,5,4,1). */
const WATER_SLOT_LIMITS = [60, 90, 95, 99, 100];

export interface WildRoll {
  species: Id;
  level: number;
  /** A Poké Radar shiny patch's Pokémon (contracts `WildSpec.shiny`). */
  shiny?: true;
}

/**
 * One step on an encounter tile. `attempts` is the DS's encounterAttempts (grace period: while it is
 * below 8 − rate/10, each step counts up and passes only 5% of the time); it resets on a battle and on
 * every map or zone change. On water the surf table is rolled: its slot, then a level between the slot's
 * minimum and maximum (GetWildMonLevel). Cycling raises the flat gate like very tall grass. Land slots 2–3
 * follow the clock's period (`landSlot`). Returns the wild Pokémon, or null.
 *
 * `partner` (the has-partner flag): a land encounter rolls a second slot for the second wild Pokémon of a
 * double with the AI partner (decomp TryGenerateGrassEncounter_DoubleBattle: TryGenerateWildMon for battler 1,
 * then 3). On water the DS generates one (TryGenerateSurfEncounter): `second` stays null.
 */
export function rollWildEncounter(
  table: EncounterTable,
  behaviour: string,
  rng: PrngState,
  attempts: { count: number },
  cycling: boolean,
  period: DayPeriod,
  partner = false,
): { roll: WildRoll | null; second: WildRoll | null; rng: PrngState } {
  const prng = Prng.from(rng);
  const done = (roll: WildRoll | null, second: WildRoll | null = null) => ({ roll, second, rng: prng.save() });
  if (!encounterGate(table, behaviour, prng, attempts, cycling)) return done(null);
  const { roll, second } = encounterSlots(table, behaviour, prng, attempts, period, partner);
  return done(roll, second);
}

/**
 * GetTileEncounterRateAndType and ShouldGetRandomEncounter: null when the tile's table has no rate (no encounter, no
 * Poké Radar patch either), else whether the step passes the grace period, the flat gate (40, +30 in very tall grass
 * or cycling) and the rate, which `modify` changes first (`modifiedRate`).
 */
export function encounterGate(table: EncounterTable, behaviour: string, prng: Prng, attempts: { count: number }, cycling: boolean, modify = (rate: number) => rate): boolean | null {
  const base = tileEncounterRate(table, behaviour);
  if (base === 0) return null;
  const rate = modify(base);
  if (attempts.count < 8 - Math.min(8, Math.floor(rate / 10))) {
    attempts.count++;
    if (prng.below(100) >= 5) return false;
  }
  const gate = behaviour === 'VERY_TALL_GRASS' || cycling ? 70 : 40;
  if (prng.below(100) >= gate) return false;
  return prng.below(100) < rate;
}

/**
 * AddWildMonToParty's forms: each wild Pokémon of a species the table gives forms to (Unown, Shellos, Gastrodon) takes
 * one, drawn when there are more. A roamer keeps its own.
 */
export function withForms(table: EncounterTable, wild: WildSpec[], prng: Prng): WildSpec[] {
  return wild.map((w) => {
    const forms = w.roamer ? undefined : table.forms?.find((f) => f.species === w.species)?.forms;
    return forms ? { ...w, form: forms.length > 1 ? forms[prng.below(forms.length)]! : forms[0]! } : w;
  });
}

/** GetTileEncounterRateAndType: the table's rate for this tile (water or land), 0 when it has none. */
export function tileEncounterRate(table: EncounterTable, behaviour: string): number {
  const water = isSurfable(behaviour);
  if (water ? table.surf.length !== 5 : table.land.length !== 12) return 0;
  return water ? table.surfRate : table.landRate;
}

/** The land slot: the lead's `typeSlot`, else GetGroundEncounterSlot's roll. */
export function rollLandSlot(table: EncounterTable, period: DayPeriod, lead: EncounterLead | undefined, prng: Prng): number {
  const forced = typeSlot(table.land.map((_, i) => landSlot(table, i, period)), lead, false, prng);
  if (forced !== null) return forced;
  const roll = prng.below(100);
  return LAND_SLOT_LIMITS.findIndex((limit) => roll < limit);
}

/** TryFindHigherLevelSlot: with `raisesLevel`, the species' slot of the highest level. */
function strongestSlot(table: EncounterTable, period: DayPeriod, slot: number): number {
  const species = landSlot(table, slot, period);
  return table.land.reduce((best, s, i) => (landSlot(table, i, period) === species && s.maxLevel > table.land[best]!.maxLevel ? i : best), slot);
}

/**
 * The encounter's slot (TryGenerateWildMon): on water the surf slot, then a level between its minimum and maximum
 * (GetWildMonLevel); on land the slot at the clock's period, with a second for the walking partner's double. The
 * attempts count restarts.
 */
export function encounterSlots(table: EncounterTable, behaviour: string, prng: Prng, attempts: { count: number }, period: DayPeriod, partner: boolean, lead?: EncounterLead): { roll: WildRoll; second: WildRoll | null } {
  if (isSurfable(behaviour)) {
    const forced = typeSlot(table.surf.map((s) => s.species), lead, true, prng);
    const r = forced === null ? prng.below(100) : 0;
    const w = table.surf[forced ?? WATER_SLOT_LIMITS.findIndex((limit) => r < limit)]!;
    const level = waterLevel(w, lead, prng);
    attempts.count = 0;
    return { roll: { species: w.species, level }, second: null };
  }
  const land = (): WildRoll => {
    const drawn = rollLandSlot(table, period, lead, prng);
    const slot = raisesLevel(lead, prng) ? strongestSlot(table, period, drawn) : drawn;
    return { species: landSlot(table, slot, period), level: table.land[slot]!.maxLevel };
  };
  const first = land();
  attempts.count = 0;
  return { roll: first, second: partner ? land() : null };
}

/**
 * The land slots a day's swarm, the Trophy Garden and the Poké Radar's hard shake replace (decomp
 * WildEncounters_ReplaceSwarmEncounters: slots 0–1 by `variants.swarm` on the swarm's zone; ReplaceTrophyGardenEncounters:
 * slots 6–7 by the garden's two species once the National Pokédex is obtained; TryGenerateGrassEncounter_WithRadar:
 * slots 4, 5, 10, 11 by `variants.radar`). Slots 2–3 stay to `landSlot`'s period.
 */
export function replaceLandSlots(table: EncounterTable, o: { swarm: boolean; trophy: [Id | null, Id | null] | null; radar: boolean }): EncounterTable {
  const swap = new Map<number, Id>();
  if (o.swarm) for (const v of table.variants.swarm ?? []) swap.set(v.slot, v.species);
  if (o.trophy) o.trophy.forEach((species, i) => species && swap.set(6 + i, species));
  if (o.radar) for (const v of table.variants.radar ?? []) swap.set(v.slot, v.species);
  if (!swap.size) return table;
  return { ...table, land: table.land.map((slot, i) => (swap.has(i) ? { ...slot, species: swap.get(i)! } : slot)) };
}

/**
 * The species of a land slot at a period (decomp WildEncounters_ReplaceTimedEncounters): the table's own
 * slots are the morning ones; day and twilight take the `day` replacements of slots 2–3, night and late
 * night the `night` ones.
 */
export function landSlot(table: EncounterTable, slot: number, period: DayPeriod): Id {
  const kind = period === 'day' || period === 'twilight' ? 'day' : period === 'night' || period === 'lateNight' ? 'night' : null;
  const replacement = kind ? table.variants[kind]?.find((v) => v.slot === slot) : undefined;
  return replacement?.species ?? table.land[slot]!.species;
}
