import { describe, expect, it } from 'vitest';
import { DANCE_BUTTON, danceLayout, LINE_H, LINE_Y } from './contest-dance-layout.ts';

/** Rooms (CSS px less the touch controls and the HUD's row), their device pixel ratio, and the dancers' scale in CSS px. */
const ROOMS: [string, number, number, number, number][] = [
  ['desktop 1280×720', 1280, 720, 1, 3],
  ['desktop 1440×900', 1440, 900, 1, 4],
  ['desktop 1920×1080', 1920, 1080, 1, 5],
  ['ultrawide', 3440, 1440, 1, 7],
  ['window 1024×768', 1024, 768, 1, 3],
  ['phone 390×844', 390, 572, 3, 5 / 3],
  ['phone 390×844, no controls', 390, 784, 3, 5 / 3],
  ['small phone', 320, 296, 2, 1],
  ['phone on its side', 524, 390, 3, 5 / 3],
  ['phone on its side, notched', 440, 369, 3, 4 / 3],
  ['phone on its side, no controls', 844, 390, 3, 2],
  ['tablet', 768, 700, 2, 3],
];

describe('the dance in one picture', () => {
  it.each(ROOMS)('%s: large dancers, the line across, the buttons in the room and off the dancers', (_, width, height, dpr, scale) => {
    const [W, H] = [width * dpr, height * dpr];
    const { stage, line, pad, text } = danceLayout(W, H);
    expect(stage.k / dpr).toBeCloseTo(scale, 3);
    for (const n of [stage.k, line.k, pad.k, text, stage.x, stage.y, line.x, line.top, ...pad.at.flatMap((b) => [b.x, b.y])]) expect(Number.isInteger(n)).toBe(true);
    // The dancers' columns in the room, their floor on the line; at most two of the stage's rows cut.
    expect(stage.x + 11 * stage.k).toBeGreaterThanOrEqual(0);
    expect(stage.x + 245 * stage.k).toBeLessThanOrEqual(W);
    expect(stage.y + LINE_Y * stage.k).toBe(line.top);
    expect(stage.y).toBeGreaterThanOrEqual(-2 * stage.k);
    // The line in the room, at least three quarters of the dancers' size.
    expect(line.bottom - line.top).toBe(LINE_H * line.k);
    expect(line.x).toBeGreaterThanOrEqual(0);
    expect(line.k).toBeGreaterThanOrEqual(stage.k * 0.75);
    expect(line.bottom).toBeLessThanOrEqual(H);
    // The buttons: at least half the dancers' size, in the room, apart, and beside the dancers or under the line.
    expect(pad.k * 2).toBeGreaterThanOrEqual(stage.k);
    pad.at.forEach((b, i) => {
      const [w, h] = [DANCE_BUTTON.w * pad.k, DANCE_BUTTON.h * pad.k];
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + w).toBeLessThanOrEqual(W);
      expect(b.y + h).toBeLessThanOrEqual(H);
      if (b.y < line.bottom) expect(b.x >= stage.x + 245 * stage.k && b.y >= 0 && b.y + h <= line.top).toBe(true);
      for (const o of pad.at.slice(i + 1)) expect(Math.abs(o.x - b.x) >= w || Math.abs(o.y - b.y) >= h).toBe(true);
    });
  });

  it('keeps the DS diamond where there is room, and a row left, front, up, right where not', () => {
    const wide = danceLayout(1280, 720).pad.at;
    const [up, front, left, right] = wide as [(typeof wide)[0], (typeof wide)[0], (typeof wide)[0], (typeof wide)[0]];
    expect(up.y < left.y && left.y === right.y && right.y < front.y && left.x < up.x && up.x === front.x && front.x < right.x).toBe(true);
    const row = danceLayout(524 * 3, 390 * 3).pad.at;
    expect(new Set(row.map((b) => b.y)).size).toBe(1);
    expect([2, 1, 0, 3].map((dir) => row[dir]!.x)).toEqual(row.map((b) => b.x).sort((a, b) => a - b));
  });
});
