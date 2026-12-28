import type { Id } from '@opensinnoh/core';

/**
 * The Ice Path's holes (HeartGold's ov01_02206A14): each boulder of the first basement floor falls through its own, at the
 * end of a push of Strength. It is gone there, and lies on the floor below (`fallen`: what hid it there).
 */
const HOLES = [
  { localId: 0, x: 11, z: 10, fallen: 'hgss:FLAG_HIDE_ICE_PATH_BOULDER_1_FALLEN' },
  { localId: 1, x: 10, z: 18, fallen: 'hgss:FLAG_HIDE_ICE_PATH_BOULDER_2_FALLEN' },
  { localId: 2, x: 18, z: 7, fallen: 'hgss:FLAG_HIDE_ICE_PATH_BOULDER_3_FALLEN' },
  { localId: 3, x: 19, z: 19, fallen: 'hgss:FLAG_HIDE_ICE_PATH_BOULDER_4_FALLEN' },
];

/** Script 10015 (scr_seq_0146_015): the boulder lands below. */
export const BOULDER_FELL = 'hgss:scr_seq_0146_015' as Id;

/** The flag that hides the boulder on the floor below, when it stands on its hole. */
export function boulderHole(boulder: { zone: Id; localId: number; x: number; z: number }): Id | null {
  if (boulder.zone !== 'hgss:MAP_ICE_PATH_B1F') return null;
  return (HOLES.find((h) => h.localId === boulder.localId && h.x === boulder.x && h.z === boulder.z)?.fallen as Id | undefined) ?? null;
}
