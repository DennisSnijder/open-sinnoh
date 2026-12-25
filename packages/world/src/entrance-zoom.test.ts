import { expect, it } from 'vitest';
import type { Zone } from '@opensinnoh/contracts';
import { EntranceZoom, passage } from './entrance-zoom.ts';

it('a warp without a door leaves and arrives by the places it joins (decomp sub_02056C18)', () => {
  const way = (from: Zone['mapType'], to: Zone['mapType']) => passage({ mapType: from } as Zone, { mapType: to } as Zone);
  expect(way('outdoors', 'cave')).toBe('into-cave');
  expect(way('cave', 'town')).toBe('out-of-cave');
  expect(way('indoors', 'town')).toBe('out-of-building');
  expect(way('indoors', 'cave')).toBe('out-of-building');
  // A Pokémon Center is imported as `other`.
  expect(way('other', 'outdoors')).toBe('out-of-building');
  for (const [from, to] of [['cave', 'cave'], ['indoors', 'indoors'], ['cave', 'indoors'], ['outdoors', 'indoors']] as const) expect(way(from, to)).toBe('plain');
});

it('beside a shaped fade the camera takes one step and waits for its end; beside the white one it runs', () => {
  const units = (z: EntranceZoom, ticks: number) => Array.from({ length: ticks }, () => (z.step(), Math.round((z.view().cur * 65536) / 720)));
  expect(units(new EntranceZoom('in'), 11)).toEqual([-12, -24, -36, -48, -60, -72, -84, -96, -108, -108, -108]);
  expect(units(new EntranceZoom('in', 6), 7)).toEqual([-12, -12, -12, -12, -12, -12, -24]);
  expect(units(new EntranceZoom('out'), 6)).toEqual([-80, -64, -48, -32, -16, 0]);
  expect(units(new EntranceZoom('out', 6), 11)).toEqual([-80, -80, -80, -80, -80, -80, -64, -48, -32, -16, 0]);
});
