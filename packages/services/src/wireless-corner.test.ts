import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import type { GameState } from '@opensinnoh/contracts';
import { leaveUnionRoomOfOldSave, wirelessCornerKind } from './wireless-corner.ts';

const state = (zone: string, x: number, z: number, flags: Record<string, boolean> = { 'hgss:FLAG_UNK_966': true }) => ({ player: { zone, x, z }, flags, vars: {} }) as unknown as GameState;
const after = (s: GameState) => (leaveUnionRoomOfOldSave(s), [s.player.x, s.player.z, s.vars['hgss:VAR_UNK_4133' as Id] ?? 0]);

describe("HeartGold's wireless corner", () => {
  it('is in the Pokémon Centers and in the League’s entrance', () => {
    expect(['hgss:MAP_ROUTE_32_POKECENTER_1F', 'hgss:MAP_POKEMON_LEAGUE_ENTRANCE', 'hgss:MAP_POKEMON_LEAGUE_ENTRANCE_WIFI_ROOM', 'hgss:MAP_NEW_BARK'].map((z) => wirelessCornerKind(z as Id))).toEqual([1, 2, 0, 0]);
  });

  it('an old save behind the desk starts at the Union Room’s door, on the way out', () => {
    expect(after(state('hgss:MAP_VIOLET_POKECENTER_1F', 8, 4))).toEqual([7, 2, 2]);
    expect(after(state('hgss:MAP_POKEMON_LEAGUE_ENTRANCE', 2, 13))).toEqual([4, 11, 2]);
  });

  it('any other save stays as it is', () => {
    expect(after(state('hgss:MAP_VIOLET_POKECENTER_1F', 7, 6))).toEqual([7, 6, 0]);
    expect(after(state('hgss:MAP_VIOLET_POKECENTER_1F', 7, 2, {}))).toEqual([7, 2, 0]);
    expect(after(state('hgss:MAP_NEW_BARK_ELMS_LAB_1F', 7, 3))).toEqual([7, 3, 0]);
  });
});
