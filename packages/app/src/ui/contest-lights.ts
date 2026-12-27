/**
 * The contest stage's six turning lights (`contest/results_lights`; decomp ov17_0223F630), in the results' hall and in the
 * visual round's judging. They stand still with reduced motion.
 */
import { reducedMotion } from '@opensinnoh/render/motion';

/** The turning lights: place, cell, 1/65536 of a turn a tick. */
const LIGHTS = [
  { x: 13, y: 172, cell: 1, turn: -0x180 },
  { x: 37, y: 164, cell: 1, turn: 0x300 },
  { x: 64, y: 176, cell: 0, turn: -0x80 },
  { x: 192, y: 176, cell: 0, turn: 0x80 },
  { x: 219, y: 164, cell: 1, turn: -0x300 },
  { x: 243, y: 172, cell: 1, turn: 0x180 },
];

export function stageLights(tick: number, draw: (cell: number, x: number, y: number, angle: number) => void): void {
  const still = reducedMotion().matches;
  for (const l of LIGHTS) draw(l.cell, l.x, l.y, still ? 0 : (tick * l.turn * 2 * Math.PI) / 0x10000);
}
