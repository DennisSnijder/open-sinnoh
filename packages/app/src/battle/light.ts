import { steady } from '@opensinnoh/render/canvas-reads';
import type { Weather, Zone } from '@opensinnoh/contracts';
import { goldenAt, isCavern, nightAt, type Place } from '@opensinnoh/render';

/**
 * Cinematic's light on a battle (`EnhancedConfig.battles`): the scene stands in the light of the place, the hour and the
 * weather it was met in. The light is on the art itself, before anything a battle does to it: the backdrop, the platforms
 * and each picture are lit once, at the art's own size, and a battle draws them as it draws the DS's. So a move's fades,
 * flashes and particles, the healthboxes and the text keep the DS's colours and time. One shade over the backdrop
 * (`shadeImage`) gathers the light where the battlers stand.
 */

export type Rgb = readonly [number, number, number];

export interface BattleLight {
  /** The backdrop and the platforms: a factor by channel, how much colour is left, and a light added to the dark parts. */
  ground: { gain: Rgb; saturation: number; lift: Rgb };
  /** Where the light falls: whole at the middle (DS px), and by its edge (`rx`, `ry` away) down to `dark`. */
  pool: { x: number; y: number; rx: number; ry: number; dark: Rgb };
  /** The Pokémon and trainers: a slight factor, and the light on the edge that faces its source (`from`: 1 right, −1 left). */
  picture: { gain: Rgb; rim: Rgb; amount: number; from: 1 | -1 };
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const times = (a: Rgb, b: Rgb): Rgb => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];

const blend = (a: BattleLight, b: BattleLight, t: number): BattleLight => {
  const n = (x: number, y: number) => x + (y - x) * t;
  return {
    ground: { gain: mix(a.ground.gain, b.ground.gain, t), saturation: n(a.ground.saturation, b.ground.saturation), lift: mix(a.ground.lift, b.ground.lift, t) },
    pool: { x: n(a.pool.x, b.pool.x), y: n(a.pool.y, b.pool.y), rx: n(a.pool.rx, b.pool.rx), ry: n(a.pool.ry, b.pool.ry), dark: mix(a.pool.dark, b.pool.dark, t) },
    picture: { gain: mix(a.picture.gain, b.picture.gain, t), rim: mix(a.picture.rim, b.picture.rim, t), amount: n(a.picture.amount, b.picture.amount), from: t < 0.5 ? a.picture.from : b.picture.from },
  };
};

const NONE: Rgb = [0, 0, 0];
const EMBERS: Rgb = [1, 0.5, 0.22];

/** The sun high over the scene. The DS's art is at full green and white already: the light only takes away. */
const DAY: BattleLight = {
  ground: { gain: [1, 0.96, 0.92], saturation: 0.86, lift: NONE },
  pool: { x: 170, y: 40, rx: 330, ry: 190, dark: [0.74, 0.8, 0.9] },
  picture: { gain: [1.01, 1, 0.98], rim: [1, 0.97, 0.84], amount: 0.5, from: 1 },
};
/** A low sun from the side, the left in the evening as over the field (enhanced/time.ts `sunSide`); the DS's evening art is orange already. */
const LOW_SUN: BattleLight = {
  ground: { gain: [1.06, 0.97, 0.86], saturation: 0.9, lift: [6, 0, 6] },
  pool: { x: 6, y: 56, rx: 300, ry: 170, dark: [0.52, 0.44, 0.56] },
  picture: { gain: [1.04, 0.96, 0.88], rim: [1, 0.72, 0.36], amount: 0.85, from: -1 },
};
/** The moon, and the blue of the sky all round. */
const NIGHT: BattleLight = {
  ground: { gain: [0.8, 0.9, 1.1], saturation: 0.86, lift: [2, 4, 12] },
  pool: { x: 128, y: 84, rx: 210, ry: 130, dark: [0.36, 0.42, 0.62] },
  picture: { gain: [0.84, 0.9, 1.02], rim: [0.66, 0.82, 1], amount: 0.6, from: -1 },
};
/** The light the player carries, and rock around it. */
const CAVE: BattleLight = {
  ground: { gain: [1.24, 1.08, 0.86], saturation: 0.9, lift: [10, 6, 0] },
  pool: { x: 120, y: 104, rx: 190, ry: 112, dark: [0.2, 0.23, 0.36] },
  picture: { gain: [1, 0.96, 0.9], rim: [1, 0.86, 0.6], amount: 0.6, from: -1 },
};
/** Lamps on the ceiling. */
const ROOM: BattleLight = {
  ground: { gain: [1.02, 0.98, 0.91], saturation: 1, lift: NONE },
  pool: { x: 140, y: 70, rx: 260, ry: 150, dark: [0.56, 0.52, 0.54] },
  picture: { gain: [1.01, 0.99, 0.95], rim: [1, 0.93, 0.76], amount: 0.45, from: 1 },
};
/** The Old Chateau, the Distortion World and other places without a sky that are no rock. */
const GLOOM: BattleLight = {
  ground: { gain: [0.86, 0.86, 0.96], saturation: 0.85, lift: [0, 0, 6] },
  pool: { x: 140, y: 84, rx: 200, ry: 124, dark: [0.32, 0.32, 0.46] },
  picture: { gain: [0.92, 0.92, 0.98], rim: [0.86, 0.84, 1], amount: 0.5, from: -1 },
};

/** Where and when a battle is met. `hour` is 0..24. */
export interface BattlePlace {
  zone: Zone;
  place: Place;
  weather: Weather;
  hour: number;
  background: string | null;
}

export function battleLight({ zone, place, weather, hour, background }: BattlePlace): BattleLight {
  if (/DISTORTION/.test(background ?? '')) return GLOOM;
  if (place === 'cave') return isCavern(zone, place) ? CAVE : GLOOM;
  if (place === 'indoors') return ROOM;
  const night = nightAt(hour);
  const low: BattleLight = hour < 12 ? { ...LOW_SUN, pool: { ...LOW_SUN.pool, x: 250 }, picture: { ...LOW_SUN.picture, from: 1 } } : LOW_SUN;
  let light = blend(blend(DAY, low, goldenAt(hour)), NIGHT, night);
  const over = (gain: Rgb, saturation: number, rim: number, dark: Rgb) => {
    light = { ground: { ...light.ground, gain: times(light.ground.gain, gain), saturation: light.ground.saturation * saturation }, pool: { ...light.pool, dark: times(light.pool.dark, dark) }, picture: { ...light.picture, gain: times(light.picture.gain, mix([1, 1, 1], gain, 0.5)), amount: light.picture.amount * rim } };
  };
  // Leaves keep the sun off all but the clearing.
  if (place === 'woods' || /FOREST/.test(background ?? '')) over([0.95, 1, 0.92], 0.96, 1, [0.62, 0.74, 0.7]);
  const kind = weather.particles?.kind ?? '';
  // Snow throws the sky's light back up; a clouded sky throws no edges.
  if (/snow|blizzard|hail|diamond/.test(kind) || /SNOW/.test(background ?? '')) over([0.94, 0.98, 1.04], 0.94, weather.particles && !weather.fair ? 0.5 : 0.9, [0.92, 0.97, 1.06]);
  // Dust in the air is warm. The volcano's ash hangs over lava, whose glow shows most at night.
  else if (kind === 'ash' || kind === 'sand') {
    const glow = kind === 'ash' ? night : 0;
    over(mix([1.02, 0.93, 0.83], [1.5, 0.84, 0.58], glow), 0.88, 0.6 + 0.4 * glow, mix([1.02, 0.86, 0.74], [1.35, 0.8, 0.6], glow));
    light = { ...light, ground: { ...light.ground, lift: mix(light.ground.lift, [22, 7, 4], glow) }, picture: { ...light.picture, rim: mix(light.picture.rim, EMBERS, kind === 'ash' ? 0.8 : 0.3) } };
  } else if (weather.particles && !weather.fair) over([0.84, 0.9, 0.96], 0.78, 0.25, [0.9, 0.95, 1.05]);
  // The DS's clearest skies have a fog of their own under a picture of clouds: no haze.
  else if (!weather.layer?.under && (weather.fog || (weather.layer && !weather.layer.follow))) over([0.94, 0.96, 0.98], 0.8, 0.3, [1.1, 1.1, 1.1]);
  return light;
}

function painted(w: number, h: number, paint: (data: Uint8ClampedArray) => void, art?: CanvasImageSource): HTMLCanvasElement {
  // The pixels are worked on in a canvas of their own: one that was read from is not drawn by the GPU.
  const work = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true })!;
  if (art) work.drawImage(art, 0, 0);
  const img = art ? steady(work.getImageData(0, 0, w, h)) : work.createImageData(w, h);
  paint(img.data);
  const out = Object.assign(document.createElement('canvas'), { width: w, height: h });
  out.getContext('2d')!.putImageData(img, 0, 0);
  return out;
}

/** The backdrop's or a platform's picture in the light. */
export const litGround = (art: ImageBitmap, light: BattleLight) => painted(art.width, art.height, (d) => lightGround(d, light), art);
/** A Pokémon's or trainer's picture in the light. */
export const litPicture = (art: ImageBitmap, light: BattleLight) => painted(art.width, art.height, (d) => lightPicture(d, art.width, light), art);
/** The shade over the backdrop, `w` × `h` DS px from DS (x0, y0), to be multiplied: white where the light is whole. */
export const shadeImage = (w: number, h: number, x0: number, y0: number, light: BattleLight) => painted(w, h, (d) => shade(d, w, x0, y0, light));

export function lightGround(d: Uint8ClampedArray, { ground: { gain, saturation, lift } }: BattleLight): void {
  for (let i = 0; i < d.length; i += 4) {
    const grey = 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
    for (let c = 0; c < 3; c++) d[i + c] = (grey + (d[i + c]! - grey) * saturation) * gain[c]! + lift[c]!;
  }
}

/** How much of the light the first pixels in from an edge take: little on the outline, most on the colour behind it. */
const RIM = [0.3, 0.6, 0.28];
/** What is thinner than that (a feeler, a whisker) takes this share of it, or it would lose its colour. */
const THIN = 0.35;
/** The edge away from the light is this much darker. */
const AWAY = 0.12;

/** The pixels by the edge that faces the light are brighter, in their own colour; those by the other edge darker. */
export function lightPicture(d: Uint8ClampedArray, w: number, { picture: { gain, rim, amount, from } }: BattleLight): void {
  const h = d.length / 4 / w;
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < solid.length; i++) solid[i] = d[i * 4 + 3]! > 0 ? 1 : 0;
  const open = (x: number, y: number) => x < 0 || y < 0 || x >= w || y >= h || !solid[y * w + x];
  /** In how many steps from (x, y) the picture ends, toward the light (1) or away from it (-1); 0: farther than the rim. */
  const edge = (x: number, y: number, way: 1 | -1) => {
    for (let k = 1; k <= RIM.length; k++) if (open(x + from * way * k, y - way * k)) return k;
    return 0;
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!solid[y * w + x]) continue;
      const i = (y * w + x) * 4;
      const near = edge(x, y, 1);
      const far = edge(x, y, -1);
      const bright = near ? RIM[near - 1]! * amount * (far ? THIN : 1) : 0;
      for (let c = 0; c < 3; c++) {
        const v = d[i + c]! * gain[c]! * (!near && far ? 1 - AWAY : 1);
        d[i + c] = v + Math.max(0, (60 + v * 1.4) * rim[c]! - v) * bright;
      }
    }
}

export function shade(d: Uint8ClampedArray, w: number, x0: number, y0: number, { pool }: BattleLight): void {
  for (let i = 0; i < d.length; i += 4) {
    const at = i / 4;
    const r = Math.min(1, Math.hypot(((at % w) + x0 - pool.x) / pool.rx, (Math.floor(at / w) + y0 - pool.y) / pool.ry));
    const t = r * r * (3 - 2 * r);
    for (let c = 0; c < 3; c++) d[i + c] = 255 * (1 - (1 - Math.min(1, pool.dark[c]!)) * t);
    d[i + 3] = 255;
  }
}
