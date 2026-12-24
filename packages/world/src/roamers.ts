import { bySource, calcStats, nsOf, Prng, randomIvs, randomPid, type Id } from '@opensinnoh/core';
import { baseNs, dexOf, JOHTO_ROAMING_ROUTES, JOHTO_ROAMING_SLOTS, levelledWild, ROAMING_ROUTES, type BattleOutcome, type BattleResult, type GameState, type Registries, type Roamer, type WildSpec } from '@opensinnoh/contracts';

/**
 * The roaming Pokémon (decomp src/roaming_pokemon.c, special_encounter.c, overlay006/roamer_after_battle.c and the
 * roamer branch of wild_encounters.c). The state is `GameState.roamers`; every draw comes from
 * `GameState.encounterRng` (the DS's LCRNG, which also rolls the encounters), so roamers never shift other
 * randomness. The Pokétch's Marking Map shows them (menus poketch/field.ts). Not here: the TV mentions them (no TV
 * yet). CONTINUE scatters them (`roamersOnContinue`, RoamingPokemon_RandomizeAllLocations), from the title's CONTINUE
 * only (a plain load, as in replays' round trips, does not), and so do Fly and Teleport (mapchange.ts onFlyOrTeleport).
 *
 * Johto (the `hgss` add-on; pokeheartgold src/field_roamer.c, the same code over its own routes) has its own two, in
 * `GameState.roamers.johto`. A region's roamers move, and are met, only while the player is in that region: the ones of
 * the other rest, as they do when the add-on is off.
 */

/**
 * Decomp sNearbyRoutes, by route index: the routes a roamer moves to (adjacent ones and the routes of adjacent
 * towns). Route 205 North's third entry is the decomp's literal 9 (Route 208), kept as it is.
 */
const NEARBY: readonly number[][] = [
  [1, 23], [0, 2, 3, 22, 23], [1, 3, 8, 22], [1, 2, 4, 22], [3, 5], [4, 6, 27, 28], [5, 7, 9], [6, 8, 13],
  [2, 7, 9], [8, 10, 15], [9, 11, 15], [10, 12, 19], [11, 14], [6, 7, 14, 20], [12, 13, 20], [9, 10, 16],
  [15, 17], [16, 18, 26], [17, 19, 26], [11, 18], [13, 14, 21], [20], [1, 2, 3], [0, 1, 24], [23, 25], [24],
  [17, 18], [5], [5],
];

/** pokeheartgold sRoamerAdjacencyTable's Johto rows, by JOHTO_ROAMING_ROUTES index. */
const NEARBY_JOHTO: readonly number[][] = [
  [1, 15], [0, 2], [1, 3, 7], [2, 4, 7], [3, 5], [4, 6], [5, 7], [2, 3, 8], [7, 9, 11], [8, 10, 11], [9],
  [8, 9, 12, 13], [11, 13], [11, 12, 15], [13, 15], [0, 14],
];

interface Region {
  /** The game of its flags and vars; null: the base game. */
  ns: string | null;
  /** The routes' map names, and per route the ones near it. */
  routes: readonly string[];
  nearby: readonly number[][];
  /** Each slot's species, level and state var (decomp SystemVars_SetRoamingSpeciesState; Darkrai has none). */
  slots: readonly { species: string; level: number; stateVar?: number }[];
}

/** Decomp RoamingPokemon_ActivateSlot: the ROAMING_SLOT_*s. */
const SINNOH: Region = {
  ns: null,
  routes: ROAMING_ROUTES,
  nearby: NEARBY,
  slots: [
    { species: 'SPECIES_MESPRIT', level: 50, stateVar: 0x4059 },
    { species: 'SPECIES_CRESSELIA', level: 50, stateVar: 0x4058 },
    { species: 'SPECIES_DARKRAI', level: 40 },
    { species: 'SPECIES_MOLTRES', level: 60, stateVar: 0x405e },
    { species: 'SPECIES_ZAPDOS', level: 60, stateVar: 0x405f },
    { species: 'SPECIES_ARTICUNO', level: 60, stateVar: 0x4060 },
  ],
};
/** Save_CreateRoamerByID's Johto slots, VAR_ROAMER_RAIKOU_STATUS and VAR_ROAMER_ENTEI_STATUS. */
const JOHTO: Region = {
  ns: 'hgss',
  routes: JOHTO_ROAMING_ROUTES,
  nearby: NEARBY_JOHTO,
  slots: [
    { species: 'SPECIES_RAIKOU', level: 40, stateVar: 0x4045 },
    { species: 'SPECIES_ENTEI', level: 40, stateVar: 0x4046 },
  ],
};
const regionOf = (zone: Id): Region => (nsOf(zone) === JOHTO.ns ? JOHTO : SINNOH);

/** Decomp ROAMER_STATE_*, the state vars' values. */
const ROAMER_STATE_CAPTURED = 1;
const ROAMER_STATE_DEFEATED = 2;
/** Decomp FLAG_SAFARI_GAME_ACTIVE: roamers stay put on map changes inside the Great Marsh. */
const FLAG_SAFARI_GAME_ACTIVE = 2407;

const local = (id: Id) => id.slice(id.indexOf(':') + 1);

const routeCache = new WeakMap<Registries['zones'], Id[]>();
/** The region's route zones. Sinnoh's by map header name (a pack without one of them has no roamers); Johto's by id, since the add-on leaves out the ones it does not open yet. */
function routeZones(reg: Registries, region: Region): Id[] {
  if (region.ns) return region.routes.map((name) => `${region.ns}:${name}` as Id);
  let zones = routeCache.get(reg.zones);
  if (!zones) {
    const byName = new Map([...reg.zones.keys()].map((id) => [local(id), id]));
    zones = region.routes.map((name) => {
      const id = byName.get(name);
      if (!id) throw new Error(`roamers: no zone ${name} (the roaming route list)`);
      return id;
    });
    routeCache.set(reg.zones, zones);
  }
  return zones;
}

/** The region's saved slots and route indexes; Johto's before the beasts' release are empty. */
function roamersOf(state: GameState, region: Region): Pick<GameState['roamers'], 'slots' | 'routes'> {
  if (region === SINNOH) return state.roamers;
  return state.roamers.johto ?? { slots: Array.from({ length: JOHTO_ROAMING_SLOTS }, () => null), routes: Array.from({ length: JOHTO_ROAMING_SLOTS }, () => 0) };
}

function byName(reg: Registries, registry: 'species', name: string): Id {
  for (const id of reg[registry].keys()) if (local(id) === name) return id;
  throw new Error(`roamers: no ${registry} record ${name}`);
}

/** Draws from `GameState.encounterRng`, saved back after `f`. */
function withRng<T>(state: GameState, f: (rng: Prng) => T): T {
  const prng = Prng.from(state.encounterRng);
  const out = f(prng);
  state.encounterRng = prng.save();
  return out;
}

const active = (state: GameState, region: Region) => roamersOf(state, region).slots.flatMap((r, slot) => (r ? [slot] : []));

function zoneOf(reg: Registries, state: GameState, region: Region, slot: number): Id {
  return routeZones(reg, region)[roamersOf(state, region).routes[slot]!]!;
}

/** Decomp MoveRoamerRandom: any route but the player's previous zone and the roamer's own. */
function moveRandom(reg: Registries, state: GameState, region: Region, slot: number, rng: Prng): void {
  const zones = routeZones(reg, region);
  const current = zoneOf(reg, state, region, slot);
  for (;;) {
    const i = rng.below(zones.length);
    if (zones[i] !== state.roamers.previous && zones[i] !== current) {
      roamersOf(state, region).routes[slot] = i;
      return;
    }
  }
}

/** Decomp MoveRoamerNearby: a nearby route other than the player's previous zone (none left: a random one). */
function moveNearby(reg: Registries, state: GameState, region: Region, slot: number, rng: Prng): void {
  const zones = routeZones(reg, region);
  const { routes } = roamersOf(state, region);
  const nearby = region.nearby[routes[slot]!]!;
  if (nearby.length === 1) {
    if (zones[nearby[0]!] === state.roamers.previous) moveRandom(reg, state, region, slot, rng);
    else routes[slot] = nearby[0]!;
    return;
  }
  for (;;) {
    const i = nearby[rng.below(nearby.length)]!;
    if (zones[i] !== state.roamers.previous) {
      routes[slot] = i;
      return;
    }
  }
}

/**
 * Decomp RoamingPokemon_ActivateSlot (`activate_roaming_pokemon`; HeartGold's `create_roamer`): a fresh roamer of the
 * zone's region at the slot's level (random PID and IVs, Pokemon_InitWith; full HP, no status), then a random route. A
 * second activation overwrites the first. An expansion's level bands raise the level as they do its wild Pokémon's.
 */
export function activateRoamer(reg: Registries, state: GameState, zone: Id, slot: number): void {
  const region = regionOf(zone);
  const def = region.slots[slot];
  if (!def) throw new Error(`activate_roaming_pokemon: no roaming slot ${slot} (0–${region.slots.length - 1})`);
  const species = byName(reg, 'species', def.species);
  const level = levelledWild(reg, state.badges, nsOf(zone), def.level);
  if (region === JOHTO) state.roamers.johto ??= roamersOf(state, JOHTO);
  withRng(state, (rng) => {
    const pid = randomPid(rng);
    const ivs = randomIvs(rng);
    const dex = dexOf(reg);
    const hp = calcStats(dex.form(species, 0).baseStats, level, ivs, { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 }, dex.nature(pid)).hp;
    roamersOf(state, region).slots[slot] = { species, level, pid, ivs, hp, status: 'none' };
    moveRandom(reg, state, region, slot, rng);
  });
}

/** Decomp SpecialEncounter_UpdateRecentRoutes, while a roamer is active (RoamingPokemon_UpdatePlayerRecentRoutes). */
function updateRecent(state: GameState, zone: Id): void {
  if (!active(state, regionOf(zone)).length || state.roamers.current === zone) return;
  state.roamers.previous = state.roamers.current;
  state.roamers.current = zone;
}

/**
 * A zone connection (decomp FieldSystem_InitFlagsOnMapChange): outside a Safari game the recent zones update and
 * every roamer moves, one time in 16 to a random route, else to a nearby one (RoamingPokemon_MoveAllLocations).
 */
export function roamersOnZoneConnection(reg: Registries, state: GameState, zone: Id): void {
  const region = regionOf(zone);
  if (!active(state, region).length || safariGame(reg, state)) return;
  updateRecent(state, zone);
  withRng(state, (rng) => {
    for (const slot of active(state, region)) {
      if (rng.below(16) === 0) moveRandom(reg, state, region, slot, rng);
      else moveNearby(reg, state, region, slot, rng);
    }
  });
}

/**
 * The player's CONTINUE (decomp FieldTask_LoadSavedGameMap → RoamingPokemon_RandomizeAllLocations): every active roamer
 * moves to a random route other than its own and the player's previous zone. World `continued()`; not a plain load.
 */
export function roamersOnContinue(reg: Registries, state: GameState): void {
  const region = regionOf(state.player.zone);
  if (!active(state, region).length) return;
  withRng(state, (rng) => {
    for (const slot of active(state, region)) moveRandom(reg, state, region, slot, rng);
  });
}

/** A warp (decomp FieldSystem_InitFlagsWarp): the recent zones update; the roamers stay. */
export function roamersOnWarp(state: GameState, zone: Id): void {
  updateRecent(state, zone);
}

/**
 * Decomp TryEncounterRoamer, once the encounter gates have passed: with a roamer on this zone, one time in 2 the
 * encounter is a roamer (one of several at random). Returns its slot.
 */
export function rollRoamerEncounter(reg: Registries, state: GameState, zone: Id): number | null {
  const region = regionOf(zone);
  const here = active(state, region).filter((slot) => zoneOf(reg, state, region, slot) === zone);
  if (!here.length) return null;
  return withRng(state, (rng) => {
    if (rng.below(2) === 0) return null;
    return here.length > 1 ? here[rng.below(here.length)]! : here[0]!;
  });
}

/** The wild side of a roamer's battle (decomp AddRoamerToEnemyParty). */
export function roamerWildSpec(state: GameState, zone: Id, slot: number): WildSpec {
  const r = roamersOf(state, regionOf(zone)).slots[slot];
  if (!r) throw new Error(`roamers: slot ${slot} has no roamer`);
  return { species: r.species, level: r.level, roamer: { pid: r.pid, ivs: { ...r.ivs }, hp: r.hp, status: r.status } };
}

/** Decomp MoveRoamersOffMap: every roamer on this zone goes to a random route. */
function moveOffZone(reg: Registries, state: GameState, zone: Id, rng: Prng): void {
  const region = regionOf(zone);
  for (const slot of active(state, region)) if (zoneOf(reg, state, region, slot) === zone) moveRandom(reg, state, region, slot, rng);
}

function safariGame(reg: Registries, state: GameState): boolean {
  const f = bySource(reg.flags, FLAG_SAFARI_GAME_ACTIVE, baseNs(reg));
  if (!f) throw new Error(`roamers: no flag ${FLAG_SAFARI_GAME_ACTIVE} (FLAG_SAFARI_GAME_ACTIVE)`);
  return state.flags[f.id] ?? f.initial;
}

function setVar(reg: Registries, state: GameState, ns: string, index: number, value: number): void {
  const v = bySource(reg.vars, index, ns);
  if (!v) throw new Error(`roamers: no var ${index}`);
  if (value === v.initial) delete state.vars[v.id];
  else state.vars[v.id] = value;
}

/**
 * Decomp RoamerAfterBattle_UpdateRoamers, after a wild battle from the field the player did not lose: the roamer of
 * the first foe's species, if any, is gone when defeated or caught (its species' state var says which) or keeps its
 * HP and status; then every roamer on this zone moves away. Without one, they move away 30% of the time. With no
 * roamer active nothing is drawn (the DS draws the 30% anyway; our stream stays as it was before roamers).
 */
export function roamersAfterBattle(reg: Registries, state: GameState, zone: Id, foe: Id, result: Pick<BattleResult, 'outcome' | 'roamer'>): void {
  const region = regionOf(zone);
  const { slots } = roamersOf(state, region);
  if (!active(state, region).length) return;
  const slot = active(state, region).find((s) => slots[s]!.species === foe);
  withRng(state, (rng) => {
    if (slot === undefined) {
      if (rng.below(100) < 30) moveOffZone(reg, state, zone, rng);
      return;
    }
    const roamer = slots[slot]!;
    if (!result.roamer) throw new Error(`roamers: a battle against roaming ${foe} without its roamer data`);
    const gone = (outcome: BattleOutcome): number | null => (outcome === 'won' && result.roamer!.hp === 0 ? ROAMER_STATE_DEFEATED : outcome === 'caught' ? ROAMER_STATE_CAPTURED : null);
    const end = gone(result.outcome);
    if (end !== null) {
      slots[slot] = null;
      const v = region.slots[slot]!.stateVar;
      if (v !== undefined) setVar(reg, state, region.ns ?? baseNs(reg), v, end);
    } else {
      roamer.hp = result.roamer.hp;
      roamer.status = result.roamer.status;
    }
    moveOffZone(reg, state, zone, rng);
  });
}

/** Each active roamer and the zone it is on, both regions' (tests and tools). */
export function roamerZones(reg: Registries, state: GameState): { slot: number; roamer: Roamer; zone: Id }[] {
  return [SINNOH, JOHTO].flatMap((region) => active(state, region).map((slot) => ({ slot, roamer: roamersOf(state, region).slots[slot]!, zone: zoneOf(reg, state, region, slot) })));
}
