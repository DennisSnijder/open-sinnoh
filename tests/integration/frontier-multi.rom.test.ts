/**
 * The multi attendants of the Castle, the Arcade and the Hall on the ROM (OPENSINNOH_NDS_ROM), alone: the Pokémon are
 * picked, joining a group and leading one are cancelled (no wireless), and EXIT ends it at the desk.
 */
import { describe, expect, it } from 'vitest';
import { createBattle } from '@opensinnoh/battle';
import { CountingStubLog, createGame, gameDriver } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { runReplay } from '../replay.ts';
import { ROM, romPacks, romSlice } from '../rom.ts';

const DESKS = [
  { zone: 'BATTLE_CASTLE', at: '6 10 left', picks: 2 },
  { zone: 'BATTLE_ARCADE', at: '15 6 up', picks: 2 },
  { zone: 'BATTLE_HALL', at: '7 10 left', picks: 1 },
];
const A = ['+2 press a', '+1 release a'];
const down = (n: number) => Array.from({ length: n }, () => ['+4 press down', '+1 release down']).flat();

describe.skipIf(!ROM)('the multi challenge without a partner (OPENSINNOH_NDS_ROM)', () => {
  it.each(DESKS)('$zone: $picks picked, no group found, EXIT', async ({ zone, at, picks }) => {
    const game = createGame({ packs: romPacks(romSlice().pack), createWorld, createScriptRunner, createBattle, createApp, seed: 1, log: new CountingStubLog(() => {}), now: () => '2009-03-22T12:00:00Z' });
    const pick = Array.from({ length: picks }, (_, i) => [`+2 tap slot:${i}`, '+2 tap menu:0']).flat();
    const text = [
      'party 0 platinum:SPECIES_GARCHOMP 100',
      'party 1 platinum:SPECIES_METAGROSS 100',
      `warp platinum:MAP_HEADER_${zone} ${at}`,
      'until idle',
      ...A, 'advance text', 'until menu 600',
      ...A, 'advance text', 'until app party 600',
      ...pick, '+2 tap confirm', 'until app none 300', 'advance text',
      // Save, over the last save.
      'until yesno 600', ...A, 'advance text', 'until yesno 600', ...A, '+300 press a', '+1 release a', 'advance text', 'until menu 600',
      // JOIN GROUP, then BECOME LEADER, each with its YES.
      ...[0, 1].flatMap((n) => [...down(n), ...A, 'advance text', 'until yesno 600', ...A, 'advance text', 'until menu 600']),
      ...down(2), ...A, 'advance text', 'until idle 1200',
      // The desk is there to be asked again.
      ...A, 'advance text', 'until menu 600',
      '',
    ].join('\n');
    expect((await runReplay(gameDriver(game), text, { name: zone, registries: game.registries, seed: 1, repeat: false })).error).toBeUndefined();
  });
});
