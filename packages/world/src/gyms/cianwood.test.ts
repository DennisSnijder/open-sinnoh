import { describe, expect, it } from 'vitest';
import { CianwoodGym } from './cianwood.ts';
import type { FeatureHost } from './feature.ts';

/** Cianwood Gym's winch (pokeheartgold cianwood.c) on a stand-in host: the saved slot is the gym's state. */
function gym(winch = false) {
  const mapFeatures = { kind: 'cianwood-gym' as const, winch };
  const camera: [number, number][] = [];
  const g = new CianwoodGym({ state: { mapFeatures }, zone: () => ({ id: 'hgss:MAP_CIANWOOD_GYM' }), shiftCamera: (x: number, z: number) => camera.push([x, z]) } as unknown as FeatureHost);
  return { g, mapFeatures, camera, poses: () => g.view().features!.propPoses! };
}

describe('Cianwood Gym (HeartGold)', () => {
  it('the winch turns once: the camera looks at the waterfall, which runs dry, and comes back', () => {
    const { g, mapFeatures, camera, poses } = gym();
    expect(poses()).toEqual([]);
    expect(g.turn()).toBe(true);
    expect(mapFeatures.winch).toBe(true);
    const ticks: (number | undefined)[] = [];
    while (g.busy()) {
      g.step();
      ticks.push(poses()[0]?.tick);
    }
    expect(ticks).toHaveLength(24 + 120 + 24);
    expect([ticks[22], ticks[23], ticks[24], ticks[142], ticks[143], ticks.at(-1)]).toEqual([undefined, 0, 1, 119, 119, 119]);
    expect([camera[11], camera[23], camera[143], camera.at(-1)]).toEqual([[25, 29], [50, 58], [50, 58], [0, 0]]);
    expect(g.turn()).toBe(false);
    expect(g.busy()).toBe(false);
  });

  it('a load after it shows the waterfall dry', () => {
    const { g, poses } = gym(true);
    expect(poses()).toEqual([
      { prop: 'hgss:prop/room/173', tick: 119, clip: 'pose-0' },
      { prop: 'hgss:prop/room/175', tick: 119, clip: 'pose-0' },
    ]);
    expect(g.busy()).toBe(false);
  });
});
