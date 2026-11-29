/**
 * `?at=<zone>,<x>,<z>[,<facing>]` with the dev server's `?packs=`: the new game starts at that tile, as a replay's
 * `warp` line starts one (an arrival: the map's objects and scripts as on walking in), so a modder starts beside their
 * content without the intro or the TV program in the player's room. Dev tooling, not a player feature: main.ts takes it
 * only with `?packs=`, and never with the title or a replay. `opensinnoh dev` prints the link for a mod's `dev.json`.
 */
import { FACINGS, type Id, type ReplayFacing } from '@opensinnoh/core';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { applySetupLine, type Game } from '@opensinnoh/game';

export interface DevStart {
  zone: Id;
  x: number;
  z: number;
  facing?: ReplayFacing;
}

/** `platinum:MAP_HEADER_TWINLEAF_TOWN,118,887` or `…,118,887,right`; throws with the expected form. */
export function parseAt(value: string): DevStart {
  const m = /^([a-z][a-z0-9-]*:[^,\s]+),(\d+),(\d+)(?:,(\w+))?$/.exec(value);
  const facing = m?.[4];
  if (!m || (facing !== undefined && !(FACINGS as readonly string[]).includes(facing))) throw new Error(`?at=${value}: expected <zone>,<x>,<z>[,${FACINGS.join('|')}] (?at=platinum:MAP_HEADER_TWINLEAF_TOWN,118,887,right)`);
  return { zone: m[1] as Id, x: Number(m[2]), z: Number(m[3]), ...(facing ? { facing: facing as ReplayFacing } : {}) };
}

/** The game's state moved to `at` as a save to load as an arrival (`Session.load(json, 'arrival')`); throws for an unknown zone. */
export function startAtSave(game: Game, at: DevStart): string {
  const state = game.snapshot().state;
  const failure = applySetupLine(state, { type: 'warp', ...at }, game.registries);
  if (failure) throw new Error(`?at=: ${failure}`);
  return JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: new Date().toISOString(), state } satisfies SaveEnvelope);
}
