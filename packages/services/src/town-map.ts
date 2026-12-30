import { baseNs, gameOf, type GameState, type Registries, type TownMap } from '@opensinnoh/contracts';
import { nsOf } from '@opensinnoh/core';

/**
 * Where the player stands on the base game's Town Map, as a tile of its matrix (decomp TownMapContext_Init): on it, or inside,
 * where they went in; (0, 0) in the base game when that is not known. Null where the map does not go: another game's
 * region (Johto, whichever door of Sinnoh was the last), and a mod's own place that no door of the map leads to.
 */
export function townMapPlace(registries: Pick<Registries, 'zones' | 'newGame'>, state: GameState, map: TownMap): { x: number; z: number } | null {
  const zone = registries.zones.get(state.player.zone)!;
  if (zone.matrix === map.matrix) return state.player;
  const base = baseNs(registries);
  if (gameOf(registries, zone.id).ns !== base) return null;
  const exit = state.escapeLocation;
  if (exit && registries.zones.get(exit.zone)!.matrix === map.matrix) return exit;
  return nsOf(zone.id) === base ? { x: 0, z: 0 } : null;
}
