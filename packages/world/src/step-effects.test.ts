/** What walking leaves on the field (map_object_move.c's step hooks) and the exit mats' arrow, on the fixture TERRAIN zone. */
import { describe, expect, it } from 'vitest';
import type { Facing, GameState } from '@opensinnoh/contracts';
import { f, newState, setup, type Harness } from './testing.ts';

function terrain(x: number, z: number, facing: Facing, edit: (s: GameState) => void = () => {}) {
  const s = newState('TERRAIN', x, z, facing);
  edit(s);
  return setup(s);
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
