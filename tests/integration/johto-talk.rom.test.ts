/** What people of Johto say and do whose HeartGold commands had no handler, or the wrong one (both ROMs). */
import type { GameState } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import type { Game } from '@opensinnoh/game';
import { describe, expect, it } from 'vitest';
import { at, johtoGame, playAnswers, playedEnd, savedGame } from '../johto-game.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';

/** Talks to the person at (x, z), or reads the thing there, from below, with `edit` made to the save first. */
async function talk(game: Game, zone: string, [x, z]: readonly [number, number], answers: readonly number[] = [], edit: (s: GameState) => void = () => {}) {
  const save = at(savedGame(await playedEnd('j11-home.replay')), zone, x, z + 1, 'up');
  edit(save.state);
  game.load(save, 'arrival');
  savedGame(game);
  game.press('a');
  game.tick();
  game.release('a');
  game.tick();
  const { said, ...played } = playAnswers(game, answers);
  return { ...played, said: said.map((s) => s.replace(/\s+/g, ' ')) };
}

describe.skipIf(!JOHTO_ROMS)('Johto: what people say (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  it('Lyra sees no Shiny Leaf', async () => {
    const game = johtoGame(1);
    const { ended } = await talk(game, 'NEW_BARK_RIVAL_HOUSE_2F', [7, 7]);
    expect(ended).toBe(true);
    expect(game.state.flags['hgss:FLAG_SHOWED_FRIEND_A_SHINY_LEAF' as Id] ?? false).toBe(false);
  }, 300_000);
});
