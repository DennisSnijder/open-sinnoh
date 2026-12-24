import { describe, expect, it } from 'vitest';
import type { Registries } from '@opensinnoh/contracts';
import { recordMap } from './map-history.ts';
import { newState, registries } from './testing.ts';

describe("the Town Map's recent route (overworld_map_history.c)", () => {
  const [zone] = [...registries.zones.values()];
  const matrix = { ...registries.matrices.get(zone!.matrix)!, sourceIndex: 0 };
  const onMain: Registries = { ...registries, matrices: new Map([...registries.matrices, [matrix.id, matrix]]) };
  const cells = (state: ReturnType<typeof newState>) => state.mapHistory.cells.map((c) => [c.x, c.z]);

  it('a walk adds each cell once and keeps the last six', () => {
    const state = newState();
    recordMap(onMain, state, zone!.id, { x: 5 * 32, z: 24 * 32 }, 'walk');
    recordMap(onMain, state, zone!.id, { x: 5 * 32 + 31, z: 24 * 32 + 31 }, 'walk');
    expect(cells(state)).toEqual([[5, 24]]);
    for (const z of [23, 22, 21, 20, 19, 18]) recordMap(onMain, state, zone!.id, { x: 5 * 32, z: z * 32 }, 'walk');
    expect(cells(state)).toEqual([[5, 23], [5, 22], [5, 21], [5, 20], [5, 19], [5, 18]]);
    expect(state.mapHistory.current).toEqual({ x: 5, z: 18 });
  });

  it("a warp's arrival joins it without becoming the current cell: the first step there adds it again", () => {
    const state = newState();
    recordMap(onMain, state, zone!.id, { x: 5 * 32, z: 24 * 32 }, 'walk');
    recordMap(onMain, state, zone!.id, { x: 5 * 32 + 9, z: 24 * 32 }, 'warp');
    expect(cells(state)).toEqual([[5, 24]]);
    recordMap(onMain, state, zone!.id, { x: 9 * 32, z: 23 * 32 }, 'warp');
    expect(state.mapHistory.current).toEqual({ x: 5, z: 24 });
    recordMap(onMain, state, zone!.id, { x: 9 * 32, z: 23 * 32 + 1 }, 'walk');
    expect(cells(state)).toEqual([[5, 24], [9, 23], [9, 23]]);
  });

  it('a zone off the main matrix adds nothing', () => {
    const state = newState();
    const off: Registries = { ...registries, matrices: new Map([...registries.matrices, [matrix.id, { ...matrix, sourceIndex: 7 }]]) };
    recordMap(off, state, zone!.id, { x: 5 * 32, z: 24 * 32 }, 'walk');
    expect(cells(state)).toEqual([]);
  });
});
