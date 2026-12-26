import { describe, expect, it } from 'vitest';
import { BED_SHIFT, setBedShift, WATER, waterOf } from './water.ts';

describe('water', () => {
  it('is known by its material, with or without what the importers add to the name', () => {
    expect(['sea', 'im:asasea_lm3', 'river', 'lake_lm2', 'pond_un'].map(waterOf)).toEqual([WATER.sea, WATER.sea, WATER.river, WATER.still, WATER.bed]);
    // Banks, foam and the see-through sheets over a bed are none.
    expect(['seaside3', 'searock', 'pond_line', 'puddle', 'puddle_un2', 'grass'].map(waterOf)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('moves a pond’s bed only under a camera that is not the DS’s', () => {
    setBedShift(-55, -55);
    expect(BED_SHIFT.value.length()).toBeCloseTo(0);
    setBedShift(-34, -55);
    // To the north by what that camera sees farther; photo mode's turned one sees farther to the side.
    expect(BED_SHIFT.value.x).toBeCloseTo(0);
    expect(BED_SHIFT.value.y).toBeLessThan(-10);
    setBedShift(-55, -55, 45);
    expect(BED_SHIFT.value.x).toBeLessThan(-10);
    expect(BED_SHIFT.value.y).toBeGreaterThan(0);
    setBedShift(-55, -55);
  });
});
