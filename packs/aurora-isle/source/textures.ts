// Every picture of the island, drawn here. One pixel is one world unit on most of them (16 to a tile), as on the DS.
import { clamp, hash, Image, mix, noise, packAtlas, smooth, type Rgb, type Rgba } from './lib/image.ts';

const SNOW: Rgb = [238, 243, 252];
const SNOW_SHADE: Rgb = [196, 212, 238];
const SNOW_DEEP: Rgb = [170, 190, 226];
const ROCK: Rgb = [104, 112, 134];
const ROCK_DARK: Rgb = [66, 72, 96];
const ROCK_LIGHT: Rgb = [148, 158, 182];

const snowAt = (x: number, y: number, seed = 1): Rgb => {
  const n = noise(x, y, 64, 5, seed) * 0.6 + noise(x, y, 64, 11, seed + 1) * 0.4;
  let c = mix(SNOW_SHADE, SNOW, smooth(0.3, 0.62, n));
  if (hash(x, y, seed + 9) > 0.988) c = [255, 255, 255];
  return c;
};

const snow = Image.draw(64, 64, (x, y) => snowAt(x, y));

/** Rock in uneven beds, lit along their upper edges, with snow lying in the hollows. */
const cliff = Image.draw(64, 64, (x, y) => {
  const wave = noise(x, y, 64, 4, 21) * 9 + noise(x, y, 64, 9, 22) * 4;
  const bed = (y + wave) / 10.667;
  const f = bed - Math.floor(bed);
  const crack = Math.abs(noise(x, y, 64, 8, 23) - 0.5) < 0.025;
  let c = mix(ROCK, ROCK_DARK, smooth(0.25, 1, f));
  if (f < 0.16) c = mix(ROCK_LIGHT, ROCK, f / 0.16);
  c = mix(c, ROCK_LIGHT, (noise(x, y, 64, 16, 24) - 0.5) * 0.5);
  if (crack) c = mix(c, [44, 48, 70], 0.7);
  if (f < 0.12 && noise(x, y, 64, 6, 25) > 0.58) c = mix(SNOW_SHADE, SNOW, noise(x, y, 64, 14, 26));
  return c;
});

/** Shingle: grey sand with pebbles strewn in it, and snow blown between them. */
const shingle = Image.draw(64, 64, (x, y) => {
  const n = noise(x, y, 64, 8, 34) * 0.6 + noise(x, y, 64, 20, 35) * 0.4;
  let c = mix([126, 130, 148], [166, 170, 184], smooth(0.25, 0.75, n));
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const [cx, cy] = [Math.floor(x / 8) + i, Math.floor(y / 8) + j];
      const at = (salt: number) => hash(((cx % 8) + 8) % 8, ((cy % 8) + 8) % 8, salt);
      if (at(31) > 0.55) continue;
      const [dx, dy] = [x - (cx + 0.2 + at(32) * 0.6) * 8, (y - (cy + 0.2 + at(33) * 0.6) * 8) * 1.3];
      const r = 1.4 + at(36) * 1.5;
      if (Math.hypot(dx, dy - 1) < r) c = mix(c, [92, 98, 120], 0.6);
      if (Math.hypot(dx, dy) < r) c = mix([140, 144, 160], [206, 212, 224], at(37) * 0.6 + (dy < 0 ? 0.4 : 0));
    }
  }
  return noise(x, y, 64, 6, 38) > 0.68 ? mix(c, SNOW, 0.7) : c;
});

/** The 8 rows of a ground layer (lib/ground.ts `overlay`): rounded edges above, the inside below. */
function layer(inside: (x: number, y: number) => Rgb | Rgba, edge: { wobble: number; rim?: Rgba; soft?: number }): Image {
  return Image.draw(64, 128, (x, y) => {
    if (y >= 64) return inside(x, y - 64);
    const mask = Math.floor(x / 16) + Math.floor(y / 16) * 4;
    const [fx, fy] = [((x % 16) + 0.5) / 16, ((y % 16) + 0.5) / 16];
    const on = (bit: number) => (mask & bit ? 1 : 0);
    const field = (on(1) * (1 - fx) + on(2) * fx) * (1 - fy) + (on(4) * (1 - fx) + on(8) * fx) * fy;
    // Nothing wobbles where two cells meet, so their edges join.
    const calm = Math.min(1, 6 * Math.min(fx, 1 - fx, fy, 1 - fy) + 0.15);
    const v = field - 0.5 + (noise(x, y, 64, 20, 41) * 0.75 + hash(x, y, 42) * 0.25 - 0.5) * edge.wobble * calm;
    if (v <= 0) {
      if (edge.rim && v > -0.16) return [edge.rim[0], edge.rim[1], edge.rim[2], edge.rim[3] * smooth(-0.16, 0, v)];
      return null;
    }
    const c = inside(x, y);
    if (!edge.soft) return c;
    return [c[0], c[1], c[2], (c.length === 4 ? c[3] : 255) * smooth(0, edge.soft, v)];
  });
}

/** Trodden snow over earth: the way people go. */
const path = layer(
  (x, y) => {
    const n = noise(x, y, 64, 7, 51) * 0.6 + noise(x, y, 64, 15, 52) * 0.4;
    let c = mix([150, 142, 150], [196, 194, 206], smooth(0.32, 0.7, n));
    const stone = noise(x, y, 64, 20, 53);
    if (stone > 0.8) c = mix(c, [120, 122, 140], 0.8);
    return c;
  },
  { wobble: 0.5, rim: [176, 192, 224, 200] },
);

const beach = layer(
  (x, y) => shingle.get(x % 64, y % 64),
  { wobble: 0.7, rim: [190, 204, 230, 180] },
);

/** Drifts no one has walked in. */
const drift = layer(
  (x, y) => {
    const n = noise(x, y, 64, 6, 61);
    const wave = Math.sin((y + noise(x, y, 64, 4, 62) * 22) * 0.6);
    return mix(mix(SNOW_DEEP, SNOW, smooth(0.2, 0.75, n)), [255, 255, 255], Math.max(0, wave) * 0.45);
  },
  { wobble: 0.35, rim: [170, 190, 226, 230] },
);

/** Ice: dark deep down, with white cracks and a sheen. */
const iceAt = (x: number, y: number): Rgb => {
  const deep = noise(x, y, 64, 4, 71);
  let c = mix([96, 158, 204], [156, 210, 238], deep);
  const crack = Math.min(Math.abs(noise(x, y, 64, 5, 72) - 0.5), Math.abs(noise(x, y, 64, 7, 73) - 0.52));
  c = mix(c, [226, 246, 255], smooth(0.03, 0, crack) * 0.75);
  const sheen = (((x + y * 0.5) % 32) + 32) % 32;
  if (sheen < 5) c = mix(c, [240, 252, 255], 0.28);
  return c;
};
const ice = layer(iceAt, { wobble: 0.12, rim: [206, 228, 246, 255] });

const lip = Image.draw(64, 32, (x, y) => {
  const upper = y < 16;
  const row = upper ? y : 31 - y;
  const reach = 6 + noise(x, 0, 64, 9, 81) * 7 + noise(x, 5, 64, 21, 82) * 3;
  if (row > reach) return null;
  const c = snowAt(x, row, 5);
  return row > reach - 2 ? [...mix(c, SNOW_DEEP, 0.75), 255] : [...mix(c, SNOW, 0.4), 255];
});

const steps = Image.draw(16, 16, (x, y) => {
  const s = y % 8;
  const n = hash(x, y, 91) * 16;
  if (s === 0) return [206 + n, 216 + n, 236];
  if (s >= 6) return [70 + n, 74 + n, 98 + n];
  const joint = (x + (y >= 8 ? 5 : 0)) % 11 === 0;
  const c: Rgb = joint ? [92, 96, 118] : [140 + n, 146 + n, 168 + n];
  return s < 3 && hash(Math.floor(x / 3), y, 92) > 0.45 ? mix(c, SNOW, 0.75) : c;
});

/** The sea: slow swells, two of them crossing. */
const sea = Image.draw(64, 64, (x, y) => {
  const n = noise(x, y, 64, 4, 101) * 0.55 + noise(x, y * 2, 64, 8, 102) * 0.45;
  return mix([38, 66, 116], [70, 112, 164], smooth(0.25, 0.8, n));
});
/** Light caught on the swells, a layer over the sea that slides the other way. */
const glint = Image.draw(64, 64, (x, y) => {
  const n = Math.abs(noise(x, y * 2, 64, 6, 111) - 0.5) + noise(x, y, 64, 3, 112) * 0.09;
  const a = smooth(0.085, 0.03, n);
  return a > 0 ? [190, 224, 244, a * 150] : null;
});
const surf = Image.draw(64, 32, (x, y) => {
  const edge = 5 + noise(x, 3, 64, 7, 121) * 9;
  const back = 20 + noise(x, 9, 64, 5, 122) * 9;
  const d = y - edge;
  if (y < edge) return [226, 240, 250, 235];
  if (Math.abs(y - back) < 1.6) return [214, 234, 248, 190];
  if (y < back) return [170, 208, 232, 95 * (1 - d / (back - edge)) + (hash(x, y, 123) > 0.93 ? 90 : 0)];
  return null;
});

/** A soft shadow, and the same shape as light. */
const shade = Image.draw(32, 32, (x, y) => {
  const a = smooth(1, 0.35, Math.hypot(x - 15.5, y - 15.5) / 15.5);
  return a > 0 ? [40, 52, 92, a * 130] : null;
});
const pool = Image.draw(64, 64, (x, y) => {
  const d = Math.hypot(x - 31.5, y - 31.5) / 31.5;
  const a = smooth(1, 0, d) ** 1.4;
  return a > 0.01 ? [255, 206 - d * 40, 128 - d * 40, a * 170] : null;
});

/** The aurora: rays of light, bright along their foot, thinning upward from green to violet. */
function curtain(low: Rgb, high: Rgb, strength: number, seed: number): Image {
  return Image.draw(256, 128, (x, y) => {
    const up = 1 - y / 127;
    const ray = 0.45 + 0.55 * noise(x, 0, 256, 34, seed) + 0.25 * (noise(x, 40, 256, 80, seed + 1) - 0.5);
    const fold = 0.35 + 0.65 * noise(x, 90, 256, 7, seed + 2);
    const foot = smooth(0, 0.07 + noise(x, 7, 256, 20, seed + 3) * 0.09, up);
    const fade = Math.exp(-up * (2.1 + 2.2 * (1 - ray)));
    const a = clamp(foot * fade * ray * fold * strength * 1.55);
    if (a < 0.012) return null;
    const c = mix(mix([226, 255, 236], low, smooth(0.02, 0.2, up)), high, smooth(0.22, 0.85, up));
    return [c[0], c[1], c[2], a * 255];
  });
}
const auroraFront = curtain([84, 246, 172], [150, 92, 232], 1, 131);
const auroraBack = curtain([70, 214, 206], [206, 92, 206], 0.75, 141);

/** Its light on the snow and the sea: wide soft bands, sliding slowly. */
const bands = Image.draw(128, 128, (x, y) => {
  const n = noise(x, y, 128, 5, 154) * 0.7 + noise(x, y, 128, 9, 152) * 0.3;
  const a = smooth(0.42, 0.75, n);
  return a > 0.01 ? [...mix([96, 240, 190], [170, 130, 240], smooth(0.35, 0.65, noise(x, y, 128, 2, 153))), a * 92] : null;
});
/** Snow going round and round: slanted strands of it, thin at the top. */
const whirl = Image.draw(64, 64, (x, y) => {
  const n = noise(x + y, y / 3, 64, 9, 164) * 0.65 + noise(x + y, y, 64, 20, 165) * 0.35;
  const a = smooth(0.3, 0.72, n) * (0.35 + 0.65 * smooth(0, 0.5, y / 63));
  return [...mix([196, 214, 250], [255, 255, 255], smooth(0.5, 0.7, n)), 40 + a * 200];
});
const streaks = Image.draw(64, 128, (x, y) => {
  const n = noise(x, y / 4, 64, 10, 161) * 0.7 + noise(x, y, 64, 20, 162) * 0.3;
  const a = smooth(0.5, 0.85, n);
  return a > 0.01 ? [...mix([110, 250, 190], [150, 140, 246], noise(x, y, 64, 3, 163)), a * 150] : null;
});

/** Skies: a night with its stars, a pale winter day, and the heavy cloud before the lamp is lit. */
const starry = (x: number, y: number): number => {
  const h = hash(x, y, 171);
  return h > 0.9975 ? 1 : h > 0.992 ? 0.45 : 0;
};
const nightSky = Image.draw(256, 128, (x, y) => {
  const t = y / 127;
  const c = mix(mix([10, 16, 48], [24, 44, 92], smooth(0, 0.6, t)), [54, 96, 132], smooth(0.6, 1, t));
  return mix(c, [230, 240, 255], starry(x, y) * (1 - smooth(0.55, 0.95, t)) * smooth(0, 0.12, t));
});
const daySky = Image.draw(256, 128, (x, y) => {
  const t = y / 127;
  const cloud = smooth(0.52, 0.85, noise(x, y * 3, 256, 6, 181) * 0.7 + noise(x, y * 4, 256, 14, 182) * 0.3) * smooth(1, 0.5, t) * smooth(0, 0.25, t);
  return mix(mix([128, 172, 224], [232, 226, 236], smooth(0.1, 1, t)), [250, 248, 252], cloud * 0.7);
});
const cloudSky = Image.draw(256, 128, (x, y) => {
  const n = noise(x, y * 2, 256, 5, 191) * 0.6 + noise(x, y * 3, 256, 13, 192) * 0.4;
  return mix(mix([74, 86, 118], [128, 142, 172], 0.4 + (n - 0.4) * smooth(0, 0.35, y / 127)), [150, 162, 186], smooth(0.6, 1, y / 127));
});

/** Conifers, lit from the upper left: bough by bough, snow on the upper side of each. */
const bough = (snowy: number, seed: number) =>
  Image.draw(48, 24, (x, y) => {
    // The lower edge is ragged: the needles hang.
    const hang = 18 + noise(x, 0, 48, 12, seed) * 7;
    if (y > hang) return null;
    const n = hash(x, y, seed + 1);
    const needle = (x + y * 2 + Math.floor(noise(x, y, 48, 8, seed + 2) * 6)) % 4 === 0;
    let c = mix([44, 104, 96], [22, 58, 70], y / 24);
    if (needle) c = mix(c, [76, 146, 126], 0.55);
    c = mix(c, [16, 40, 56], y > hang - 3 ? 0.55 : 0);
    const cover = 9 + noise(x, 7, 48, 8, seed + 3) * 9;
    if (y < cover * snowy) c = mix(SNOW_SHADE, SNOW, 0.35 + n * 0.3 + (y < cover * snowy - 3 ? 0.35 : 0));
    return c;
  });

/** Grass that stands out of the snow, frosted at its tips. */
const grass = Image.draw(32, 16, (x, y) => {
  const blade = (x * 7 + 3) % 5;
  const top = 2 + blade * 1.6 + noise(x, 0, 32, 8, 201) * 5;
  if (y < top || (blade === 4 && y < 11)) return null;
  const t = (y - top) / (16 - top);
  const c = mix([214, 238, 236], [58, 128, 116], smooth(0, 0.55, t));
  return mix(c, [34, 88, 92], smooth(0.6, 1, t));
});

const wood = (light: Rgb, dark: Rgb, seed: number, w: number, h: number, plank: number, across = false) =>
  Image.draw(w, h, (x, y) => {
    const [a, b] = across ? [y, x] : [x, y];
    const joint = b % plank === 0;
    const board = Math.floor(b / plank);
    const grain = noise(a + board * 17, b * 3, 64, 10, seed) * 0.7 + hash(a, b, seed) * 0.3;
    const c = mix(dark, light, grain * 0.7 + hash(board, 1, seed) * 0.3);
    return joint ? mix(c, [30, 24, 40], 0.65) : b % plank === 1 ? mix(c, [255, 240, 220], 0.12) : c;
  });

const stones = (w: number, h: number, seed: number, light: Rgb = [168, 174, 194], dark: Rgb = [116, 122, 146]) =>
  Image.draw(w, h, (x, y) => {
    const row = Math.floor(y / 6);
    const offset = (row % 2) * 5;
    const col = Math.floor((x + offset) / 10);
    if (y % 6 === 0 || (x + offset) % 10 === 0) return [70, 76, 98];
    const c = mix(dark, light, hash(col, row, seed) * 0.8 + hash(x, y, seed + 1) * 0.2);
    return y % 6 === 1 ? mix(c, [230, 236, 250], 0.4) : c;
  });

const snowTop = (w: number, h: number, seed: number) => Image.draw(w, h, (x, y) => snowAt(x, y, seed));

const flame = Image.draw(64, 24, (x, y) => {
  // Four frames of 16 px, side by side: the material slides one at a time.
  const frame = Math.floor(x / 16);
  const px = (x % 16) - 7.5;
  const up = (23 - y) / 23;
  const sway = Math.sin(frame * 1.7 + up * 4) * 1.8 * up;
  const width = (1 - up ** 1.3) * (5.4 + hash(frame, Math.floor(y / 3), 211) * 1.6) * smooth(-0.05, 0.16, up);
  const d = Math.abs(px - sway) / Math.max(0.01, width);
  if (d > 1 || up > 0.96) return null;
  return d < 0.38 && up < 0.62 ? [255, 250, 214] : d < 0.7 ? [255, 214, 106] : [255, 148, 60];
});

const pane = (lit: boolean) =>
  Image.draw(16, 16, (x, y) => {
    if (x < 1 || x > 14 || y < 1 || y > 14 || x === 7 || x === 8 || y === 7 || y === 8) return [82, 62, 60];
    if (lit) return mix([255, 236, 168], [255, 190, 96], y / 15);
    return (x + y) % 9 < 2 ? [126, 150, 184] : [58, 74, 112];
  });

/** The small pictures of the island's things, packed into one texture. */
const things = {
  bough: bough(1, 221),
  bough2: bough(0.72, 231),
  bark: wood([112, 88, 82], [70, 54, 62], 241, 16, 12, 4),
  logs: wood([150, 112, 86], [104, 74, 66], 242, 64, 32, 8),
  planks: wood([164, 128, 98], [118, 88, 78], 243, 32, 32, 6),
  boards: wood([176, 142, 110], [130, 100, 84], 244, 16, 32, 8, true),
  beam: wood([124, 92, 78], [84, 62, 62], 245, 32, 4, 4),
  stones: stones(48, 36, 251),
  stonesTall: stones(60, 72, 252),
  stone: Image.draw(16, 16, (x, y) => mix([124, 130, 154], [176, 182, 202], hash(x, y, 253) * 0.5 + (y < 3 ? 0.5 : 0.1))),
  rock: Image.draw(32, 32, (x, y) => mix(cliff.get(x, y).slice(0, 3) as unknown as Rgb, ROCK, 0.25)),
  rockTop: Image.draw(32, 32, (x, y) => snowAt(x, y, 254)),
  snowTop: snowTop(32, 32, 255),
  snowEdge: Image.draw(32, 6, (x, y) => (y < 3 + hash(Math.floor(x / 2), 0, 256) * 3 ? snowAt(x, y, 257) : null)),
  iron: Image.draw(16, 16, (x, y) => mix([58, 62, 84], [104, 110, 134], hash(x, y, 258) * 0.3 + (x % 8 === 1 ? 0.6 : 0.15))),
  brass: Image.draw(8, 8, (x, y) => mix([150, 106, 58], [236, 196, 112], (x === 2 ? 0.9 : 0.3) + hash(x, y, 259) * 0.2)),
  canvasRed: Image.draw(32, 32, (x, y) => (y > 29 ? [126, 52, 62] : mix([196, 88, 80], [222, 122, 98], noise(x, y, 32, 5, 260) + (x % 16 === 0 ? -0.6 : 0)))),
  canvasBlue: Image.draw(32, 32, (x, y) => (y > 29 ? [50, 72, 118] : mix([82, 120, 176], [118, 158, 204], noise(x, y, 32, 5, 261) + (x % 16 === 0 ? -0.6 : 0)))),
  tentDoor: Image.draw(16, 24, (x, y) => (Math.abs(x - 7.5) < y * 0.28 ? [44, 40, 62] : Math.abs(x - 7.5) < y * 0.28 + 1 ? [240, 226, 206] : [170, 74, 72])),
  door: Image.draw(16, 24, (x, y) => (x < 1 || x > 14 || y < 1 ? [70, 48, 50] : x === 12 && y > 11 && y < 14 ? [240, 204, 120] : x % 5 === 0 ? [106, 58, 54] : mix([146, 80, 66], [176, 104, 80], hash(x, y >> 2, 262)))),
  hull: Image.draw(48, 16, (x, y) => (y < 3 ? [236, 232, 224] : y < 5 ? [84, 60, 62] : mix([52, 92, 126], [70, 116, 150], noise(x, y, 48, 8, 263)))),
  crate: Image.draw(16, 16, (x, y) => (x < 2 || x > 13 || y < 2 || y > 13 || Math.abs(x - y) < 2 ? mix([176, 136, 96], [150, 112, 84], hash(x, y, 264)) : [116, 84, 72])),
  lens: Image.draw(16, 16, (x, y) => {
    const d = Math.hypot(x - 7.5, y - 7.5) / 8;
    return mix([148, 196, 220], [60, 96, 136], (d * 7) % 1 > 0.5 ? 0.8 : 0.1);
  }),
  cloth: Image.draw(16, 16, (x, y) => ((x + y) % 8 < 1 || y % 8 === 0 ? [214, 190, 150] : [150, 62, 74])),
  paper: Image.draw(16, 16, (x, y) => (x < 1 || y < 1 || x > 14 || y > 14 ? [150, 128, 106] : y % 3 === 0 && x > 2 && x < 13 - ((y * 5) % 4) ? [120, 108, 110] : [238, 228, 204])),
  books: Image.draw(32, 24, (x, y) => {
    if (y % 12 < 2) return [92, 66, 60];
    const w = Math.floor(x / 4) + (y > 12 ? 11 : 0);
    if (y % 12 < 3 + hash(w, 1, 265) * 3) return [48, 38, 46];
    if (x % 4 === 0) return [40, 34, 44];
    return mix([150, 62, 60], [70, 110, 130], hash(w, 2, 266)).map((v) => v + hash(w, 3, 267) * 40) as unknown as Rgb;
  }),
  quilt: Image.draw(32, 32, (x, y) => ((x >> 3) + (y >> 3)) % 2 ? mix([84, 110, 156], [98, 126, 172], hash(x, y, 268)) : mix([222, 214, 206], [236, 230, 222], hash(x, y, 269))),
  black: Image.draw(8, 8, () => [18, 18, 34]),
  coal: Image.draw(16, 8, (x, y) => (noise(x, y, 16, 6, 270) > 0.55 ? [255, 160, 70] : [70, 40, 46])),
  carrot: Image.draw(8, 8, () => [236, 140, 70]),
  sign: Image.draw(32, 12, (x, y) => (x < 1 || y < 1 || x > 30 || y > 10 ? [98, 70, 62] : y > 3 && y < 8 && (x * 7) % 5 < 3 && x > 4 && x < 27 ? [84, 58, 58] : [190, 156, 116])),
};

const lampGlass = Image.draw(16, 16, (x, y) => mix([255, 250, 220], [255, 202, 104], Math.hypot(x - 7.5, y - 7.5) / 9));
const auroraGlass = Image.draw(16, 16, (x, y) => mix([244, 255, 248], [128, 246, 196], Math.hypot(x - 7.5, y - 7.5) / 9));

/** The cave: dark rock above, walls of blue ice, a floor of packed snow and stone. */
const caveRoof = Image.draw(64, 64, (x, y) => mix([20, 26, 48], [30, 38, 64], noise(x, y, 64, 7, 301)));
const caveWall = Image.draw(64, 64, (x, y) => {
  const ridge = noise(x + noise(x, y, 64, 4, 311) * 10, y * 0.4, 64, 12, 312);
  let c = mix([44, 74, 124], [122, 178, 218], ridge * 0.8 + noise(x, y, 64, 5, 313) * 0.3);
  if (ridge > 0.78) c = mix(c, [226, 246, 255], 0.6);
  if (Math.abs(noise(x, y, 64, 6, 314) - 0.5) < 0.02) c = mix(c, [28, 46, 92], 0.6);
  return c;
});
const caveFloor = Image.draw(64, 64, (x, y) => {
  const n = noise(x, y, 64, 6, 321) * 0.6 + noise(x, y, 64, 14, 322) * 0.4;
  let c = mix([92, 106, 142], [142, 160, 194], n);
  if (hash(x >> 1, y >> 1, 323) > 0.965) c = mix(c, [60, 70, 104], 0.7);
  return c;
});
const frost = layer((x, y) => mix([176, 200, 230], [226, 238, 252], noise(x, y, 64, 8, 331)), { wobble: 0.8, rim: [150, 176, 212, 150] });
const shaft = Image.draw(32, 64, (x, y) => {
  const a = (1 - Math.abs(x - 15.5) / 16) ** 1.5 * (1 - y / 90);
  return [190, 228, 255, a * 105];
});
const crystal = Image.draw(16, 32, (x, y) => mix(mix([96, 160, 224], [196, 240, 255], (x + y * 0.4) % 9 < 3 ? 0.95 : 0.3), [240, 252, 255], y < 5 ? 0.6 : 0));

/** Inside the keeper's house. */
const floorboards = wood([152, 114, 92], [122, 88, 78], 341, 64, 64, 8);
const wallInside = Image.draw(64, 48, (x, y) => (y < 3 ? [84, 60, 60] : y > 40 ? mix([92, 66, 62], [112, 82, 72], hash(x >> 2, 1, 351)) : y === 40 ? [66, 48, 52] : mix([176, 146, 118], [194, 166, 134], noise(x, y, 64, 9, 352) * 0.6 + (Math.floor(y / 8) % 2) * 0.2 + (y % 8 === 0 ? -0.5 : 0))));

/** Weather sprites: flakes in four sizes, and sparkles of frost. */
const flakes = Image.draw(32, 8, (x, y) => {
  const cell = x >> 3;
  const d = Math.hypot((x % 8) - 3.5, y - 3.5);
  const r = [1.1, 1.7, 2.4, 3.2][cell]!;
  return d <= r ? [246, 250, 255, 255] : d <= r + 0.6 ? [206, 222, 246, 255] : null;
});
const sparkles = Image.draw(64, 8, (x, y) => {
  const cell = x >> 3;
  const [dx, dy] = [Math.abs((x % 8) - 3.5), Math.abs(y - 3.5)];
  const arm = [0.5, 1, 1.6, 2.5, 3.5, 2.5, 1.6, 1][cell]!;
  const on = (dx < 1 && dy <= arm) || (dy < 1 && dx <= arm);
  return on ? (dx < 1 && dy < 1 ? [255, 255, 255, 255] : cell % 2 ? [176, 255, 226, 255] : [210, 236, 255, 255]) : null;
});

/** Every other picture is a file of its own, by name. */
export const PICTURES = {
  snow, cliff, shingle, path, beach, drift, ice, lip, steps, sea, glint, surf, shade, pool, bands, streaks, whirl, flame, grass, crystal,
  'aurora-front': auroraFront, 'aurora-back': auroraBack, 'sky-night': nightSky, 'sky-day': daySky, 'sky-cloud': cloudSky,
  'window-lit': pane(true), 'window-dark': pane(false), 'lamp-glass': lampGlass, 'aurora-glass': auroraGlass,
  'cave-roof': caveRoof, 'cave-wall': caveWall, 'cave-floor': caveFloor, frost, shaft, floorboards, 'wall-inside': wallInside,
};
export const WEATHER = { flakes, sparkles };
export const ATLAS = packAtlas(things, 256, 256);
