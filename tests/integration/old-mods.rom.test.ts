/** The Fogbound Valley as it was for the mod API 1.0.0 (old-mods.test.ts), on the player's game: five maps, trainers and scripts. */
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { checkReferences, loadGamePacks } from '@opensinnoh/game';
import { scriptProblems } from '@opensinnoh/vm';
import { modRefErrors } from '../../packages/app/src/mod-install.ts';
import { readPackDir } from '../../packages/cli/src/workspace.ts';
import { ROM, romSlice } from '../rom.ts';

it.skipIf(!ROM)('an expansion made for the mod API 1.0.0 loads, and all it names is still there', () => {
  const { pack } = romSlice();
  const mod = readPackDir(join(import.meta.dirname, '../fixtures/old-mods/fogbound-valley'));
  const game = loadGamePacks([pack]);
  const loaded = loadGamePacks([pack, mod]);
  expect(checkReferences(loaded).length).toBeGreaterThan(0); // the game's own unreachable labels
  expect(modRefErrors(game, loaded)).toEqual([]);
  expect(scriptProblems(mod.scripts.labels)).toEqual([]);
  // The game's own scripts pass the script check too: only the Battle Tower's calls hand a number where a variable goes.
  const own = scriptProblems(pack.scripts.labels).filter((p) => p.severity === 'error');
  expect(own.filter((p) => !p.location.endsWith(' call_battle_tower_function'))).toEqual([]);
});
