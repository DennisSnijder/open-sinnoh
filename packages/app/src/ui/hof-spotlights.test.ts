import { expect, it } from 'vitest';
import { confettiQuads } from './hof-confetti.ts';
import { spotlightAngle } from './hof-spotlights.ts';
import { bikePose } from './credits-bike.ts';
import type { Ui2dAnimation } from '@opensinnoh/contracts';

it('reverses a spotlight on the VBlank crossing, keeping its fractional overshoot', () => {
  expect(spotlightAngle(20, 0.75, 200)).toBe(170);
  expect(spotlightAngle(20, 0.75, 201)).toBe(169.25);
  expect(spotlightAngle(20, 0.75, 414)).toBe(9.5);
  expect(spotlightAngle(20, 0.75, 415)).toBe(10.25);
});

it('replays cosmetic bike glances identically without touching game state', () => {
  const animation = (ticks: number): Ui2dAnimation => ({ mode: 'forward', loopStart: 0, frames: [{ cell: 0, ticks }] });
  const data = [animation(8), animation(180), animation(4)];
  const poses = Array.from({ length: 300 }, (_, frame) => bikePose(data, frame));
  expect(poses.slice(0, 60).every(p => p.sequence === 0 && p.eyes === null)).toBe(true);
  expect(new Set(poses.filter(p => p.sequence === 1).map(p => p.eyes))).toEqual(new Set([0, 1]));
  expect(bikePose(data, 170)).toEqual(poses[170]);
  expect(bikePose(data, 0)).toEqual(poses[0]);
});

it('drops 48 confetti quads from above the screen and starts each again a screen higher', () => {
  const box = (step: number) => confettiQuads(step).map((q) => [0, 1].map((k) => q.corners.reduce((sum, c) => sum + c[k]!, 0) / 4) as [number, number]);
  const [first, next, later] = [box(0), box(1), box(400)];
  expect(first).toHaveLength(48);
  expect(first.every(([x, y]) => x > -10 && x < 256 && y < 10)).toBe(true);
  next.forEach(([x, y], i) => {
    expect(x).toBeCloseTo(first[i]![0], 6);
    expect(y - first[i]![1]).toBeCloseTo((85 / 4096) * 96, 6);
  });
  // 8192 units of fall, always on the screen or just above it.
  expect(later.every(([, y]) => y > -10 && y < 202)).toBe(true);
  // They tumble, and never look darker than their own colour.
  const area = (q: { corners: [number, number][] }) => Math.abs(q.corners.reduce((sum, [x, y], i) => sum + x * q.corners[(i + 1) % 4]![1] - q.corners[(i + 1) % 4]![0] * y, 0)) / 2;
  const areas = Array.from({ length: 60 }, (_, i) => area(confettiQuads(i)[0]!));
  expect(Math.max(...areas)).toBeGreaterThan(80);
  expect(Math.min(...areas)).toBeLessThan(25);
  expect(confettiQuads(7)[0]!.color.every((c, i) => c >= [16, 28, 21][i]! && c <= 31)).toBe(true);
});
