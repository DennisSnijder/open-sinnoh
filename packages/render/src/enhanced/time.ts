/**
 * The enhanced look by the hour (0..24, fractional): continuous curves, unlike the DS area light, which switches
 * template at a few fixed times. The DS light still does its own switch underneath.
 */

type Key = [hour: number, ...values: number[]];

/** Piecewise-linear over the day, wrapping at 24. */
function curve(keys: readonly Key[], hour: number): number[] {
  const h = ((hour % 24) + 24) % 24;
  for (let i = 0; i < keys.length; i++) {
    const a = keys[i]!;
    const b = keys[(i + 1) % keys.length]!;
    const end = b[0] <= a[0] ? b[0] + 24 : b[0];
    const at = h < a[0] ? h + 24 : h;
    if (at >= a[0] && at <= end) {
      const t = end === a[0] ? 0 : (at - a[0]) / (end - a[0]);
      return a.slice(1).map((v, k) => v + (b[k + 1]! - v) * t);
    }
  }
  throw new Error(`enhanced: no curve key around hour ${hour}`);
}

/** 0 by day, 1 at night. */
export function nightAt(hour: number): number {
  return curve([[0, 1], [4.5, 1], [6.5, 0], [18.5, 0], [20.5, 1]], hour)[0]!;
}

/** Golden hour: 0 most of the day, 1 at the low sun of dawn and sunset. */
export function goldenAt(hour: number): number {
  return curve([[0, 0], [5, 0], [6.2, 1], [8, 0], [15.5, 0], [18, 1], [19.6, 0]], hour)[0]!;
}

/**
 * Where the sun is (unit vector, world: +x east, +z south, the camera's side): east at 06:00, south at noon, west at
 * 18:00, low at both ends, under the horizon at night (y < 0).
 */
export function sunDirection(hour: number): { x: number; y: number; z: number } {
  const a = ((hour - 6) / 12) * Math.PI;
  const elevation = Math.sin(a) * 62 * (Math.PI / 180) + 0.1;
  const flat = Math.cos(elevation);
  return { x: Math.cos(a) * flat, y: Math.sin(elevation), z: Math.max(0.15, Math.sin(a)) * flat };
}

/** How far from the frame's middle the light comes in, in the frame's sides: half of one is its edge. */
const SUN_OFF = 0.75;
/** How high the light's side climbs toward noon, against how far it goes across. */
const SUN_CLIMB = 0.35;

/**
 * Where the sun's light comes into a view `aspect` wide, from its middle in its sides (+x right, +y up): from the right
 * in the morning, over the top to the left in the evening, always outside the frame. By the hour alone. The sun itself
 * stands behind a camera that looks down to the north, near the point opposite the middle around noon: projected, it
 * came into the picture then, and swung with every change of the camera's angle.
 */
export function sunSide(hour: number, aspect: number): { x: number; y: number } {
  const a = ((hour - 6) / 12) * Math.PI;
  const [x, y] = [Math.cos(a), Math.sin(a) * SUN_CLIMB * aspect];
  const out = SUN_OFF / Math.max(Math.abs(x), Math.abs(y));
  return { x: x * out, y: y * out };
}

type Rgb = [number, number, number];
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** What water shows of the sky, and the sun's or the moon's glint on it. `rain` dulls both. */
export function skyAt(hour: number, rain: number): { sky: Rgb; glint: Rgb } {
  const [night, golden] = [nightAt(hour), goldenAt(hour)];
  const sky = mix(mix([0.68, 0.84, 1], [1, 0.8, 0.64], golden), [0.2, 0.26, 0.5], night);
  const glint = mix(mix([0.62, 0.7, 0.74], [0.75, 0.56, 0.32], golden), [0.34, 0.42, 0.62], night);
  return { sky: mix(sky, night > 0.5 ? [0.24, 0.28, 0.42] : [0.6, 0.7, 0.82], rain), glint: mix(glint, [0, 0, 0], rain) };
}

/** Under leaves: the ground's shade, the light in the gaps, the light standing in the air, and the far woods' haze. */
export function woodsAt(hour: number): { shade: Rgb; sun: Rgb; beam: Rgb; haze: Rgb } {
  const [night, golden] = [nightAt(hour), goldenAt(hour)];
  const noon = { shade: [0.64, 0.73, 0.76] as Rgb, sun: [1.13, 1.11, 1.02] as Rgb, beam: [0.38, 0.36, 0.23] as Rgb, haze: [0.2, 0.36, 0.25] as Rgb };
  const low = { shade: [0.66, 0.66, 0.68] as Rgb, sun: [1.24, 1.06, 0.82] as Rgb, beam: [0.42, 0.29, 0.13] as Rgb, haze: [0.34, 0.3, 0.2] as Rgb };
  const moon = { shade: [0.66, 0.74, 0.92] as Rgb, sun: [0.98, 1.08, 1.22] as Rgb, beam: [0.11, 0.16, 0.28] as Rgb, haze: [0.07, 0.11, 0.2] as Rgb };
  const at = (k: keyof typeof noon) => mix(mix(noon[k], low[k], golden), moon[k], night);
  return { shade: at('shade'), sun: at('sun'), beam: at('beam'), haze: at('haze') };
}

/** The haze of falling ash: the DS's is olive at every hour. Warm dust by day, embers' red-brown in the dark. */
export function ashAt(hour: number): Rgb {
  return mix(mix([0.68, 0.55, 0.45], [0.74, 0.46, 0.32], goldenAt(hour)), [0.27, 0.17, 0.16], nightAt(hour));
}

/** Bloom by the hour: subtle by day, strong at night (lamps and windows). */
export function bloomAt(hour: number, lamps: boolean): { strength: number; threshold: number; radius: number } {
  const n = nightAt(hour);
  // Nothing the field draws blooms, by day or at night: its colours are albedo. A threshold under white took a beach's
  // near-white sand for a light by day, and at night (it was 0.72) the pale texels the night light leaves bright, such
  // as Jubilife's fountain. Only light past white blooms: the glows (lamps.ts) add to their lamps' and windows' texels,
  // and the particles.
  return { strength: 0.18 + n * (lamps ? 0.42 : 0.32), threshold: 1, radius: 0.4 + n * 0.2 };
}

export interface Grade {
  gain: [number, number, number];
  lift: [number, number, number];
  saturation: number;
  contrast: number;
  exposure: number;
  /** How far colours both bright and strong are calmed: the DS's own noon light already takes its lawns to full green. */
  calm: number;
  vignette: number;
  sunset: [number, number, number];
  sunsetAmount: number;
}

/**
 * Colour grading by the hour. Keys: temperature (−cool … +warm), saturation, contrast, exposure, vignette, and the
 * night lift (blue shadows). `sun` makes the sunset tint stronger. Dawn and dusk stay light-handed: the DS's own light is
 * orange then, and a second coat turned paths into orange paint and snow into sand.
 */
export function gradeAt(hour: number, on: boolean, sun: boolean): Grade {
  if (!on && !sun) return { gain: [1, 1, 1], lift: [0, 0, 0], saturation: 1, contrast: 1, exposure: 1, calm: 0, vignette: 0, sunset: [1, 1, 1], sunsetAmount: 0 };
  const [temp, sat, contrast, exposure, vignette, lift] = on
    ? curve(
        [
          [0, -0.55, 0.82, 1.06, 1.04, 0.42, 0.05],
          [4.5, -0.45, 0.85, 1.05, 1.02, 0.4, 0.04],
          [6.3, 0.16, 1.02, 1.04, 1.01, 0.3, 0],
          [9, 0.06, 1.03, 1.03, 1.01, 0.12, 0],
          [14, 0.02, 1.03, 1.03, 1.01, 0.12, 0],
          [16.5, 0.1, 1.02, 1.04, 1, 0.26, 0],
          [18.3, 0.16, 1.04, 1.06, 1.0, 0.34, 0],
          [20.2, -0.4, 0.88, 1.06, 1.04, 0.42, 0.05],
        ],
        hour,
      )
    : [0, 1, 1, 1, 0, 0];
  const g = goldenAt(hour);
  return {
    gain: [1 + 0.12 * temp!, 1 + 0.015 * temp!, 1 - 0.16 * temp!],
    lift: [lift! * 0.2, lift! * 0.45, lift!],
    saturation: sat!,
    contrast: contrast!,
    exposure: exposure!,
    calm: on ? 1 - nightAt(hour) : 0,
    vignette: vignette!,
    sunset: [1.18, 0.86, 0.68],
    sunsetAmount: sun ? g * 0.16 : 0,
  };
}
