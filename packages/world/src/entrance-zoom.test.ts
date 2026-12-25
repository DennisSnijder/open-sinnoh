import { expect, it } from 'vitest';
import type { Zone } from '@opensinnoh/contracts';
import { entranceZooms } from './entrance-zoom.ts';

it('a warp without a door zooms by the places it joins (decomp sub_02056C18)', () => {
  const zooms = (from: Zone['mapType'], to: Zone['mapType']) => {
    const z = entranceZooms({ mapType: from } as Zone, { mapType: to } as Zone);
    return [z.in && 'in', z.out && 'out'].filter(Boolean).join(' ');
  };
  expect(zooms('outdoors', 'cave')).toBe('in');
  expect(zooms('cave', 'town')).toBe('in out');
  expect(zooms('indoors', 'town')).toBe('out');
  expect(zooms('indoors', 'cave')).toBe('out');
  // A Pokémon Center is imported as `other`.
  expect(zooms('other', 'outdoors')).toBe('out');
  for (const [from, to] of [['cave', 'cave'], ['indoors', 'indoors'], ['cave', 'indoors'], ['outdoors', 'indoors']] as const) expect(zooms(from, to)).toBe('');
});
