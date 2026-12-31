/**
 * The Poffin `sys-` replays, spread over files: each runs on the run's seeds (tests/soak.ts) with the driver's
 * save round trip.
 */
import { expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { createGame, CountingStubLog, gameDriver } from '@opensinnoh/game';
import { DETERMINISM, runReplay } from '../replay.ts';
import { createWorld } from '@opensinnoh/world';
import { createScriptRunner } from '@opensinnoh/vm';
import { createBattle, createContestMoveAnimation } from '@opensinnoh/battle';
import { createApp, plainText } from '@opensinnoh/menus';
import { romPacks, romSlice } from '../rom.ts';
import { readReplay, resolveReplay } from '../rom-replays/sys-replays.ts';
import { SEEDS } from '../soak.ts';

/** `said`: a text the replay shows, of whose lines the one with {var 0} has that species there. */
export function poffinReplay(file: string, said?: { text: Id; species: Id }): void {
  for (const seed of SEEDS) {
    it(`${file} on seed ${seed}, save round trip`, async () => {
      const { pack } = romSlice();
      const game = createGame({ packs: romPacks(pack), createWorld, createScriptRunner, createBattle, createApp, createContestAnimation: createContestMoveAnimation, seed, log: new CountingStubLog(() => {}), now: () => '2009-03-22T12:00:00Z' });
      const shown = new Set<string>();
      const tick = game.tick.bind(game);
      if (said)
        game.tick = () => {
          tick();
          for (const line of game.scripts.view().message?.text.split('\n') ?? []) shown.add(line);
        };
      const result = await runReplay(gameDriver(game), readReplay(`${file}.replay`), { name: `${file}.replay`, resolve: resolveReplay, registries: game.registries, seed });
      expect(result.error).toBeUndefined();
      expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
      if (!said) return;
      const line = game.registries.texts.get(said.text)!.text.split(/\n|\{(?:clear|scroll)\}/).find((l) => /\{var 0[ }]/.test(l))!;
      const [before, after] = plainText(line.replace(/\{var [1-9][^}]*\}/g, '|'), [game.registries.species.get(said.species)!.name]).split('|');
      expect([...shown].some((l) => l.startsWith(before!) && l.endsWith(after ?? ''))).toBe(true);
    }, 600000);
  }
}
