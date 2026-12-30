/**
 * The game clear (decomp src/clear_game.c, ScrCmd_ClearGame; docs/research/hall-of-fame-credits.md §2): the
 * `clear_game` op asks for the Hall of Fame's record screen and never resumes. The game then runs this task:
 * the initialization (before the record screen), the record screen, the save (the party healed, the entry
 * added, the save written), the credits, and the reset. A load of the clear's save puts the player in the
 * Twinleaf upstairs room (`continueAtStart`). Our Hall of Fame is part of the one save, so the main save and
 * the history are written together (the DS writes them as two blocks).
 */
import { addHallOfFameEntry, baseNs, dexOf, gameTables, itemCount, journalDate, journalTables, newGameRecord, openJournalPage, SAVING_TICKS, scriptGame, type GameState, type Registries } from '@opensinnoh/contracts';
import { heal, type ClockTime, type Id } from '@opensinnoh/core';
import { addToGameRecord } from '@opensinnoh/services';

/** Decomp RIBBON_SINNOH_CHAMP (generated/ribbons.txt). */
export const RIBBON_SINNOH_CHAMP = 32;
/** Decomp RECORD_TIMES_ENTERED_HALL_OF_FAME (generated/game_records.txt). */
const RECORD_TIMES_ENTERED_HALL_OF_FAME = 73;
/** Decomp sPlayerFirstRespawnLocation: Twinleaf Town (116, 886), facing down. */
const FIRST_RESPAWN = { zone: 'MAP_HEADER_TWINLEAF_TOWN', x: 116, z: 886, facing: 'down' } as const;
/**
 * The save screen's states 1–8 (FieldTask_DoClearGameSequence): the 8-frame fade in, the "saving" message with the
 * waiting dial, the save (written on `SAVE_AT`), "saved" with SEQ_SE_DP_SAVE on `SAVED_AT`, the 18-frame wait, the 8-frame
 * fade out.
 */
const SAVE_AT = 9;
export const SAVED_AT = SAVE_AT + SAVING_TICKS;
export const SAVE_TICKS = SAVED_AT + 27;

const flagId = (registries: Registries, name: string) => {
  const id = `${baseNs(registries)}:${name}` as Id;
  if (!registries.flags.has(id)) throw new Error(`clear_game: the pack has no ${id}`);
  return id;
};
const flag = (registries: Registries, state: GameState, name: string) => {
  const id = flagId(registries, name);
  return state.flags[id] ?? registries.flags.get(id)!.initial;
};
const setFlag = (registries: Registries, state: GameState, name: string, value: boolean) => {
  const id = flagId(registries, name);
  if (value === registries.flags.get(id)!.initial) delete state.flags[id];
  else state.flags[id] = value;
};

/**
 * Decomp ClearGame's initialization, in order: the prior completion (whether the credits may be skipped), the
 * first completion's date, the Champion ribbons, the continue location (the new game's start: Twinleaf
 * upstairs) and the first respawn (Twinleaf), the Communication Club and completion flags, the record. The
 * trainer's main-story-cleared bit has no state here (nothing reads it yet).
 */
export function startClearGame(registries: Registries, state: GameState, clock: ClockTime): Clear {
  const skippable = flag(registries, state, 'FLAG_GAME_COMPLETED');
  if (!skippable) state.records.hallOfFame = clock.date;
  for (const mon of state.party) if (!mon.isEgg && !mon.ribbons.includes(RIBBON_SINNOH_CHAMP)) mon.ribbons = [...mon.ribbons, RIBBON_SINNOH_CHAMP].sort((a, b) => a - b);
  const start = newGameRecord(registries);
  state.specialLocation = { zone: start.zone, warp: -1, x: start.x, z: start.z, facing: start.facing };
  const town = `${baseNs(registries)}:${FIRST_RESPAWN.zone}` as Id;
  if (!registries.zones.has(town)) throw new Error(`clear_game: the pack has no ${town}`);
  state.escapeLocation = { zone: town, x: FIRST_RESPAWN.x, z: FIRST_RESPAWN.z, facing: FIRST_RESPAWN.facing };
  setFlag(registries, state, 'FLAG_COMMUNICATION_CLUB_ACCESSIBLE', true);
  setFlag(registries, state, 'FLAG_GAME_COMPLETED', true);
  addToGameRecord(state, registries, RECORD_TIMES_ENTERED_HALL_OF_FAME, 1);
  return { skippable };
}

/**
 * HeartGold's CallTask_GameClear for an add-on game's own League (`GameTables.league`): its cleared flag, and the place to
 * go on with the flag the load after it clears. What the base game's clear writes stays as it is, cleared or not: its
 * flags, dates and records, the ribbons (HeartGold gives none), the respawn and Escape Rope places.
 */
export function startLeagueClear(registries: Registries, state: GameState, ns: string): Clear {
  const league = leagueOf(registries, ns);
  const skippable = state.flags[league.cleared] === true;
  const { zone, x, z, facing } = league.start;
  state.specialLocation = { zone, warp: -1, x, z, facing };
  state.flags[league.resume] = true;
  state.flags[league.cleared] = true;
  return { skippable, league: ns };
}

const leagueOf = (registries: Registries, ns: string) => {
  const league = gameTables(registries, scriptGame(ns)).league;
  if (!league) throw new Error(`clear: ${ns} has no League (GameTables.league)`);
  return league;
};

/** Decomp FieldTask_DoClearGameSequence states 3–4 before the write: the party healed, the Hall of Fame entry added. */
export function clearGameSave(registries: Registries, state: GameState, clock: ClockTime, league?: string): void {
  for (const mon of state.party) heal(dexOf(registries), mon);
  addHallOfFameEntry(state, clock.date, league);
}

/**
 * 0.65.0: a save made past the Route 218 gate before `pokedex.formDetection` was kept (its scene does not play again)
 * gets it on load: the gate's script sets VAR_ROUTE_218_GATE_TO_CANALAVE_CITY_STATE to 1 right after
 * `turn_on_pokedex_form_detection`. A pack without the var (the fixture) has no gate.
 */
export function formDetectionOfOldSave(registries: Registries, state: GameState): void {
  const id = `${baseNs(registries)}:VAR_ROUTE_218_GATE_TO_CANALAVE_CITY_STATE` as Id;
  const def = registries.vars.get(id);
  if (!def || state.pokedex.formDetection) return;
  if ((state.vars[id] ?? def.initial) >= 1) state.pokedex.formDetection = true;
}

/**
 * v0.9.0-beta's Mom gave the Journal item, but its `give_journal` did nothing yet, and a later version's save of that game has no
 * flag and no page either: the item had nothing to show and stopped the game. Whoever has it owns the journal from this load on, with
 * today's page open, as `give_journal` leaves it.
 */
export function journalOfOldSave(registries: Registries, state: GameState, clock: ClockTime): void {
  const flag = journalTables(registries)?.flag;
  if (!flag || state.flags[flag] || itemCount(state, `${baseNs(registries)}:ITEM_JOURNAL` as Id) === 0) return;
  state.flags[flag] = true;
  openJournalPage(state, journalDate(clock), state.player.zone);
}

/**
 * Decomp FieldTask_LoadSavedGameMap: a save with the Communication Club flag (the clear's, a challenge's, the Union Room
 * desk's) continues at the special location, the flag cleared, the map's objects created afresh. An add-on League's clear has its own flag.
 * Returns whether it did.
 */
export function continueAtStart(registries: Registries, state: GameState): boolean {
  const resume = [`${baseNs(registries)}:FLAG_COMMUNICATION_CLUB_ACCESSIBLE` as Id, ...[...registries.gameTables.values()].flatMap((t) => (t.league ? [t.league.resume] : []))];
  const set = resume.filter((id) => state.flags[id]);
  if (!set.length) return false;
  // FieldSystem_IsSaveInUnionRoom: at a Pokémon Center's desk to the Union Room, before going in; the player comes out of its door.
  const { player } = state;
  if (/_POKECENTER_2F$/.test(player.zone) && player.x === 7 && player.z === 6) state.specialLocation = { zone: player.zone, warp: -1, x: 8, z: 2, facing: 'down' };
  const loc = state.specialLocation;
  if (!loc || loc.warp !== -1) throw new Error(`continue: ${set.join(', ')} is set without a special x/z location (${JSON.stringify(loc)})`);
  const zone = registries.zones.get(loc.zone);
  if (!zone) throw new Error(`continue: unknown zone ${loc.zone}`);
  for (const id of set) delete state.flags[id];
  state.previousZone = state.player.zone;
  state.player = { zone: loc.zone, x: loc.x, z: loc.z, y: 0, facing: loc.facing };
  state.weather = zone.weather;
  state.objects = [];
  state.follower = null;
  state.partyFollower = null;
  state.playerState = 'walk';
  state.mapFeatures = null;
  return true;
}

/** Where the clear task is: the record screen, the save screen (`t` ticks in), the credits, or reset. */
export type ClearPhase = Clear & Phase;
/** A clear under way: whether its credits may be skipped, and the add-on game whose League it is (none: the base game's). */
export interface Clear {
  skippable: boolean;
  league?: string;
}
type Phase = { phase: 'record' } | { phase: 'save'; t: number } | { phase: 'credits' } | { phase: 'reset' };

/** The save screen's tick: what happens on it. */
export function saveScreenStep(t: number): 'save' | 'saved' | 'done' | null {
  if (t === SAVE_AT) return 'save';
  if (t === SAVED_AT) return 'saved';
  return t >= SAVE_TICKS ? 'done' : null;
}
