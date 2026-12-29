/** What people of Johto say and do whose HeartGold commands had no handler, or the wrong one (both ROMs). */
import type { GameState } from '@opensinnoh/contracts';
import type { Id, Mail } from '@opensinnoh/core';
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

  it("the PC in the player's room opens the Mailbox when it holds letters", async () => {
    const game = johtoGame(1);
    const apps = new Set<string>();
    const tick = game.tick.bind(game);
    game.tick = () => (tick(), void (game.app() && apps.add(game.app()!.app)));
    const letter: Mail = { item: 'platinum:ITEM_GRASS_MAIL' as Id, writer: { name: 'Al', id: 1, gender: 'male' }, icons: [{ species: 'platinum:SPECIES_BIDOOF' as Id, form: 0 }], sentences: [null, null, null] };
    for (const [mailbox, opened] of [[[], []], [[letter], ['mailbox']]] as const) {
      apps.clear();
      const { ended } = await talk(game, 'NEW_BARK_PLAYER_HOUSE_2F', [6, 4], [], (s) => (s.mailbox = [...mailbox]));
      expect([ended, [...apps]]).toEqual([true, opened]);
    }
  }, 300_000);

  it('Primo in Violet asks for two words twice on the words’ screen, and answers what was said', async () => {
    const game = johtoGame(1);
    const primo = [12, 11] as const;
    // Left without a word, he takes the player to be busy.
    const left = await talk(game, 'VIOLET_POKECENTER_1F', primo, [0]);
    expect([left.asked, left.ended]).toEqual([[2], true]);
    game.press('a');
    game.tick();
    game.release('a');
    game.tick();
    // A all the way: YES, and the first words of the lists.
    let screens = 0;
    let said = '';
    for (let t = 0, open = false; t < 6000 && game.scripts.running(); t++) {
      if (t % 8 === 0) game.press('a');
      if (t % 8 === 1) game.release('a');
      game.tick();
      const now = game.app()?.app === 'easy-chat';
      if (now && !open) screens++;
      open = now;
      said = game.scripts.view().message?.text ?? said;
    }
    expect([game.scripts.running(), screens]).toEqual([false, 2]);
    expect(said).not.toBe('');
    expect(left.said.at(-1)).not.toBe(said.replace(/\s+/g, ' '));
    expect(text(game, 'hgss:msg_0559_T22PC0101_00014').replace(/\s+/g, ' ')).toContain(said.replace(/\s+/g, ' ').trim());
  }, 300_000);
});
