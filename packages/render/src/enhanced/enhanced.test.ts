import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Light, Weather, Zone } from '@opensinnoh/contracts';
import { easeSteps, ENHANCED_OFF, ENHANCED_PRESETS, enhancedVisuals, parseEnhanced, setEnhancedVisuals, visualStyleConfig } from './config.ts';
import { caveLight, glowKind } from './light-sources.ts';
import { endsHeld, isCavern, placeOf } from './place.ts';
import { feetOnGround, footings } from '../billboard.ts';
import { fallAt, fallByLamps, lay, shows } from './cast-shadows.ts';
import { lampsOf } from './lamp-light.ts';
import { GLINT_SHEET, noiseTexture } from './noise.ts';
import { particleKinds } from './particles.ts';
import { ashAt, goldenAt, gradeAt, nightAt, skyAt, sunDirection, sunSide, woodsAt } from './time.ts';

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
    setEnhancedVisuals({ ...ENHANCED_OFF, lowPower: true });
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
  });

  it('eases in stages, the mirror and the blur first, down to the colour, the particles and the shadows', () => {
    const last = { ...ENHANCED_OFF, particles: true, grade: true, casts: true, lowPower: true };
    expect(easeSteps('cinematic', false)).toBe(3);
    expect(visualStyleConfig('cinematic', false, false, 1)).toEqual({ ...ENHANCED_PRESETS.cinematic, dof: false, water: 'glints' });
    expect(visualStyleConfig('cinematic', false, false, 2)).toMatchObject({ lowPower: true, ao: false, sun: false, clouds: false, bloom: true, pools: 1, woods: true, water: 'glints' });
    expect(visualStyleConfig('cinematic', true, false, 3)).toEqual({ ...last, camera: 'follow' });
    // A phone never drew the mirror: its first stage is the blur.
    expect(easeSteps('cinematic', true)).toBe(3);
    expect(visualStyleConfig('cinematic', false, true, 1)).toMatchObject({ dof: false, ao: true });
    // A cave's dark and a battle's light go last, and only Cinematic has them.
    expect([0, 1, 2, 3].map((n) => visualStyleConfig('cinematic', false, true, n)!.battles)).toEqual([true, true, true, false]);
    expect(visualStyleConfig('subtle', false, false)!.battles).toBe(false);
    expect([0, 1, 2, 3].map((n) => visualStyleConfig('cinematic', false, true, n)!.caves)).toEqual([true, true, true, false]);
    expect(visualStyleConfig('subtle', false, false)!.caves).toBe(false);
    // Stages that take nothing from a style are none.
    expect(easeSteps('subtle', false)).toBe(2);
    expect(easeSteps('subtle', true)).toBe(1);
    expect(visualStyleConfig('subtle', false, true, 1)).toEqual(last);
    expect(easeSteps('ds', true)).toBe(1);
    expect(visualStyleConfig('ds', false, false, 1)).toBeNull();
  });
});

describe('the kind of place', () => {
  const place = (mapType: Zone['mapType'], o: { hours?: boolean; shade?: boolean; falls?: boolean; escapeRope?: boolean; battle?: string } = {}) =>
    placeOf(
      { mapType, flags: { bike: true, running: true, fly: false, escapeRope: !!o.escapeRope }, battleBackground: o.battle } as Zone,
      { ...(o.hours ? { schedule: [{}] } : {}) } as Light,
      { ...(o.shade ? { layer: { follow: {} } } : {}), ...(o.falls ? { particles: { kind: 'ash' } } : {}) } as Weather,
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
    // Stark Mountain's ash lies over the ground as the leaves do, and falls.
    expect(place('route', { hours: true, shade: true, falls: true })).toBe('open');
    expect(place('cave', { hours: true, escapeRope: true, battle: 'hgss:BATTLE_BG_FOREST' })).toBe('woods');
    expect(place('cave', { hours: true, battle: 'platinum:BACKGROUND_FOREST' })).toBe('open'); // a lake in the trees
    expect(place('cave', { escapeRope: true, battle: 'platinum:BACKGROUND_CAVE_1' })).toBe('cave');
  });

  it('knows a cave of rock from the other maps without a sky', () => {
    const zone = (mapType: Zone['mapType'], battleBackground: string) => ({ mapType, battleBackground }) as Zone;
    expect(isCavern(zone('cave', 'platinum:BACKGROUND_CAVE_2'), 'cave')).toBe(true);
    expect(isCavern(zone('cave', 'platinum:BACKGROUND_INDOORS_1'), 'cave')).toBe(false); // the Old Chateau
    expect(isCavern(zone('outdoors', 'platinum:BACKGROUND_CAVE_1'), 'cave')).toBe(false); // Spear Pillar
    expect(isCavern(zone('cave', 'platinum:BACKGROUND_CAVE_1'), 'open')).toBe(false);
  });

  it("stops the view at the map's end under the sky and in a cave whose emptiness shows through a haze", () => {
    const haze = (under?: boolean) => ({ layer: { alpha: 0.5, under } }) as unknown as Weather;
    expect(endsHeld('open', {} as Weather, true)).toBe('all');
    expect(endsHeld('woods', haze(), true)).toBe('all');
    expect(endsHeld('cave', haze(), true)).toBe('all'); // Victory Road's foggy room
    expect(endsHeld('cave', {} as Weather, true)).toBe(null);
    expect(endsHeld('cave', haze(true), true)).toBe(null);
    expect(endsHeld('indoors', haze(), true)).toBe('sides'); // the Lost Tower
    expect(endsHeld('indoors', {} as Weather, false), 'without the room camera').toBe(null);
  });
});

describe('what is in the air', () => {
  const fair = { fair: true, particles: false, ash: 0 };
  const names = (place: Parameters<typeof particleKinds>[0], hour: number, weather = fair) => particleKinds(place, 'route', hour, weather).map((k) => (k.over ? `${k.name} over ${k.over}` : k.name));

  it('is leaves by day and fireflies at night, over green things alone but in the woods', () => {
    expect(names('open', 12)).toEqual(['pollen over green', 'leaves over green']);
    expect(names('open', 23)).toEqual(['fireflies over green']);
    expect(names('woods', 23)).toEqual(['fireflies']);
    expect(names('indoors', 12)).toEqual(['dust']);
  });

  it('is nothing in rain or snow, and embers over the lava in falling ash', () => {
    for (const hour of [12, 23]) {
      expect(names('open', hour, { fair: false, particles: true, ash: 0 })).toEqual([]);
      expect(names('open', hour, { fair: false, particles: true, ash: 1 })).toEqual(['embers over lava']);
    }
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

  it("lets the sun's light in from outside the frame at any hour and shape, right in the morning, left in the evening, without a jump", () => {
    for (const aspect of [390 / 844, 4 / 3, 16 / 9, 21 / 9]) {
      let last = sunSide(5, aspect);
      for (let h = 5; h < 20; h += 1 / 60) {
        const side = sunSide(h, aspect);
        expect(Math.max(Math.abs(side.x), Math.abs(side.y))).toBeCloseTo(0.75, 9);
        expect(Math.hypot(side.x - last.x, side.y - last.y)).toBeLessThan(0.05);
        last = side;
      }
      expect(sunSide(6.2, aspect).x).toBeCloseTo(0.75, 9);
      expect(sunSide(18, aspect)).toMatchObject({ x: -0.75 });
      expect(Math.abs(sunSide(18, aspect).y)).toBeLessThan(0.01);
    }
  });

  it('falling ash is a warm haze at every hour, dark at night', () => {
    for (const hour of [0, 6, 12, 18, 22]) expect(ashAt(hour)[0]).toBeGreaterThan(ashAt(hour)[2] * 1.3);
    expect(ashAt(0)[0]).toBeLessThan(ashAt(12)[0] / 2);
  });

  it('grades neutrally when grading and the sun are off', () => {
    expect(gradeAt(18, false, false)).toMatchObject({ gain: [1, 1, 1], saturation: 1, vignette: 0, sunsetAmount: 0 });
    expect(gradeAt(22, true, false).gain[2]).toBeGreaterThan(1);
    // Midday is as bright as the DS's, and only its full greens are calmed; the night has none to calm.
    const noon = gradeAt(12, true, false);
    expect(noon.calm).toBe(1);
    expect(noon.exposure).toBeGreaterThanOrEqual(1);
    expect(noon.vignette).toBeLessThan(0.15);
    expect(gradeAt(23, true, false).calm).toBe(0);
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

  it('takes what a model says a material is before its name', () => {
    expect(glowKind('fire', 'fire.png', 0, 'lamp')).toBe('lamp');
    expect(glowKind('lamp03', '', 0b0100, 'window')).toBe('window');
  });
});

describe("a cave's own lights", () => {
  it('finds the ways out, the passages and the crystals', () => {
    for (const [material, texture] of [['dun_light_lm2', 'dun_light'], ['dun01', 'dun_light'], ['chole_light', ''], ['light', '']] as const) expect(caveLight(material, texture), material).toBe('daylight');
    expect(caveLight('ent_lm1', 'dun_ent2')).toBe('passage');
    expect(caveLight('crystal', 'crystal')).toBe('crystal');
    for (const name of ['dun_wall', 'lightstone', 'fice_a']) expect(caveLight(name, name), name).toBeNull();
  });

  it('light the ground around them, whatever their material is by night', () => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(16, 16).rotateX(-Math.PI / 2));
    Object.assign(mesh.userData, { glow: 'lamp', cave: 'daylight' });
    const [light, ...more] = lampsOf(mesh, new THREE.Color(1, 1, 1));
    expect(more).toEqual([]);
    expect(light!.at.y).toBeGreaterThan(0);
    // Daylight is not warm, and a mod's own lamp stays its lamp.
    expect(light!.color.b).toBeGreaterThan(light!.color.r);
    mesh.userData.said = true;
    expect(lampsOf(mesh, new THREE.Color(1, 1, 1))[0]!.color.b).toBeLessThan(light!.color.b);
  });
});

describe('lamps that light the street', () => {
  /** An upright rectangle of two triangles, `w` × `h` at (x, y, z), facing `south` (+z) or up. */
  const mesh = (glow: 'lamp' | 'window' | 'lava', rects: [number, number, number, number, number][], up = false) => {
    const p: number[] = [];
    for (const [x, y, z, w, h] of rects) {
      const c = up ? [[x, y, z + h], [x + w, y, z + h], [x + w, y, z], [x, y, z]] : [[x, y, z], [x + w, y, z], [x + w, y + h, z], [x, y + h, z]];
      for (const i of [0, 1, 2, 0, 2, 3]) p.push(...c[i]!);
    }
    const m = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)));
    m.userData.glow = glow;
    return m;
  };
  const white = new THREE.Color(1, 1, 1);

  it('takes the faces of one lamp as one light at its head, and lamps apart as two', () => {
    const [a, b, ...more] = lampsOf(mesh('lamp', [[0, 0, 0, 10, 40], [0, 0, 4, 10, 40], [100, 0, 0, 10, 40]]), white);
    expect(more).toEqual([]);
    expect(a!.at.toArray()).toEqual([5, 32, 2]);
    expect(b!.at.x).toBe(105);
    expect(a!.facing.length()).toBe(0);
    expect(a!.color.b).toBeLessThan(a!.color.r);
  });

  it('a small point of light (a roof beacon) reaches less far', () => {
    const [small, lamp] = [lampsOf(mesh('lamp', [[0, 60, 0, 4, 4]]), white)[0]!, lampsOf(mesh('lamp', [[0, 0, 0, 10, 40]]), white)[0]!];
    expect(small.radius).toBeLessThan(lamp.radius / 2);
    expect(small.color.r).toBeLessThan(lamp.color.r / 2);
  });

  it('a pool of lava shines from all over it, over the edge of its pit, too wide for shadows', () => {
    expect(glowKind('magma_lm2', 'magma')).toBe('lava');
    const lights = lampsOf(mesh('lava', [[-56, 0, -64, 112, 128]], true), white);
    expect(lights.map((l) => [l.at.x, l.at.z])).toEqual([[-28, -32], [28, -32], [-28, 32], [28, 32]]);
    for (const l of lights) {
      expect(l.at.y).toBeGreaterThan(24);
      expect(l.wide).toBe(true);
      expect(l.color.r).toBeGreaterThan(l.color.b * 5);
    }
  });

  it('a window shines the way it faces, a skylight on nothing', () => {
    const [w] = lampsOf(mesh('window', [[0, 20, 50, 16, 12]]), white);
    expect(w!.facing.toArray()).toEqual([0, 1]);
    expect(w!.at.z).toBeGreaterThan(50);
    expect(lampsOf(mesh('window', [[0, 20, 50, 16, 12]], true), white)).toEqual([]);
  });
});

describe('shadows in their own shape', () => {
  const at = new THREE.Vector3(0, 0, 0);
  const lamp = (x: number) => ({ at: new THREE.Vector3(x, 30, 0), color: new THREE.Color(1, 0.8, 0.5), radius: 96, facing: new THREE.Vector2() });

  it('fall away from the sun, long at dusk and short at noon', () => {
    for (const hour of [7, 9, 12, 15, 18]) {
      const sun = sunDirection(hour);
      const { away } = fallAt(hour);
      expect(away.x * sun.x + away.y * sun.z, String(hour)).toBeLessThan(0);
    }
    for (const hour of [9, 10, 11, 11.8, 12.2, 13, 14, 16]) expect(shows(fallAt(hour)), `at ${hour} it lies beside the character`).toBe(1);
    expect(shows(fallAt(12)), 'it changes sides at noon').toBe(0);
    expect(fallAt(11).away.x * fallAt(13).away.x).toBeLessThan(0);
    expect(fallAt(17.8).away.length()).toBeGreaterThan(fallAt(12).away.length() * 2);
  });

  it('turn away from the nearest lamp at night, and fade between two', () => {
    const sky = fallAt(23);
    expect(fallByLamps(at, sky, [], 1)).toBe(sky);
    expect(fallByLamps(at, sky, [lamp(-20)], 1).away.x).toBeGreaterThan(0.3);
    expect(fallByLamps(at, sky, [lamp(20)], 1).away.x).toBeLessThan(-0.3);
    expect(shows(fallByLamps(at, sky, [lamp(20), lamp(-20)], 1)), 'midway the round one stays').toBe(0);
    expect(shows(fallByLamps(at, sky, [lamp(20)], 1))).toBe(1);
    expect(fallByLamps(at, sky, [lamp(400)], 1)).toBe(sky);
    expect(fallByLamps(at, sky, [lamp(-20)], 1).alpha).toBeGreaterThan(sky.alpha);
  });

  it('measure what each frame stands on', () => {
    // Two frames of 4×4: feet on row 2 (one empty row under them), and nothing drawn at all.
    const rgba = new Uint8Array(8 * 4 * 4);
    rgba[(2 * 8 + 1) * 4 + 3] = 255;
    expect(footings(rgba, 8, 4, 4)).toEqual([{ empty: 1, reach: 0.5 }, { empty: 0, reach: 0.5 }]);
  });

  it('keep their slant from step to step: a stride and a stand count the same reach', () => {
    const rgba = new Uint8Array(8 * 4 * 4);
    const feet = (...at: number[]) => at.forEach((x) => (rgba[(3 * 8 + x) * 4 + 3] = 255));
    feet(1, 2); // standing: feet together
    feet(4, 7); // striding: feet apart
    expect(footings(rgba, 8, 4, 4).map((f) => f.reach)).toEqual([1.5, 1.5]);
  });

  // The DS camera looks down more steeply than the angled one; big Pokémon have frames of 64.
  it.each([[50, 32, 4], [50, 64, 9], [30, 32, 4], [30, 64, 0]])('start at the feet, whichever way they fall (camera %i° down, %i px, %i empty rows)', (pitch, size, empty) => {
    const camera = new THREE.PerspectiveCamera(20, 4 / 3, 10, 2000);
    const at = new THREE.Vector3(40, 0, -30);
    const down = (pitch * Math.PI) / 180;
    camera.position.set(0, Math.sin(down) * 600, Math.cos(down) * 600);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const anchor = at.clone().setZ(at.z + 6);
    const px = 360 / Math.tan((10 * Math.PI) / 180) / 600;
    const onScreen = (p: THREE.Vector3) => p.clone().project(camera).y * 360;
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const soles = onScreen(anchor.clone().addScaledVector(up, empty));
    const caster = { key: '', texture: new THREE.Texture(), at, size, footing: { empty, reach: size / 4 }, feet: feetOnGround(camera, anchor, empty), visible: true, fade: 1, round: new THREE.Object3D() };
    for (let turn = 0; turn < 8; turn++)
      for (const long of [0.45, 1.7]) {
        const away = new THREE.Vector2(Math.sin((turn * Math.PI) / 4), Math.cos((turn * Math.PI) / 4)).multiplyScalar(long);
        const corners = new THREE.BufferAttribute(new Float32Array(12), 3);
        lay(corners, caster, away, () => 0);
        // Nor does either end of the feet leave its shadow.
        expect(Math.abs(corners.getZ(1) - corners.getZ(0)) / 4).toBeLessThanOrEqual(3.01);
        const at = (i: number) => new THREE.Vector3().fromBufferAttribute(corners, i);
        const [foot, head] = [at(0).add(at(1)).divideScalar(2), at(2).add(at(3)).divideScalar(2)];
        const first = foot.lerp(head, empty / size);
        // The first filled row lies a pixel or two up in the feet, never under them: no ground shows between.
        const over = (onScreen(first) - soles) / px;
        expect(over, `${turn} ${long}`).toBeGreaterThan(0.5);
        expect(over, `${turn} ${long}`).toBeLessThan(2.5);
      }
  });

  it('climb a slope, and go on flat over the edge of a bank', () => {
    const at = new THREE.Vector3(806, 16, 584);
    const caster = { key: '', texture: new THREE.Texture(), at, size: 32, footing: { empty: 4, reach: 8 }, feet: at.clone().setZ(586), visible: true, fade: 1, round: new THREE.Object3D() };
    const heights = (ground: (x: number) => number) => {
      const corners = new THREE.BufferAttribute(new Float32Array(12), 3);
      lay(corners, caster, new THREE.Vector2(1.7, 0), (x) => ground(x));
      return [0, 1, 2, 3].map((i) => corners.getY(i) - 1.2);
    };
    // Lake Verity's water begins at x 800, 8 units down; the feet end of the shadow reaches over it.
    for (const y of heights((x) => (x <= 800 ? 8 : 16))) expect(y).toBeCloseTo(16, 4);
    const [foot, , head] = heights((x) => 16 + (x - 806) / 6);
    expect(foot).toBeLessThan(16);
    expect(head).toBeGreaterThan(22);
  });

  it('a window lights nobody behind its wall', () => {
    const behind = { ...lamp(0), at: new THREE.Vector3(0, 30, 20), facing: new THREE.Vector2(0, 1) };
    const sky = fallAt(23);
    expect(fallByLamps(at, sky, [behind], 1)).toBe(sky);
  });
});

describe('light by the hour', () => {
  it('water is bluest and darkest at night, and rain takes the glints', () => {
    const lum = (c: readonly number[]) => c[0]! + c[1]! + c[2]!;
    expect(lum(skyAt(23, 0).sky)).toBeLessThan(lum(skyAt(12, 0).sky) / 2);
    expect(skyAt(17.5, 0).glint[0]).toBeGreaterThan(skyAt(17.5, 0).glint[2]);
    expect(skyAt(12, 1).glint).toEqual([0, 0, 0]);
  });

  it('woods end in green by day and blue by night, never pale', () => {
    const [day, night] = [woodsAt(12).haze, woodsAt(23).haze];
    expect(Math.max(...day)).toBe(day[1]);
    expect(Math.max(...night)).toBe(night[2]);
    for (let h = 0; h < 24; h++) expect(Math.max(...woodsAt(h).haze)).toBeLessThan(0.45);
  });

  it('draws the same patches on every run', () => {
    expect(noiseTexture().image.data).toEqual(noiseTexture().image.data);
  });

  it("the glints' sheets on water have no edges along the map's own lines", () => {
    // Route 213 at sunset: the sheets stopped at upright edges and left a bare rectangle around the player.
    const image = noiseTexture().image as unknown as { data: Uint8Array; width: number };
    const texel = (x: number, y: number, c: number) => image.data[(((y % 256) + 256) % 256) * image.width * 4 + (((x % 256) + 256) % 256) * 4 + c]! / 255;
    const sheet = (x: number, z: number) => {
      const [cos, sin] = GLINT_SHEET.turn;
      const [u, v] = [((x * cos + z * sin) / GLINT_SHEET.across) * 256 - 0.5, ((z * cos - x * sin) / GLINT_SHEET.across) * 256 - 0.5];
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const smooth = (c: number) => THREE.MathUtils.lerp(THREE.MathUtils.lerp(texel(i, j, c), texel(i + 1, j, c), u - i), THREE.MathUtils.lerp(texel(i, j + 1, c), texel(i + 1, j + 1, c), u - i), v - j);
      return THREE.MathUtils.smoothstep(THREE.MathUtils.lerp(smooth(0), smooth(1), GLINT_SHEET.fine), ...GLINT_SHEET.edge);
    };
    let [covered, edges, along] = [0, 0, 0];
    const size = 1000, step = 5;
    for (let z = 0; z < size; z += step)
      for (let x = 0; x < size; x += step) {
        covered += sheet(x, z);
        const [dx, dz] = [Math.abs(sheet(x + 4, z) - sheet(x - 4, z)), Math.abs(sheet(x, z + 4) - sheet(x, z - 4))];
        if (Math.hypot(dx, dz) < 0.2) continue;
        edges++;
        if (Math.min(dx, dz) < 0.18 * Math.max(dx, dz)) along++;
      }
    // Glints on some two fifths of the water, and edges that run every way: near a quarter of all directions lie this close to a line.
    expect(covered / (size / step) ** 2).toBeCloseTo(0.4, 1);
    expect(along / edges).toBeLessThan(0.23);
  });
});
