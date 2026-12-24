/**
 * The PC wallpapers' passwords in the real game (OPENSINNOH_NDS_ROM): Jubilife TV's producer takes four words from the Easy Chat
 * picker, and a password made here at run time for the player's trainer id unlocks its wallpaper.
 */
import { describe, expect, it } from 'vitest';
import type { Button, Id } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import type { EasyChatView, StorageView } from '@opensinnoh/contracts';
import { CountingStubLog, createGame, gameDriver } from '@opensinnoh/game';
import { runReplay } from '../replay.ts';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { makeWallpaperPassword } from '../fixtures/wallpaper-password.ts';
import { romPacks, romSlice } from '../rom.ts';

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('the wallpaper passwords (OPENSINNOH_NDS_ROM)', () => {
  it('unlock a wallpaper of the PC, once; every word can be picked', async () => {
    const { pack, report } = romSlice();
    expect(report.unknowns['unmeasured-file']).toBeUndefined();
    const log = new CountingStubLog(() => {});
    const game = createGame({ packs: romPacks(pack), createWorld, createScriptRunner, createBattle, createApp, seed: 1, log, now: () => '2026-01-01T00:00:00.000Z' });
    const { registries } = game;
    const bank = [...registries.newGame.values()][0]!.passwordWords!;
    const replay = await runReplay(gameDriver(game), 'warp platinum:MAP_HEADER_JUBILIFE_TV_3F 10 14 down\nuntil idle 600\n', { registries, seed: 1, name: 'passwords', repeat: false });
    expect(replay.error).toBeUndefined();
    const { state } = game;
    // The passwords' moves are words once the game was completed.
    state.records.hallOfFame = '2026-01-01';
    const step = (b?: Button, tap?: string) => {
      game.step({ held: b ? [b] : [], pressed: b ? [b] : [], touch: null, ...(tap ? { tap } : {}) });
      game.step({ held: [], pressed: [], touch: null });
    };
    const text = (id: Id) => registries.texts.get(id)!.text;
    /** The open picker's blank `slot`, filled with `word` from whichever group lists it. */
    const pick = (slot: number, word: Id) => {
      const view = () => game.app() as EasyChatView;
      for (let group = 0; ; group++) {
        step(undefined, `slot:${slot}`);
        if (group >= view().groups.length - 1) throw new Error(`no group lists ${word}`);
        step(undefined, `group:${group}`);
        if (view().mode === 'words' && view().words.includes(text(word))) return step(undefined, `word:${word}`);
        step('b');
      }
    };
    /** The conversation with `words`; gives the last messages. */
    const say = (words: readonly Id[]) => {
      game.scripts.start({ label: 'platinum:JubilifeTV3F_GymGuide2' as Id, zone: state.player.zone, source: 'test' });
      const messages: string[] = [];
      let asked = 0;
      for (let i = 0; i < 4000 && game.scripts.running(); i++) {
        const v = game.scripts.view();
        if (game.app()?.app === 'easy-chat') {
          pick(0, words[asked]!);
          pick(1, words[asked + 1]!);
          asked += 2;
          step(undefined, 'yes');
          for (let k = 0; k < 40 && game.app(); k++) step();
          continue;
        }
        if (v.message && messages.at(-1) !== v.message.text) messages.push(v.message.text);
        step(v.message?.waitingForInput || v.yesNo ? 'a' : undefined);
      }
      expect([asked, game.scripts.running()]).toEqual([4, false]);
      return messages.at(-1);
    };
    const password = makeWallpaperPassword(bank, state.trainerId & 0xffff, 5);
    const refused = say([password[1], password[0], password[2], password[3]]);
    expect(state.wallpapersUnlocked).toBe(0);
    const unlocked = say(password);
    expect(state.wallpapersUnlocked).toBe(1 << 5);
    expect(unlocked).not.toBe(refused);
    say(password);
    expect(state.wallpapersUnlocked).toBe(1 << 5);
    // Every word of the bank is in the picker (its own Easy Chat number): none is one the picker lists under another word.
    const all = new Map<string, number>();
    for (const w of bank) all.set(text(w), (all.get(text(w)) ?? 0) + 1);
    expect([...all.values()].every((n) => n === 1)).toBe(true);
    // The PC offers it on FRIENDS and draws it.
    expect(pack.registries.ui2d!.some((u) => u.id === 'platinum:ui2d/box/wallpaper_21')).toBe(true);
    const app = createApp({ app: 'storage', mode: 'move' }, { registries, state, log, host: { options: () => ({}) } as never });
    for (const tap of ['header', 'menu:1', 'menu:4', 'menu:0']) app.step({ held: [], pressed: [], touch: null, tap });
    expect((app.view() as StorageView).box.wallpaper).toBe(21);
    expect([...log.counts.keys()].filter((k) => k.includes('wallpaper'))).toEqual([]);
  });
});
