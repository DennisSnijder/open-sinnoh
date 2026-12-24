/** The flash a battle starts with, on made-up records (its particles: terrain-flash.rom.test.ts). */
import { describe, expect, it } from 'vitest';
import type { BattleDeps, TimeOfDay } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { SE } from './sounds.ts';
import { SCENE_BACK, TerrainFlash } from './terrain-flash.ts';

const record = (sourceIndex: number) => [`t:${sourceIndex}`, { sourceIndex }] as const;
const all = new Map([0, 3, 9, 12, 99].map(record));
const deps = { seed: 1, registries: { battleBackgrounds: all, battleTerrains: all, battleAnimData: new Map() } } as unknown as BattleDeps;
function play(background: number, time: TimeOfDay = 'day') {
  const sounds: string[] = [];
  let frame = 0;
  const flash = TerrainFlash.of(deps, { background: `t:${background}` as Id, terrain: 't:0' as Id, time }, (n) => sounds.push(`${frame} ${n}`))!;
  const views = [flash.view()];
  while (frame++, flash.tick()) views.push(flash.view());
  return { views, sounds };
}
const rgb = (c: number) => [c & 31, (c >> 5) & 31, c >> 10];

describe('the terrain’s flash', () => {
  it('stands in the place’s colour, goes white, and the scene comes out of that', () => {
    const { views, sounds } = play(0, 'twilight');
    expect([1, 10, 14, 18, 27].map((f) => rgb(views[f]!.color))).toEqual([[30, 17, 0], [30, 17, 0], [30, 24, 15], [31, 31, 31], [31, 31, 31]]);
    expect(views.slice(0, SCENE_BACK + 1).every((v) => v.amount === 16 && v.white)).toBe(true);
    expect(views.slice(SCENE_BACK, SCENE_BACK + 9).map((v) => v.amount)).toEqual([16, 14, 12, 10, 8, 6, 4, 2, 0]);
    expect(sounds).toEqual([`1 ${SE.terrainFlash}`, `23 ${SE.terrainFlash2}`]);
  });

  it('lights the message window last', () => {
    const { views } = play(0);
    expect(views.slice(0, 51).every((v) => v.window === 16)).toBe(true);
    expect(views.slice(50).map((v) => v.window)).toEqual([16, 14, 12, 10, 8, 6, 4, 2]);
  });

  it('goes black in a cave; a room is white all along', () => {
    const cave = play(9).views;
    expect(rgb(cave[1]!.color)).toEqual([5, 5, 7]);
    expect(cave[20]).toMatchObject({ color: 0, white: false });
    expect(play(12).views[1]!.color).toBe(0x7fff);
  });

  it('is not there without the ROM’s scenes', () => {
    const of = (terrain: string | null) => TerrainFlash.of(deps, { background: 't:0' as Id, terrain: terrain as Id | null, time: 'day' }, () => {});
    expect(of(null)).toBeNull();
    expect(of('t:99')).toBeNull();
  });
});
