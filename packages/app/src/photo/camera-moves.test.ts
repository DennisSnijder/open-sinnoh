import { describe, expect, it } from 'vitest';
import { cameraStep, dragged, moved, padStep, pinched } from './camera-moves.ts';

const view = { turn: 0, tilt: 60, zoom: 1, right: 0, away: 0 };
const pad = (axes: number[], pressed: number[] = []) => ({ mapping: 'standard', axes, buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i) })) });

describe('photo mode: moving the camera', () => {
  it('a drag turns the world under the finger', () => {
    expect(dragged(view, 100, 0)).toEqual({ ...view, turn: -20 });
    expect(dragged(view, 0, -50)).toEqual({ ...view, tilt: 50 });
  });
  it('the ground goes with a move, closer in as well', () => {
    expect(moved(view, 48, 0, 48).right).toBeCloseTo(-1);
    expect(moved({ ...view, zoom: 2 }, 96, 0, 48).right).toBeCloseTo(-1);
    expect(moved({ ...view, tilt: 90 }, 0, 48, 48).away).toBeCloseTo(1);
  });
  it('a pinch multiplies the zoom', () => {
    expect(pinched({ ...view, zoom: 2 }, 0.5).zoom).toBe(1);
  });
  it('keys go each way, and back again', () => {
    for (const [there, back] of [['turn-left', 'turn-right'], ['turn-up', 'turn-down'], ['move-left', 'move-right'], ['move-up', 'move-down'], ['in', 'out']] as const) {
      const moved = cameraStep(view, there, 0.1);
      expect(moved).not.toEqual(view);
      const home = cameraStep(moved, back, 0.1);
      for (const k of Object.keys(view) as (keyof typeof view)[]) expect(home[k]).toBeCloseTo(view[k]);
    }
  });
  it('a gamepad: the right stick looks around, the left one moves, the triggers zoom, and a resting one does nothing', () => {
    expect(padStep(view, pad([0.1, -0.1, 0.05, 0]), 0.2, 0.1)).toBe(view);
    expect(padStep(view, pad([0, 0, 1, 0]), 0.2, 0.1).turn).toBeCloseTo(6);
    expect(padStep(view, pad([0, 0, 0, 1]), 0.2, 0.1).tilt).toBeCloseTo(54);
    expect(padStep(view, pad([0, -1, 0, 0]), 0.2, 0.1).away).toBeCloseTo(0.8);
    expect(padStep(view, pad([0, 0, 0, 0], [7]), 0.2, 0.1).zoom).toBeGreaterThan(1);
  });
});
