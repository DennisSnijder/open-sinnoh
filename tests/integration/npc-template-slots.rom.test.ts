/**
 * NPCs whose messages read template slots that once only stubs filled, on the ROM: the Snowpoint east house's expert
 * (scripts_snowpoint_city_east_house.s: CheckAllToughWordsUnlocked and TryBufferAndUnlockRandomToughWord unlock one
 * tough word a day and print it) and the Jubilife City groups man (scripts_group_connection.s: DoGroupConnectionAction
 * with no record-mixing group).
 */
import { describe, expect, it } from 'vitest';
import type { Button, Id } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { CountingStubLog, createGame, gameDriver, type Game } from '@opensinnoh/game';
import { runReplay } from '../replay.ts';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { romPacks, romSlice } from '../rom.ts';
import { resolveReplay } from '../rom-replays/sys-replays.ts';

const FLAG = 'platinum:FLAG_DAILY_HEARD_TRENDY_SAYING_SNOWPOINT_CITY_EAST_HOUSE' as Id;
const newGame = () => createGame({ packs: romPacks(romSlice().pack), createWorld, createScriptRunner, createBattle, createApp, seed: 1, log: new CountingStubLog(() => {}), now: () => '2009-03-22T12:00:00Z' });
const step = (game: Game, b?: Button) => game.step({ held: b ? [b] : [], pressed: b ? [b] : [], touch: null });
const play = async (game: Game, text: string) => {
  const r = await runReplay(gameDriver(game), text, { name: 'inline', registries: game.registries, resolve: resolveReplay, seed: 1, repeat: false });
  expect(r.error).toBeUndefined();
};
/** Talks to the NPC the player faces, pressing A every fourth tick (pages, yes/no: YES, menus: the first entry); the texts shown. */
function talk(game: Game): string {
  for (let i = 0; i < 600 && !game.world.idle(); i++) step(game);
  step(game, 'a');
  const read: string[] = [];
  for (let i = 0; i < 6000; i++) {
    const m = game.scripts.view().message;
    // A page prints a character at a time: keep its full text once.
    if (m && read.length && m.text.startsWith(read.at(-1)!)) read[read.length - 1] = m.text;
    else if (m) read.push(m.text);
    step(game, game.scripts.running() && i % 4 === 3 ? 'a' : undefined);
    if (!game.scripts.running() && game.world.idle() && i > 10) return read.join('\n');
  }
  throw new Error('the NPC is still talking');
}
/** A message's first page by text id, on one line (`talk`'s text with its breaks closed up). */
const page = (game: Game, name: string) => flat(game.registries.texts.get(`platinum:${name}` as Id)!.text.split(/\{(?:clear|scroll)\}/)[0]!);
const flat = (s: string) => s.replace(/\s+/g, ' ');
const bits = (n: number) => [...Array(32).keys()].filter((i) => (n >>> i) & 1);

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('NPC template slots (OPENSINNOH_NDS_ROM)', () => {
  it('the expert unlocks and prints one word a day, then asks whether the player uses them once all are unlocked', async () => {
    const game = newGame();
    const bank = game.registries.textBanks.get('platinum:TEXT_BANK_TOUGH_WORDS' as Id)!.messages;
    expect(bank).toHaveLength(32);
    const words = bank.map((id) => game.registries.texts.get(id)!.text);

    // Below the expert (5,5), facing him.
    await play(game, 'warp platinum:MAP_HEADER_SNOWPOINT_CITY_EAST_HOUSE 5 6 up\nuntil idle\n');
    expect(game.state.unlockedToughWords).toBe(0);
    const first = talk(game);
    expect(flat(first)).toContain(page(game, 'SnowpointCityEastHouse_Text_HearTrendySaying'));
    const [entry] = bits(game.state.unlockedToughWords);
    expect(bits(game.state.unlockedToughWords)).toHaveLength(1);
    expect(first.normalize('NFKC')).toContain(`${words[entry!]!.normalize('NFKC')}!`);
    expect(game.state.flags[FLAG]).toBe(true);

    // The same day: no new word.
    expect(flat(talk(game))).toContain(page(game, 'SnowpointCityEastHouse_Text_UseTrendySayings'));
    expect(bits(game.state.unlockedToughWords)).toEqual([entry]);

    // The next day the daily flag is clear: a second, different word.
    game.setClock('2009-03-23');
    step(game);
    expect(game.state.flags[FLAG] ?? false).toBe(false);
    const second = talk(game);
    const now = bits(game.state.unlockedToughWords);
    expect(now).toHaveLength(2);
    const added = now.find((i) => i !== entry)!;
    expect(second.normalize('NFKC')).toContain(`${words[added]!.normalize('NFKC')}!`);

    // All unlocked: the check skips the question.
    game.state.unlockedToughWords = 0xffffffff;
    delete game.state.flags[FLAG];
    expect(flat(talk(game))).toContain(page(game, 'SnowpointCityEastHouse_Text_AreYouUsingTrendySayings'));
    expect(game.state.flags[FLAG] ?? false).toBe(false);
  });

  it('the Jubilife groups man offers no group to join, and MAKE GROUP ends at "That\'s too bad" without naming one', async () => {
    const game = newGame();
    // Below the groups man (164,761), facing him.
    await play(game, 'warp platinum:MAP_HEADER_JUBILIFE_CITY 164 762 up\nuntil idle\n');
    const read = talk(game);
    expect(flat(read)).toContain(page(game, 'GroupConnection_Text_WantToJoinAGroup'));
    expect(flat(read)).toContain(page(game, 'GroupConnection_Text_NameYourGroup'));
    expect(flat(read).endsWith(page(game, 'GroupConnection_Text_ThatsTooBad'))).toBe(true);
    expect(flat(read)).not.toContain(page(game, 'GroupConnection_Text_ThatsAGreatName').replace('{var 0}', ''));
  });
});
