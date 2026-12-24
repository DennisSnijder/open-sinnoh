import { describe, expect, it } from 'vitest';
import { EcruteakGym } from './ecruteak.ts';
import type { FeatureHost } from './feature.ts';

/** Ecruteak Gym's candles (pokeheartgold ecruteak.c) on a stand-in host: the saved slot is the gym's state. */
function gym(candles: [boolean, boolean, boolean, boolean] = [false, false, false, false]) {
  const mapFeatures = { kind: 'ecruteak-gym' as const, candles };
  const mediums = [2, 3, 4, 5].map((localId) => ({ localId, sprite: 'hgss:SPRITE_ITAKO', cur: [localId * 16, 0, 8], prev: [localId * 16, 0, 8] }));
  const se: number[] = [];
  const g = new EcruteakGym({
    state: { mapFeatures },
    zone: () => ({ id: 'hgss:MAP_ECRUTEAK_GYM' }),
    objectById: (id: number) => mediums.find((m) => m.localId === id) ?? null,
    sound: { playNative: (n: number) => se.push(n) },
  } as unknown as FeatureHost);
  return { g, mapFeatures, mediums, se, models: () => g.view().features!.models };
}

describe('Ecruteak Gym (HeartGold)', () => {
  it('four candles go where their Mediums go, in a black fog the characters stand clear of', () => {
    const { g, mediums, models } = gym();
    expect(models()).toHaveLength(4);
    mediums[1]!.cur = [100, 0, 50];
    expect(models()[1]!.position).toEqual([100, 0, 50]);
    expect(g.view().features).toMatchObject({ clearActors: true, fog: { color: [0, 0, 0], offset: 0 } });
  });

  it('a beaten Medium’s candle burns on for a second, shrinks and is gone; she stands without it, after a load too', () => {
    const { g, mapFeatures, mediums, se, models } = gym();
    g.extinguish(4);
    const sizes: number[] = [];
    let ticks = 0;
    while (g.busy()) {
      g.step();
      ticks++;
      if (g.busy()) sizes.push(models()[2]!.scale![0]);
    }
    expect(ticks).toBe(35);
    expect(se).toEqual([2308]);
    expect(sizes.slice(-4)).toEqual([1, 1 / 2, 1 / 3, 1 / 4]);
    expect(mapFeatures.candles).toEqual([false, false, true, false]);
    expect(models()).toHaveLength(3);
    expect(mediums[2]!.sprite).toBe('hgss:SPRITE_ITAKO_');
    const loaded = gym([false, false, true, false]);
    expect(loaded.mediums.map((m) => m.sprite)).toEqual(['hgss:SPRITE_ITAKO', 'hgss:SPRITE_ITAKO', 'hgss:SPRITE_ITAKO_', 'hgss:SPRITE_ITAKO']);
    expect(() => g.extinguish(1)).toThrow(/no Medium/);
  });
});
