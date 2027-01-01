/** The timing of the field effects that come from the ROM's own animations. */
import { describe, expect, it } from 'vitest';
import type { FieldEffect, TextureAnimation } from '@opensinnoh/contracts';
import { ROM, romSlice } from '../rom.ts';

describe.skipIf(!ROM)('the field effects of the ROM (OPENSINNOH_NDS_ROM)', () => {
  const list = <T>(name: 'fieldEffects' | 'textureAnimations' | 'sprites') => romSlice().pack.registries[name] as unknown as T[];
  const effect = (name: string) => list<FieldEffect>('fieldEffects').find((e) => e.name === name)?.animations;

  it('last as long as on the DS', () => {
    expect(effect('UG_SMOKE')).toMatchObject({ smoke: { ticks: 13 } });
    expect(effect('UG_DRILL')).toMatchObject({ drill: { ticks: 46 } });
    expect(effect('WATERFALL_START')).toMatchObject({ start: { ticks: 16 } });
    expect(effect('WATERFALL_RIDE')).toMatchObject({ ride: { ticks: 16, loop: true } });
  });

  it("the berry plant's sparkle plays five times over, the third and fourth twice as fast", () => {
    const name = 'platinum:SPRITE_FLDEFF_BERRY_GROWTH_SPARKLE';
    const sprite = list<{ id: string; animations: Record<string, { ticks: number }[]> }>('sprites').find((s) => s.id === name)!;
    const ticks = sprite.animations.sparkle!.map((f) => f.ticks);
    expect(ticks.reduce((a, b) => a + b)).toBe(41);
    expect(ticks).toEqual([5, 6, 4, 6, 2, 3, 2, 3, 4, 6]);
  });

  it("the dust of Veilstone Gym's tyres fades out with their rubber", () => {
    const fades = list<TextureAnimation>('textureAnimations').filter((a) => a.id.startsWith('platinum:TEXANIM_FLDEFF_112_') && a.kind === 'alpha');
    expect(fades.map((a) => a.kind === 'alpha' && a.material).sort()).toEqual(['hahen1', 'hahen2', 'lambert3', 'lambert6']);
    for (const a of fades) expect(a.kind === 'alpha' && [a.alpha[0], a.alpha.length, a.alpha.at(-1)]).toEqual([31, 45, 0]);
  });
});
