/**
 * The Underground `sys-` replays, spread over files: each runs on the run's seeds (tests/soak.ts) with the driver's
 * save round trip, and the stand-ins it meets exactly its allowlist's.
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

/** The stand-ins a replay meets (on every seed). */
const STUBS: Record<string, string[]> = {
  'sys-underground-base': ['journal:secret-base'],
};

export function undergroundReplay(file: string): void {
  for (const seed of SEEDS) {
    it(`${file} on seed ${seed}, save round trip`, async () => {
      const { pack } = romSlice();
      const log = new CountingStubLog(() => {});
      const game = createGame({ packs: romPacks(pack), createWorld, createScriptRunner, createBattle, createApp, seed, log, now: () => '2009-03-22T12:00:00Z' });
      const result = await runReplay(gameDriver(game), readReplay(`${file}.replay`), { name: `${file}.replay`, resolve: resolveReplay, registries: game.registries, seed });
      expect(result.error).toBeUndefined();
      expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
      expect(log.report().map((s) => s.key).sort()).toEqual([...(STUBS[file] ?? [])].sort());
    }, 600000);
  }
}
