/**
 * HeartGold's wireless corner (pokeheartgold scr_seq_0004.s): the Union Room's desk in every Pokémon Center and in the League's
 * entrance. Without wireless the player walks in and, by the map's own frame script, straight out again.
 */
import type { GameState } from '@opensinnoh/contracts';
import { nsOf, type Id } from '@opensinnoh/core';

/** `kind`: ScrCmd_840's number for the map. `door`: the Union Room's, where the way out begins. `behind`: every tile behind the desk. */
const CORNERS = [
  { kind: 1, zone: /:MAP_\w+_POKECENTER_1F$/, door: { x: 7, z: 2 }, behind: { x: [5, 8], z: [2, 4] } },
  { kind: 2, zone: /:MAP_POKEMON_LEAGUE_ENTRANCE$/, door: { x: 4, z: 11 }, behind: { x: [2, 5], z: [11, 13] } },
] as const;

const cornerOf = (zone: Id) => CORNERS.find((c) => c.zone.test(zone));

/** MapHeader_MapIsPokemonCenter 1, MapHeader_MapIsPokemonLeagueLobby 2, any other map 0. */
export const wirelessCornerKind = (zone: Id): number => cornerOf(zone)?.kind ?? 0;

/**
 * Up to 0.37.1 the way out of the Union Room did not run, and a player who went in was left behind the desk, in the save too.
 * Such a save (the desk's flag still on, its var done, the player on a tile behind it) goes back to the Union Room's door with
 * the var that starts the way out: the player walks out as the game loads.
 */
export function leaveUnionRoomOfOldSave(state: GameState): void {
  const { zone, x, z } = state.player;
  const corner = cornerOf(zone);
  if (!corner || !state.flags[`${nsOf(zone)}:FLAG_UNK_966` as Id]) return;
  const { door, behind } = corner;
  if (x < behind.x[0] || x > behind.x[1] || z < behind.z[0] || z > behind.z[1]) return;
  Object.assign(state.player, door);
  state.vars[`${nsOf(zone)}:VAR_UNK_4133` as Id] = 2;
}
