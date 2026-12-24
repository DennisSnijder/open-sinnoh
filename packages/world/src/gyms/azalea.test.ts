import { describe, expect, it } from 'vitest';
import type { MapFeatures } from '@opensinnoh/contracts';
import type { FeatureHost } from './feature.ts';
import { AzaleaGym } from './azalea.ts';

/** Azalea Gym's Spinarak and switches (pokeheartgold azalea.c) on a stand-in host: the saved slot is the gym's state. */
function gym(slot: Partial<Extract<MapFeatures, { kind: 'azalea-gym' }>> = {}) {
  const mapFeatures = { kind: 'azalea-gym' as const, spinarak: [0, 1, 2, 7] as [number, number, number, number], switches: 0, ...slot };
  const placed: [number, number][] = [];
  const se: number[] = [];
  const host = {
    state: { mapFeatures, tick: 0 },
    zone: () => ({ id: 'hgss:MAP_AZALEA_GYM' }),
    hero: () => ({}),
    applySteps: () => {},
    shiftCamera: () => {},
    carryPlayer: () => {},
    placePlayer: (x: number, z: number) => placed.push([x, z]),
    sound: { playNative: (n: number) => se.push(n), stopNative: () => {}, playingNative: () => false },
  } as unknown as FeatureHost;
  const g = new AzaleaGym(host);
  const settle = () => {
    for (let i = 0; i < 2000 && g.busy(); i++) g.step();
    expect(g.busy()).toBe(false);
  };
  return {
    g,
    slot: mapFeatures,
    /** Rides from a stop; the tile the player is put down on, before the step off. */
    ride(stop: number) {
      g.start(stop);
      settle();
      return placed.at(-1);
    },
    flip(n: number) {
      g.flip(n);
      settle();
    },
  };
}

describe('Azalea Gym (HeartGold)', () => {
  it('the first room: each Spinarak runs its rope to the far platform and back', () => {
    const g = gym();
    expect([g.ride(0), g.ride(1), g.ride(2)]).toEqual([[9, 24], [15, 24], [3, 24]]);
    expect(g.slot.spinarak).toEqual([4, 5, 3, 7]);
    // Back south, a tile further down.
    expect(g.ride(4)).toEqual([3, 32]);
    expect(g.slot.spinarak[0]).toBe(0);
  });

  it('the second room: the switches choose the rope, the way to Bugsy', () => {
    const g = gym();
    expect(g.ride(7)).toEqual([3, 9]);
    g.flip(0);
    expect(g.ride(9)).toEqual([3, 17]);
    g.flip(1);
    expect(g.slot.switches).toBe(3);
    expect(g.ride(6)).toEqual([9, 9]);
  });

  it('a ride that no rope takes is a script error, and so is a second ride', () => {
    const g = gym();
    expect(() => g.g.start(6)).toThrow(/no Spinarak runs from stop 6/);
    g.g.start(0);
    expect(() => g.g.start(1)).toThrow(/runs already/);
  });
});
