/** What people of Johto say and do whose HeartGold commands had no handler, or the wrong one (both ROMs). */
import type { GameState } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import type { Game } from '@opensinnoh/game';
import { sealsOwned } from '@opensinnoh/services';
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
/** A text record's words. */
const text = (game: Game, id: string) => game.registries.texts.get(id as Id)!.text;

describe.skipIf(!JOHTO_ROMS)('Johto: what people say (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  it('Lyra sees no Shiny Leaf', async () => {
    const game = johtoGame(1);
    const { ended } = await talk(game, 'NEW_BARK_RIVAL_HOUSE_2F', [7, 7]);
    expect(ended).toBe(true);
    expect(game.state.flags['hgss:FLAG_SHOWED_FRIEND_A_SHINY_LEAF' as Id] ?? false).toBe(false);
  }, 300_000);

  it('the girl in Olivine names the seals she gives', async () => {
    const game = johtoGame(1);
    const { said, ended } = await talk(game, 'OLIVINE_NORTHEAST_HOUSE', [2, 6], [], (s) => {
      s.sealCase.counts.fill(0);
      s.flags['hgss:FLAG_UNK_AB9' as Id] = false;
    });
    expect(ended).toBe(true);
    const names = [...game.registries.textBanks.values()].find((b) => b.id.startsWith('platinum:') && b.sourceIndex === 12)!.messages;
    const given = game.state.sealCase.counts.map((_, i) => i + 1).filter((id) => sealsOwned(game.state.sealCase, id));
    expect(given).toHaveLength(3);
    for (const id of given) expect(said.join('\n')).toContain(` ${text(game, names[id - 1]!)} `);
  }, 300_000);
});
