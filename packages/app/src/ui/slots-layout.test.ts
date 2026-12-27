import { expect, it } from 'vitest';
import { H, layoutSlots, MACHINE_Y } from './slots-layout.ts';

it('the slot machine is whole where it can be read, and leaves out the field\'s top on a short view', () => {
  expect(layoutSlots({ width: 1280, height: 800 }, 1)).toEqual({ k: 2, top: 0 });
  expect(layoutSlots({ width: 1180, height: 820 }, 2)).toEqual({ k: 2, top: 0 });
  // Held sideways the whole of it was 1 CSS px a DS px.
  const land = layoutSlots({ width: 524, height: 390 }, 3);
  expect(land.k).toBeCloseTo(4 / 3);
  expect(land.top).toBe(H - 292);
  for (const height of [320, 353, 369]) {
    const { k, top } = layoutSlots({ width: 524, height }, 3);
    expect((H - top) * k).toBeLessThanOrEqual(height + 1e-6);
    expect(MACHINE_Y - top).toBeGreaterThanOrEqual(64);
  }
});
