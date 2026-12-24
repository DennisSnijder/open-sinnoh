/** The player's recent route on the main matrix, which the Town Map's dots show (decomp overworld_map_history.c; contracts `MapHistory`). */
import { onMainMatrix, type Id } from '@opensinnoh/core';
import { MAP_HISTORY_LENGTH, type GameState, type Registries } from '@opensinnoh/contracts';

/** A zone tile is one of a main matrix cell's 32 × 32. */
const CELL_TILES = 32;

/**
 * OverworldMapHistory_Push and _PushViaWarp: the cell of tile (x, z) of `zone` joins the route when it is not the one last
 * walked into. `walk` (every tile the player steps onto) makes it that one; a warp's arrival (`warp`) does not, so the first
 * step after a warp adds the cell again, as on the DS.
 */
export function recordMap(reg: Registries, state: GameState, zone: Id, at: { x: number; z: number }, by: 'walk' | 'warp'): void {
  if (!onMainMatrix(reg, zone)) return;
  const history = state.mapHistory;
  const cell = { x: Math.trunc(at.x / CELL_TILES), z: Math.trunc(at.z / CELL_TILES) };
  if (cell.x === history.current.x && cell.z === history.current.z) return;
  history.cells = [...history.cells, cell].slice(-MAP_HISTORY_LENGTH);
  if (by === 'walk') history.current = { ...cell };
}
