/**
 * Eject on the player's base game (OPENSINNOH_NDS_ROM): every label of the sliced import, ejected in memory, compiles
 * back to the same IR. Nothing is written: ejected ROM labels are the player's local material.
 */
import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { romSlice } from '../../../tests/rom.ts';
import { roundTrip } from '../test/round-trip.ts';

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('eject on the imported base (OPENSINNOH_NDS_ROM)', () => {
  it('ejects every field script label to TypeScript that compiles to the same IR', () => {
    const { scripts } = romSlice().pack;
    const { compiled, different, refused } = roundTrip(scripts);
    expect(different).toEqual([]);
    // What the builder cannot write: the frontier scenes' own script (fr_ ops), and the Battle Tower's
    // call_battle_tower_function with no var to write to (a plain 0 where the op takes a var).
    const reasons = new Set([...refused.values()].map((m) => (m.includes('is a frontier scene') ? 'frontier' : m.includes('call_battle_tower_function operand 3: expected var(...), got 0') ? 'tower' : m)));
    expect([...reasons].sort()).toEqual(['frontier', 'tower']);
    const frontier = Object.entries(scripts.labels).filter(([, cmds]) => cmds.some((c) => c.op.startsWith('fr_'))).length;
    expect([...refused.values()].filter((m) => m.includes('is a frontier scene')).length).toBe(frontier);
    // Every other label came back (on its own, and as an inner block of each label that reaches it).
    expect((Object.keys(scripts.labels) as Id[]).filter((id) => !compiled.has(id) && !refused.has(id))).toEqual([]);
    expect(compiled.size).toBeGreaterThan(9000);
  });
});
