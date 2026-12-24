/**
 * The Battle Frontier `sys-` replays (the Battle Frontier), spread over files: each runs on seeds
 * 1–3 with the driver's save round trip. The stub log is checked for the frontier VM's unimplemented commands: the
 * tower's path runs none (`frontier:fr_*`).
 */
import { expect, it } from 'vitest';
import { createGame, CountingStubLog, gameDriver } from '@opensinnoh/game';
import { DETERMINISM, runReplay } from '../replay.ts';
import { createWorld } from '@opensinnoh/world';
import { createScriptRunner } from '@opensinnoh/vm';
import { createBattle } from '@opensinnoh/battle';
import { createApp } from '@opensinnoh/menus';
import { romPacks, romSlice } from '../rom.ts';
import { readReplay, resolveReplay } from '../rom-replays/sys-replays.ts';
import { SEEDS } from '../soak.ts';

export function frontierReplay(file: string): void {
  for (const seed of SEEDS) {
    it(`${file} on seed ${seed}, save round trip`, async () => {
      const { pack } = romSlice();
      const log = new CountingStubLog(() => {});
      const game = createGame({ packs: romPacks(pack), createWorld, createScriptRunner, createBattle, createApp, seed, log, now: () => '2009-03-22T12:00:00Z' });
      const result = await runReplay(gameDriver(game), readReplay(`${file}.replay`), { name: `${file}.replay`, resolve: resolveReplay, registries: game.registries, seed });
      expect(result.error).toBeUndefined();
      expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
      expect(log.report().filter((s) => /^frontier:fr_/.test(s.key))).toEqual([]);
    }, 600000);
  }
}
