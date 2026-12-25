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
    expect(BED_SHIFT.value).toBeCloseTo(0);
    setBedShift(-34, -55);
    expect(BED_SHIFT.value).toBeGreaterThan(10);
    setBedShift(-55, -55);
  });
});
