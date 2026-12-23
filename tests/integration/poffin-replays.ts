/**
 * The Poffin `sys-` replays, spread over files: each runs on the run's seeds (tests/soak.ts) with the driver's
 * save round trip.
 */
import { expect, it } from 'vitest';
import { createGame, CountingStubLog, gameDriver } from '@opensinnoh/game';
import { DETERMINISM, runReplay } from '../replay.ts';
import { createWorld } from '@opensinnoh/world';
import { createScriptRunner } from '@opensinnoh/vm';
import { createBattle, createContestMoveAnimation } from '@opensinnoh/battle';
import { createApp } from '@opensinnoh/menus';
import { romPacks, romSlice } from '../rom.ts';
import { readReplay, resolveReplay } from '../rom-replays/sys-replays.ts';
import { SEEDS } from '../soak.ts';

export function poffinReplay(file: string): void {
  for (const seed of SEEDS) {
    it(`${file} on seed ${seed}, save round trip`, async () => {
      const { pack } = romSlice();
      const game = createGame({ packs: romPacks(pack), createWorld, createScriptRunner, createBattle, createApp, createContestAnimation: createContestMoveAnimation, seed, log: new CountingStubLog(() => {}), now: () => '2009-03-22T12:00:00Z' });
      const result = await runReplay(gameDriver(game), readReplay(`${file}.replay`), { name: `${file}.replay`, resolve: resolveReplay, registries: game.registries, seed });
      expect(result.error).toBeUndefined();
      expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
    }, 600000);
  }
}
