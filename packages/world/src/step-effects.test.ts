/** What walking leaves on the field (map_object_move.c's step hooks) and the exit mats' arrow, on the fixture TERRAIN zone. */
import { describe, expect, it } from 'vitest';
import type { Facing, GameState } from '@opensinnoh/contracts';
import { f, newState, registries, setup, type Harness } from './testing.ts';

const HOP = f('MV_HOP');
const regs = { ...registries, movements: new Map(registries.movements).set(HOP, { id: HOP, steps: [{ op: 'jump_on_spot_fast_south', count: 1 }] }) };

function terrain(x: number, z: number, facing: Facing, edit: (s: GameState) => void = () => {}) {
  const s = newState('TERRAIN', x, z, facing);
  edit(s);
  return setup(s, { regs });
}

const centre = (n: number) => n * 16 + 8;
const live = (g: Harness, name: string) => g.world.view().effects.filter((e) => e.effect === f(`FLDEFF_${name}`));

describe("the exit mat's arrow (ov5_021F61BC.c)", () => {
  it('shows on the tile beyond the mat while the player faces the way out', () => {
    const g = terrain(10, 12, 'right');
    g.tick();
    expect(live(g, 'WARP_ARROW')).toEqual([]);
    const south = terrain(10, 12, 'down');
    expect(live(south, 'WARP_ARROW')).toMatchObject([{ cur: [centre(10), 0, centre(13)], facing: 'down' }]);
    // Turning away hides it; it starts over when it shows again.
    south.tick(['right']);
    expect(live(south, 'WARP_ARROW')).toEqual([]);
    for (let i = 0; i < 8; i++) south.tick();
    south.tick(['down']);
    expect(live(south, 'WARP_ARROW')).toMatchObject([{ tick: 1 }]);
  });
});

describe('dust at a landing (sub_02063BB4)', () => {
  const hop = (g: Harness) => {
    g.world.applyMovement(255, HOP);
    for (let i = 0; i < 8; i++) g.tick();
  };

  it('rises for 9 ticks where a jump lands, over a ledge and on the spot', () => {
    const g = setup(newState('ROUTE_W', 13, 13, 'down'), { regs });
    // Into the ledge, then the jump of two tiles.
    while (live(g, 'LANDING_DUST').length === 0 && g.state.tick < 100) g.tick(['down']);
    expect(live(g, 'LANDING_DUST')).toMatchObject([{ cur: [centre(13), 0, centre(15)], tick: 1 }]);
    const spot = terrain(16, 12, 'down');
    hop(spot);
    expect(live(spot, 'LANDING_DUST')).toMatchObject([{ cur: [centre(16), 0, centre(12)], tick: 1 }]);
    for (let i = 0; i < 8; i++) spot.tick();
    expect(live(spot, 'LANDING_DUST')).toEqual([]);
  });

  it('does not rise from shallow water, ice, mud or snow', () => {
    for (const [x, z] of [[13, 2], [22, 3], [12, 9], [14, 9], [14, 7]] as const) {
      const g = terrain(x, z, 'right');
      hop(g);
      expect(live(g, 'LANDING_DUST'), `${x},${z}`).toEqual([]);
    }
  });
});
