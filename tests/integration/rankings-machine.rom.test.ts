/** Jubilife TV's ranking machines in the real game (OPENSINNOH_NDS_ROM): the real scripts and text bank show the player's records. */
import { describe, expect, it } from 'vitest';
import type { Button, Id } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { CountingStubLog, createGame, gameDriver } from '@opensinnoh/game';
import { runReplay } from '../replay.ts';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { romPacks, romSlice } from '../rom.ts';

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('the ranking machines (OPENSINNOH_NDS_ROM)', () => {
  it('list their records and show the player\'s own', async () => {
    const log = new CountingStubLog(() => {});
    const game = createGame({ packs: romPacks(romSlice().pack), createWorld, createScriptRunner, createBattle, seed: 1, log, now: () => '2026-01-01T00:00:00.000Z' });
    const replay = await runReplay(gameDriver(game), 'warp platinum:MAP_HEADER_JUBILIFE_TV_3F_GLOBAL_RANKING_ROOM 5 6 up\nuntil idle 600\n', { registries: game.registries, seed: 1, name: 'rankings', repeat: false });
    expect(replay.error).toBeUndefined();
    const press = (b?: Button) => {
      game.step({ held: b ? [b] : [], pressed: b ? [b] : [], touch: null });
      game.step({ held: [], pressed: [], touch: null });
    };
    Object.assign(game.state.records.counts, { 41: 321, 9: 45, 11: 6, 10: 7 });
    const seen: string[][] = [];
    for (const script of ['Pokemon', 'Battles', 'Contests']) {
      game.scripts.start({ label: `platinum:JubilifeTV3FGlobalRankingRoom_RecordMachine${script}` as Id, zone: game.state.player.zone, source: 'test' });
      for (let i = 0; i < 20; i++) press();
      const menu = game.scripts.view().menu!;
      for (let i = 0; i < menu.entries.length - 1; i++) {
        if (i) press('down');
        press('a');
        const v = game.scripts.view();
        seen.push([menu.entries[i]!, v.floorWindow!.lines[1]!.text.trim(), v.message!.text]);
        press('a');
      }
      press('b');
      for (let i = 0; i < 10 && game.scripts.running(); i++) press();
      expect(game.scripts.running()).toBe(false);
    }
    const value = (kind: string, n: string) => game.registries.texts.get(`platinum:RankingsMachine_Text_${kind}Value` as Id)!.text.replace('{var 0}', n);
    expect(seen.map((s) => s[1]!.replace(/ +/g, ' '))).toEqual([
      ...Array<string>(5).fill(value('BattleWins', '0')), value('AvgWinStreak', '0'),
      value('PokemonCaught', '321'), value('PokemonCaught', '45'), value('PokemonHatched', '6'), value('PokemonCaught', '7'),
      value('ContestWins', '0'), value('ContestWinPercent', '0'), value('Ribbons', '0'),
    ]);
    expect(seen.every(([title, , explanation]) => title && explanation)).toBe(true);
    expect([...log.counts.keys()].filter((k) => k.includes('rankings'))).toEqual([]);
  });
});
