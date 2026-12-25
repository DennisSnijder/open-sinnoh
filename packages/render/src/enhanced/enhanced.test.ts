import { describe, expect, it } from 'vitest';
import type { Light, Weather, Zone } from '@opensinnoh/contracts';
import { ENHANCED_OFF, ENHANCED_PRESETS, enhancedVisuals, parseEnhanced, setEnhancedVisuals, visualStyleConfig } from './config.ts';
import { glowKind } from './light-sources.ts';
import { placeOf } from './place.ts';
import { goldenAt, gradeAt, nightAt, sunDirection } from './time.ts';

describe('enhanced visuals config', () => {
  it('is off unless asked for', () => {
    expect(enhancedVisuals()).toBeNull();
    expect(parseEnhanced(null)).toBeNull();
    expect(parseEnhanced('')).toBeNull();
  });

  it('parses presets and switches, and rejects unknown ones', () => {
    expect(parseEnhanced('cinematic')).toEqual(ENHANCED_PRESETS.cinematic);
    expect(parseEnhanced('follow,dof')).toMatchObject({ camera: 'follow', dof: true, bloom: false });
    expect(parseEnhanced('cinematic,follow')).toEqual({ ...ENHANCED_PRESETS.cinematic, camera: 'follow' });
    expect(parseEnhanced('follow,subtle')).toEqual({ ...ENHANCED_PRESETS.subtle, camera: 'follow' });
    expect(() => parseEnhanced('dof,lensdirt')).toThrow(/lensdirt/);
  });

  it('keeps a config with nothing on as off', () => {
    setEnhancedVisuals({ ...ENHANCED_PRESETS.subtle, particles: false, bloom: false, grade: false, lamps: false });
    expect(enhancedVisuals()).toBeNull();
    setEnhancedVisuals(ENHANCED_PRESETS.subtle);
    expect(enhancedVisuals()).toEqual(ENHANCED_PRESETS.subtle);
    setEnhancedVisuals(null);
    expect(enhancedVisuals()).toBeNull();
  });
});

describe('the Options visual style', () => {
  it('maps DS, Subtle, Cinematic and the angled camera to configs', () => {
    expect(visualStyleConfig('ds', false, false)).toBeNull();
    expect(visualStyleConfig('ds', true, false)).toMatchObject({ camera: 'follow', bloom: false });
    expect(visualStyleConfig('subtle', false, true)).toMatchObject({ camera: 'off', bloom: true, dof: false, lowPower: true });
    expect(visualStyleConfig('cinematic', false, false)).toMatchObject({ camera: 'off', dof: true, sun: true });
    expect(visualStyleConfig('cinematic', true, false, true)).toEqual({ ...ENHANCED_OFF, camera: 'follow', particles: true, grade: true, lowPower: true });
    expect(visualStyleConfig('subtle', false, true, true)).toEqual({ ...ENHANCED_OFF, particles: true, grade: true, lowPower: true });
    expect(visualStyleConfig('ds', false, false, true)).toBeNull();
  });
});

describe('the kind of place', () => {
  const place = (mapType: Zone['mapType'], o: { hours?: boolean; shade?: boolean; escapeRope?: boolean; battle?: string } = {}) =>
    placeOf(
      { mapType, flags: { bike: true, running: true, fly: false, escapeRope: !!o.escapeRope }, battleBackground: o.battle } as Zone,
      { ...(o.hours ? { schedule: [{}] } : {}) } as Light,
      { ...(o.shade ? { layer: { follow: {} } } : {}) } as Weather,
    );

  it('knows the sky by the light that follows the clock, not by the map type alone', () => {
    expect(place('route', { hours: true })).toBe('open');
    expect(place('cave', { hours: true })).toBe('open'); // a lake
    expect(place('cave')).toBe('cave');
    expect(place('outdoors')).toBe('cave'); // Spear Pillar
    expect(place('town')).toBe('open'); // a mod's town without hours
    expect(place('indoors', { hours: true })).toBe('indoors');
  });

  it('knows woods by the leaves over them', () => {
    expect(place('cave', { hours: true, shade: true })).toBe('woods');
    expect(place('cave', { hours: true, escapeRope: true, battle: 'hgss:BATTLE_BG_FOREST' })).toBe('woods');
    expect(place('cave', { hours: true, battle: 'platinum:BACKGROUND_FOREST' })).toBe('open'); // a lake in the trees
    expect(place('cave', { escapeRope: true, battle: 'platinum:BACKGROUND_CAVE_1' })).toBe('cave');
  });
});

describe('enhanced visuals by the hour', () => {
  it('runs night and golden hour across midnight without jumps', () => {
    expect(nightAt(23.9)).toBe(1);
    expect(nightAt(0)).toBe(1);
    expect(nightAt(12)).toBe(0);
    expect(goldenAt(18)).toBe(1);
    expect(goldenAt(12)).toBe(0);
    for (let h = 0; h < 24; h += 0.25) expect(Math.abs(nightAt(h + 0.25) - nightAt(h))).toBeLessThan(0.15);
  });

  it('puts the sun east in the morning, west in the evening, under the horizon at night', () => {
    expect(sunDirection(6.5).x).toBeGreaterThan(0.9);
    expect(sunDirection(17.5).x).toBeLessThan(-0.9);
    expect(sunDirection(12).y).toBeGreaterThan(0.8);
    expect(sunDirection(23).y).toBeLessThan(0);
  });

  it('grades neutrally when grading and the sun are off', () => {
    expect(gradeAt(18, false, false)).toMatchObject({ gain: [1, 1, 1], saturation: 1, vignette: 0, sunsetAmount: 0 });
    expect(gradeAt(22, true, false).gain[2]).toBeGreaterThan(1);
  });
});

describe('light sources', () => {
  it('finds lamps, signs and windows by their material names', () => {
    for (const name of ['light', 'light_a', 'light2', 'Light', 'c1_lamp01_lm1', 'lamp03', 'c2_light_a_lm4', 'bf_light_lm5']) expect(glowKind(name, ''), name).toBe('lamp');
    for (const name of ['h_mado', 'h_mado_lm5', 'gingamado', 'window01_mat', 'c4_mado']) expect(glowKind(name, ''), name).toBe('window');
    for (const name of ['c1_b01_1', 'pc_door', 'pc_1', 'h_kage_lm3', 'tshadow_lm5', 'allpeak_lm34']) expect(glowKind(name, ''), name).toBeNull();
  });

  it('finds the land lamps with unspoken names by material and texture together', () => {
    expect(glowKind('c1_o02_lm5', 'c1_o02')).toBe('lamp');
    expect(glowKind('c1_o02b_lm6', 'c1_o02b')).toBe('lamp');
    expect(glowKind('lambert14', 'r206_cy6')).toBe('lamp');
    // The cycling road's centre dashes share the lamp heads' texture; another `lambert14` is not a lamp.
    expect(glowKind('r206_cy6_lm8', 'r206_cy6')).toBeNull();
    expect(glowKind('lambert14_lm3', 'c5_base_a')).toBeNull();
  });

  it('finds window panes by the DS light only they take, whatever they are called', () => {
    expect(glowKind('light', 't1_h01', 0b0100)).toBe('window');
    expect(glowKind('c1_b01_4', 'c1_b01_4', 0b0100)).toBe('window');
    expect(glowKind('light_a', 'pcloof', 0b1000)).toBeNull();
    expect(glowKind('ko_pole_', 'ko_pole', 0b0001)).toBe('lamp');
  });

  it('leaves out the parts named as lights that are none', () => {
    // The Poké Mart's and the Pokémon Center's roof trims; another texture under the same name stays a light.
    expect(glowKind('light2', 'fsloof')).toBeNull();
    expect(glowKind('light2_lm3', 'fsloof')).toBeNull();
    expect(glowKind('light_a', 'pcloof')).toBeNull();
    expect(glowKind('light_a', 'fsloof')).toBe('lamp');
  });
});
