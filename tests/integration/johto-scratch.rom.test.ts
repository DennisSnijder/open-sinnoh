import { describe, expect, it } from 'vitest';
import { createBattle } from '@opensinnoh/battle';
import { CountingStubLog, createGame, gameDriver, runReplay } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { JOHTO_ROMS, johtoPack, johtoSlice } from '../johto-rom.ts';
import { romSlice } from '../rom.ts';

describe.skipIf(!JOHTO_ROMS)('johto scratch', () => {
  it('walks New Bark', async () => {
    const log = new CountingStubLog(() => {});
    const game = createGame({ packs: [romSlice().pack, johtoSlice(), johtoPack()], createWorld, createScriptRunner, createApp, createBattle, seed: 1, log, now: () => '2026-01-01T00:00:00.000Z' });
    const replay = process.env.J1_REPLAY ?? `party 0 platinum:SPECIES_INFERNAPE 60 platinum:MOVE_FLAMETHROWER
set flag platinum:FLAG_GAME_COMPLETED true
warp hgss:MAP_NEW_BARK 695 398 up
until idle
+0 press left
+30 release left
until idle`;
    const result = await runReplay(gameDriver(game), replay, { registries: game.registries, seed: 1 });
    console.log(JSON.stringify(result.error ?? "ok"), game.state.player, log.report(), JSON.stringify(game.state.bag), game.state.money, JSON.stringify(game.snapshot().app)?.slice(0, 1500), JSON.stringify(game.snapshot().battle ? { ...game.snapshot().battle, battlers: game.snapshot().battle!.battlers.map((b) => [b.side, b.species, b.level, b.hp]) } : null)?.slice(0, 2500));
    expect(result.error).toBeUndefined();
  }, 120_000);
});
