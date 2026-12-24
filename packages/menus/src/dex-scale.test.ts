import { describe, expect, it } from 'vitest';
import { scaleFrames } from './dex-scale.ts';

const deg = (a: number) => Math.round((a * 180) / Math.PI) + 0;

describe('the weight check', () => {
  it('tips to the heavier side: the trainer is on the right', () => {
    const light = scaleFrames(60, 380).at(-1)!;
    expect(deg(light.angle)).toBe(15);
    expect(light.trainer.y).toBeGreaterThan(light.pokemon.y);
    const heavy = scaleFrames(700, 380).at(-1)!;
    expect(deg(heavy.angle)).toBe(-15);
    expect(heavy.trainer.y).toBeLessThan(heavy.pokemon.y);
  });

  it('close weights rock three degrees each way, twice, and an equal one ends level', () => {
    const frames = scaleFrames(380, 380);
    const angles = frames.map((f) => deg(f.angle));
    expect([Math.min(...angles), Math.max(...angles), angles.at(-1)]).toEqual([-3, 3, 0]);
    // Each round passes level going up and ends on it.
    expect(frames.filter((f, i) => i && f.angle >= 0 && frames[i - 1]!.angle < 0)).toHaveLength(2);
    // Past 4 kg the beam goes straight there.
    expect(scaleFrames(430, 380).every((f) => f.angle <= 0)).toBe(true);
  });

  it('a far heavier Pokémon throws the trainer off the scale, who lands with a shake on the tray', () => {
    const frames = scaleFrames(9500, 380);
    const thrown = Math.min(...frames.map((f) => f.trainer.y - f.trainer.tray[1]));
    expect(thrown).toBe(-128);
    expect(frames.every((f) => f.pokemon.y === f.pokemon.tray[1])).toBe(true);
    expect(frames.slice(-5).map((f) => f.trainer.x - f.trainer.tray[0])).toEqual([2, 2, -2, -2, 0]);
    expect(frames.at(-1)!.trainer.y).toBe(frames.at(-1)!.trainer.tray[1]);
  });
});
