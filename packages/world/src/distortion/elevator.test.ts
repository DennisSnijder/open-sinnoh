import { expect, it } from 'vitest';
import type { DistortionRoom, DwElevatorPath } from '@opensinnoh/contracts';
import type { Actor } from '../npc.ts';
import { f } from '../testing.ts';
import { ElevatorRide, type Platform, type RideHost } from './elevator.ts';

/** The B3F to B5F ride (decomp DistWorldElevatorPlatform_MoveSecondHalf, back to INIT): two paths, the second after the first. */
it('keeps the platform under the player when a ride goes on into a second path', () => {
  const zones = [f('A'), f('B'), f('C')];
  const down = (next: number | null): DwElevatorPath => ({ next, finalOffset: { x: 0, y: -8, z: 0 }, changeMapsOffset: { x: 0, y: -4, z: 0 }, step: { x: 0, y: -4 * 4096, z: 0 }, setFlag: null, clearFlag: null });
  const template = { index: 0, x: 14, y: 2, z: 14, elevator: { path: 1, direction: 'down' }, destination: 0 } as DistortionRoom['movingPlatforms'][number];
  const hero = { x: 14, y: 18 * 16, z: 14, offset: [0, 0, 0] } as unknown as Actor;
  let floor = 0;
  const host = {
    slot: { platformFlags: 0 },
    hero: () => hero,
    room: () => ({ id: zones[floor]!, previous: zones[floor - 1] ?? null, next: zones[floor + 1] ?? null }),
    path: (i: number) => [down(1), down(null)][i]!,
    template: () => template,
    setHeightCalculation: () => {},
    changeFloor: () => void floor++,
    varValue: () => 0,
  } as unknown as RideHost;
  const platform: Platform = { zone: zones[0]!, index: 0, x: 14, y: 18, z: 14, path: 0 };
  const ride = new ElevatorRide(host, platform);
  const heights: number[] = [];
  for (let done = false; !done; ) {
    done = ride.step();
    expect(ride.propPosition()).toEqual([14 * 16 + 8, hero.y + ride.shake, 14 * 16 + 8]);
    if (hero.y !== heights.at(-1)) heights.push(hero.y);
  }
  // 16 tiles at 4 units a frame, without a step back between the paths.
  expect(heights).toEqual(Array.from({ length: 65 }, (_, i) => 288 - 4 * i));
  expect(floor).toBe(2);
});
