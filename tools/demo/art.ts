/**
 * The demo pack's 2D art, drawn here from code (original): the people of Mossbrook as walking sprites, the
 * creatures' battle pictures, icons and following sprites, the battle backdrops and platforms, item icons and the
 * field effects. Pixel sizes follow the records the importer writes for Platinum (32×32 walk frames, 80×80
 * battle frames, 32×32 icons), so the engine draws them as it draws the ROM's.
 */
import { Pixels, type Rgb } from '../fixtures/choose-starter.ts';
import { noise } from './textures.ts';

const INK: Rgb = [40, 34, 44];
const WHITE: Rgb = [255, 255, 255];
const shade = (c: Rgb, k: number): Rgb => c.map((v) => Math.max(0, Math.min(255, Math.round(v * k)))) as Rgb;

// ---------- people ----------

export interface Person {
  skin: Rgb;
  hair: Rgb;
  style: 'short' | 'long' | 'cap' | 'bun' | 'bald' | 'hood';
  shirt: Rgb;
  pants: Rgb;
  shoes?: Rgb;
  /** A cap's or hood's colour. */
  hat?: Rgb;
  /** A long coat or apron over the shirt, to the knees. */
  coat?: Rgb;
}

const DIRS = ['down', 'up', 'left', 'right'] as const;
type Dir = (typeof DIRS)[number];

function personFrame(p: Pixels, ox: number, d: Dir, step: number, s: Person): void {
  const P = (x: number, y: number, c: Rgb) => p.set(ox + x, y, c);
  const R = (x: number, y: number, w: number, h: number, c: Rgb) => p.rect(ox + x, y, w, h, c);
  const bob = step === 0 ? 0 : 1;
  const side = d === 'left' || d === 'right';
  const flip = d === 'right' ? -1 : 1;
  const sx = (x: number) => (d === 'right' ? 31 - x : x);
  // legs and shoes: a step lifts one foot
  const shoes = s.shoes ?? [70, 56, 52];
  if (!side) {
    const l = step === 1 ? -1 : 0;
    const r = step === 3 ? -1 : 0;
    R(12, 25 + l, 3, 4, s.pants);
    R(17, 25 + r, 3, 4, s.pants);
    R(12, 29 + l, 3, 2, shoes);
    R(17, 29 + r, 3, 2, shoes);
  } else {
    const a = step === 1 ? 2 : step === 3 ? -2 : 0;
    for (const [dx, c] of [[a, s.pants], [-a, shade(s.pants, 0.8)]] as [number, Rgb][]) {
      for (let y = 25; y < 29; y++) for (let x = 14; x < 18; x++) P(sx(x + dx), y, c);
      for (let x = 14; x < 18; x++) for (let y = 29; y < 31; y++) P(sx(x + dx + (y === 30 ? -1 : 0)), y, shoes);
    }
  }
  // body, with a coat to the knees
  const y0 = 16 + bob;
  R(side ? 12 : 11, y0, side ? 8 : 10, 9, s.shirt);
  if (s.coat) {
    R(side ? 12 : 11, y0, side ? 8 : 10, 11, s.coat);
    if (!side && d === 'down') R(15, y0, 2, 9, s.shirt);
  }
  // arms swing opposite the legs
  const swing = step === 1 ? 1 : step === 3 ? -1 : 0;
  if (!side) {
    R(9, y0 + 1 + swing, 2, 6, s.coat ?? s.shirt);
    R(21, y0 + 1 - swing, 2, 6, s.coat ?? s.shirt);
    R(9, y0 + 7 + swing, 2, 2, s.skin);
    R(21, y0 + 7 - swing, 2, 2, s.skin);
  } else {
    for (let y = 0; y < 6; y++) for (let x = 0; x < 2; x++) P(sx(15 + x + swing * 2 * flip * (y > 3 ? 1 : 0)), y0 + 1 + y, s.coat ?? s.shirt);
    P(sx(15 + swing * 2 * flip), y0 + 7, s.skin);
    P(sx(16 + swing * 2 * flip), y0 + 7, s.skin);
  }
  // head
  const hy = 10 + bob;
  p.ellipse(ox + 16, hy, 7, 6.5, s.skin);
  const hair = (x0: number, y: number, w: number, h: number) => {
    for (let yy = y; yy < y + h; yy++) for (let x = x0; x < x0 + w; x++) if ((x + 0.5 - 16) ** 2 / 50 + (yy + 0.5 - hy) ** 2 / 44 <= 1.15) P(d === 'right' ? 31 - x : x, yy, s.hair);
  };
  if (s.style !== 'bald') {
    if (d === 'up') hair(8, hy - 8, 16, 15);
    else if (side) {
      hair(9, hy - 8, 16, 6);
      hair(16, hy - 3, 9, 6);
    } else {
      hair(8, hy - 8, 16, 5);
      hair(8, hy - 3, 3, 5);
      hair(21, hy - 3, 3, 5);
    }
    if (s.style === 'long') {
      if (d === 'up') R(10, hy + 4, 12, 6, s.hair);
      else if (side) for (let y = hy; y < hy + 9; y++) for (let x = 19; x < 23; x++) P(sx(x), y, s.hair);
      else {
        R(8, hy, 3, 8, s.hair);
        R(21, hy, 3, 8, s.hair);
      }
    }
    if (s.style === 'bun') p.ellipse(ox + (side ? (d === 'right' ? 12 : 19) : 16), hy - 7, 3.5, 3, s.hair);
  }
  if (s.style === 'cap' || s.style === 'hood') {
    const hat = s.hat ?? [200, 60, 60];
    for (let y = hy - 8; y < hy - 2; y++) for (let x = 8; x < 24; x++) if ((x + 0.5 - 16) ** 2 / 56 + (y + 0.5 - hy + 2) ** 2 / 40 <= 1) P(x, y, hat);
    if (s.style === 'cap') {
      if (d === 'down') R(10, hy - 3, 12, 2, shade(hat, 0.75));
      else if (side) for (let x = 6; x < 12; x++) P(sx(x), hy - 3, shade(hat, 0.75));
    } else {
      R(8, hy - 3, 2, 9, hat);
      R(22, hy - 3, 2, 9, hat);
      if (d === 'up') R(9, hy - 3, 14, 9, hat);
    }
  }
  // face
  if (d === 'down') {
    R(12, hy, 2, 3, INK);
    R(18, hy, 2, 3, INK);
    P(12, hy, WHITE);
    P(18, hy, WHITE);
    P(16, hy + 4, shade(s.skin, 0.8));
  } else if (side) {
    R(sx(10), hy, d === 'right' ? 1 : 2, 3, INK);
    if (d === 'right') P(sx(11), hy, INK);
    P(sx(10), hy, WHITE);
  }
}

/** A walk set: 16 frames of 32×32 (down, up, left, right × stand, step, stand, step), outlined. */
export function personAtlas(s: Person): Buffer {
  const p = new Pixels(32 * 16, 32);
  DIRS.forEach((d, di) => {
    for (let f = 0; f < 4; f++) {
      personFrame(p, (di * 4 + f) * 32, d, f, s);
      p.outline(INK, (di * 4 + f) * 32, 0, 32, 32);
    }
  });
  return p.png();
}

/** The walk set's animations (the fixture's layout). */
export function walkAnimations(): Record<string, { frame: number; ticks: number }[]> {
  const a: Record<string, { frame: number; ticks: number }[]> = {};
  DIRS.forEach((dir, d) => {
    a[`stand-${dir}`] = [{ frame: d * 4, ticks: 1 }];
    a[`walk-${dir}`] = [0, 1, 2, 3].map((f) => ({ frame: d * 4 + f, ticks: 2 }));
    a[`run-${dir}`] = [0, 1, 2, 3].map((f) => ({ frame: d * 4 + f, ticks: 1 }));
  });
  return a;
}

// ---------- creatures ----------

/** Draws a creature into an 80×80 frame at (ox, oy); `s` squashes it for the idle bounce, `back` is its back. */
export type Draw = (p: Pixels, ox: number, oy: number, s: number, back: boolean) => void;

const eyes = (p: Pixels, cx: number, cy: number, gap: number, size = 1) => {
  for (const k of [-1, 1]) {
    p.ellipse(cx + k * gap, cy, 2.2 * size, 3 * size, INK);
    p.set(cx + k * gap - 1, cy - 1, WHITE);
  }
};
const cheek = (p: Pixels, x: number, y: number) => p.ellipse(x, y, 2.5, 1.5, [244, 150, 150]);
const lit = (base: Rgb) => (x: number, y: number): Rgb => shade(base, 1.08 - noise(x >> 2, y >> 2, 3) * 0.08 - (y % 80) / 900);

/** A round moss blob with a two-leaf sprout (the fixture's starter, drawn a little rounder). */
export const mosslet: Draw = (p, ox, oy, s, back) => {
  const cx = ox + 40;
  const by = oy + 72;
  p.ellipse(cx, by - 4, 22, 4, [60, 120, 70]);
  p.ellipse(cx, by - 20 + s, 25, 19 - s, lit([98, 184, 90]));
  p.ellipse(cx - 6, by - 28 + s, 10, 6, [150, 214, 118]);
  p.ellipse(cx, by - 11 + s, 16, 7 - s / 2, [168, 222, 136]);
  p.rect(cx - 1, by - 50 + s * 2, 3, 13, [80, 120, 48]);
  p.ellipse(cx - 9, by - 50 + s * 2, 9, 4.5, [72, 168, 64]);
  p.ellipse(cx + 9, by - 52 + s * 2, 9, 4.5, [104, 196, 76]);
  for (const [x, y] of [[-14, -22], [12, -28], [16, -14], [-8, -12]]) p.ellipse(cx + x!, by + y! + s, 2, 2, [70, 150, 70]);
  if (!back) {
    eyes(p, cx, by - 22 + s, 8);
    cheek(p, cx - 14, by - 16 + s);
    cheek(p, cx + 14, by - 16 + s);
  }
  p.outline(INK, ox, oy, 80, 80);
};

/** An orange kit with pointed ears and a flame-tipped tail. */
export const emberkit: Draw = (p, ox, oy, s, back) => {
  const cx = ox + 38;
  const by = oy + 72;
  p.ellipse(cx + 20, by - 26, 6, 12 - s, [232, 112, 48]);
  p.ellipse(cx + 22, by - 40, 7, 9 - s, [255, 196, 64]);
  p.ellipse(cx + 22, by - 38, 4, 5 - s, [255, 244, 170]);
  p.ellipse(cx, by - 14 + s, 17, 13 - s, lit([232, 112, 48]));
  p.ellipse(cx, by - 9 + s, 10, 6, [255, 224, 180]);
  for (const k of [-1, 1]) p.ellipse(cx + k * 9, by - 3, 5, 3, [216, 96, 40]);
  p.ellipse(cx, by - 36 + s, 16, 14, lit([240, 128, 56]));
  for (const k of [-1, 1]) {
    p.triangle([cx + k * 15, by - 40 + s], [cx + k * 4, by - 46 + s], [cx + k * 15, by - 60 + s], [216, 88, 40]);
    p.triangle([cx + k * 13, by - 44 + s], [cx + k * 7, by - 47 + s], [cx + k * 13, by - 55 + s], [255, 200, 150]);
  }
  p.ellipse(cx, by - 30 + s, 8, 5, [255, 224, 180]);
  if (!back) {
    eyes(p, cx, by - 38 + s, 6);
    p.set(cx, by - 32 + s, INK);
    cheek(p, cx - 11, by - 31 + s);
    cheek(p, cx + 11, by - 31 + s);
  }
  p.outline(INK, ox, oy, 80, 80);
};

/** A blue droplet with a curl on top and little fins. */
export const dripling: Draw = (p, ox, oy, s, back) => {
  const cx = ox + 40;
  const by = oy + 72;
  for (const k of [-1, 1]) p.ellipse(cx + k * 20, by - 16 + s, 6, 4, [56, 112, 208]);
  p.ellipse(cx, by - 20 + s, 21, 20 - s, lit([72, 140, 232]));
  p.triangle([cx - 17, by - 30 + s], [cx + 17, by - 30 + s], [cx, by - 62 + s], [72, 140, 232]);
  p.ellipse(cx - 8, by - 30 + s, 5, 9, [176, 214, 255]);
  p.ellipse(cx + 3, by - 63 + s, 5, 3, [120, 180, 250]);
  p.ellipse(cx, by - 10 + s, 12, 5, [150, 196, 250]);
  if (!back) {
    eyes(p, cx + 2, by - 22 + s, 7);
    cheek(p, cx - 10, by - 15 + s);
    cheek(p, cx + 14, by - 15 + s);
  }
  p.outline(INK, ox, oy, 80, 80);
};

/** A small round songbird with a tuft. */
export const skylet: Draw = (p, ox, oy, s, back) => {
  const cx = ox + 40;
  const by = oy + 70;
  for (const k of [-1, 1]) p.rect(cx + k * 6 - 1, by - 8, 2, 8, [230, 150, 60]);
  p.ellipse(cx, by - 22 + s, 18, 16 - s, lit([128, 176, 232]));
  p.ellipse(cx, by - 16 + s, 11, 9, [246, 240, 220]);
  for (const k of [-1, 1]) p.ellipse(cx + k * 18, by - 24 + s - (s ? 2 : 0), 6, 11, [96, 144, 210]);
  p.triangle([cx - 3, by - 37 + s], [cx + 2, by - 37 + s], [cx - 5, by - 46 + s], [96, 144, 210]);
  if (!back) {
    eyes(p, cx, by - 26 + s, 7, 0.8);
    p.triangle([cx - 3, by - 22 + s], [cx + 3, by - 22 + s], [cx, by - 18 + s], [240, 170, 60]);
  }
  p.outline(INK, ox, oy, 80, 80);
};

/** A burrowing bunny-mole with long ears and big digging paws. */
export const burrowbit: Draw = (p, ox, oy, s, back) => {
  const cx = ox + 40;
  const by = oy + 72;
  for (const k of [-1, 1]) {
    p.ellipse(cx + k * 9, by - 50 + s, 4.5, 13, [176, 140, 104]);
    p.ellipse(cx + k * 9, by - 50 + s, 2, 9, [236, 196, 180]);
  }
  p.ellipse(cx, by - 18 + s, 20, 17 - s, lit([176, 140, 104]));
  p.ellipse(cx, by - 13 + s, 12, 9, [232, 214, 186]);
  for (const k of [-1, 1]) {
    p.ellipse(cx + k * 15, by - 6, 7, 4, [140, 108, 80]);
    for (let i = -1; i <= 1; i++) p.set(cx + k * 15 + i * 3, by - 3, [250, 246, 236]);
  }
  if (!back) {
    eyes(p, cx, by - 26 + s, 7, 0.9);
    p.ellipse(cx, by - 20 + s, 2.5, 1.8, [210, 110, 110]);
  }
  p.outline(INK, ox, oy, 80, 80);
};

/** A floating ember wisp: a warm flame body with a pale core and two sparks orbiting. */
export const glimmit: Draw = (p, ox, oy, s, back) => {
  const cx = ox + 40;
  const by = oy + 62 - s * 2;
  p.ellipse(cx, by - 14, 15, 15, lit([255, 170, 70]));
  p.triangle([cx - 13, by - 18], [cx + 13, by - 18], [cx + 2, by - 44], [255, 170, 70]);
  p.triangle([cx - 10, by - 20], [cx + 4, by - 22], [cx - 9, by - 36], [255, 200, 100]);
  p.ellipse(cx, by - 12, 8, 9, [255, 240, 190]);
  for (const [dx, dy] of s ? [[-20, -26], [19, -8]] : [[-18, -6], [20, -24]]) p.ellipse(cx + dx!, by + dy!, 3, 3, [255, 230, 140]);
  if (!back) eyes(p, cx, by - 14, 5, 0.75);
  p.outline(INK, ox, oy, 80, 80);
};

/** Wickwing, the grove's guardian: a lantern moth with glowing wing-eyes, feathered antennae and a warm core. */
export const wickwing: Draw = (p, ox, oy, s, back) => {
  const cx = ox + 40;
  const by = oy + 66 - s;
  const wing: Rgb = [244, 214, 150];
  for (const k of [-1, 1]) {
    p.ellipse(cx + k * 20, by - 34 - s, 19, 15, lit(wing));
    p.ellipse(cx + k * 16, by - 14, 13, 10, lit([232, 186, 120]));
    p.ellipse(cx + k * 23, by - 36 - s, 7, 7, [255, 150, 60]);
    p.ellipse(cx + k * 23, by - 36 - s, 3.5, 3.5, [255, 244, 190]);
    p.ellipse(cx + k * 17, by - 13, 4, 3, [190, 120, 70]);
    // antennae
    for (let i = 0; i < 12; i++) p.set(cx + k * (3 + i * 0.6), by - 46 - i, [120, 80, 60]);
    p.ellipse(cx + k * 10, by - 58, 3.5, 2.5, [255, 214, 120]);
  }
  p.ellipse(cx, by - 24, 8, 18, lit([136, 96, 72]));
  p.ellipse(cx, by - 38, 8, 7, [250, 238, 214]);
  p.ellipse(cx, by - 18, 5, 8, [255, 200, 90]);
  p.ellipse(cx, by - 18, 2.5, 4, [255, 248, 210]);
  if (!back) eyes(p, cx, by - 39, 4, 0.8);
  p.outline(INK, ox, oy, 80, 80);
};

export const CREATURES: Record<string, Draw> = { mosslet, emberkit, dripling, skylet, burrowbit, glimmit, wickwing };

/** The battle atlas: 160×160, front then back, two idle frames each (the importer's layout). */
export function battleAtlas(draw: Draw, hue: (c: Rgb) => Rgb = (c) => c): Buffer {
  const p = new Pixels(160, 160);
  for (const [row, back] of [[0, false], [80, true]] as const) {
    draw(p, 0, row, 0, back);
    draw(p, 80, row, 2, back);
  }
  for (let i = 0; i < p.rgba.length; i += 4) {
    if (!p.rgba[i + 3]) continue;
    p.rgba.set(hue([p.rgba[i]!, p.rgba[i + 1]!, p.rgba[i + 2]!]), i);
  }
  return p.png();
}

/** Samples an 80×80 drawing down to `size` px into (dx, dy) of `out` (nearest texel, transparent stays). */
function shrink(draw: Draw, back: boolean, s: number, out: Pixels, dx: number, dy: number, size: number, mirror = false): void {
  const big = new Pixels(80, 80);
  draw(big, 0, 0, s, back);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const sx = Math.floor(((mirror ? size - 1 - x : x) * 80) / size);
      const sy = Math.floor((y * 80) / size);
      if (big.opaque(sx, sy)) out.rgba.set(big.rgba.subarray((sy * 80 + sx) * 4, (sy * 80 + sx) * 4 + 4), ((dy + y) * out.width + dx + x) * 4);
    }
}

/** The party icon: 32×64, two frames. */
export function icon(draw: Draw): Buffer {
  const p = new Pixels(32, 64);
  shrink(draw, false, 0, p, 0, 1, 32);
  shrink(draw, false, 2, p, 0, 32, 32);
  return p.png();
}

/** A following/overworld set: 16 frames of 32×32 from the battle drawing (front facing down, back facing up). */
export function fieldAtlas(draw: Draw, size = 26): Buffer {
  const p = new Pixels(32 * 16, 32);
  DIRS.forEach((d, di) => {
    for (let f = 0; f < 4; f++) {
      const hop = f % 2 ? 1 : 0;
      shrink(draw, d === 'up', f % 2 ? 2 : 0, p, (di * 4 + f) * 32 + (32 - size) / 2, 32 - size - 1 - hop, size, d === 'right');
    }
  });
  return p.png();
}

// ---------- battle backdrops and platforms ----------

type Time = 'day' | 'twilight' | 'night';
const SKY: Record<Time, [Rgb, Rgb]> = { day: [[150, 206, 246], [226, 242, 250]], twilight: [[244, 150, 110], [252, 214, 150]], night: [[24, 34, 72], [60, 70, 118]] };
const LAND: Record<Time, number> = { day: 1, twilight: 0.85, night: 0.45 };

/** A 256×192 backdrop: sky, far hills, a tree line and the meadow; `forest` closes it in with trunks and moss. */
export function backdrop(time: Time, forest: boolean): Buffer {
  const p = new Pixels(256, 192);
  const [top, low] = SKY[time];
  const k = LAND[time];
  const t = (c: Rgb) => shade(c, k);
  for (let y = 0; y < 192; y++) for (let x = 0; x < 256; x++) p.set(x, y, [0, 1, 2].map((i) => Math.round(top[i]! + (low[i]! - top[i]!) * Math.min(1, y / 110))) as Rgb);
  if (time === 'night') for (let i = 0; i < 40; i++) p.set(Math.floor(noise(i, 1, 60) * 256), Math.floor(noise(i, 2, 60) * 90), [240, 240, 255]);
  if (time !== 'night' && !forest) for (const [x, y] of [[40, 30], [170, 18], [220, 44]]) for (let i = 0; i < 4; i++) p.ellipse(x! + i * 9, y! + (i % 2 ? -3 : 0), 10, 6, [252, 252, 255]);
  // far hills
  for (let x = 0; x < 256; x++) {
    const h = 78 + Math.sin(x / 31) * 8 + Math.sin(x / 13 + 1) * 3;
    for (let y = Math.floor(h); y < 112; y++) p.set(x, y, t(forest ? [70, 118, 96] : [124, 176, 132]));
  }
  // the tree line: round crowns, or tall trunks in the forest
  for (let x = -8; x < 264; x += forest ? 14 : 11) {
    const h = noise(x, 3, 61) * 10;
    if (forest) {
      p.rect(x + 4, 50, 6, 70, t([84, 62, 50]));
      p.ellipse(x + 7, 52 - h, 14, 22, t([42, 96, 66]));
    } else p.ellipse(x, 104 - h, 9, 12, t([70, 140, 82]));
  }
  // the meadow
  for (let y = 108; y < 192; y++)
    for (let x = 0; x < 256; x++) p.set(x, y, t(noise(x >> 2, y >> 1, 62) < 0.15 ? [96, 160, 84] : forest ? [88, 150, 96] : [124, 192, 104]));
  return p.png();
}

/** A platform: a 128×32 grassy (or dirt) oval with a darker rim, origin at its centre. */
export function platform(time: Time, kind: 'grass' | 'path'): Buffer {
  const p = new Pixels(128, 32);
  const k = LAND[time];
  const top: Rgb = kind === 'grass' ? [132, 200, 108] : [214, 186, 132];
  const rim: Rgb = kind === 'grass' ? [84, 150, 76] : [170, 138, 96];
  p.ellipse(64, 17, 62, 14, shade(rim, k));
  p.ellipse(64, 15, 60, 12, (x, y) => shade(noise(x >> 1, y, 63) < 0.2 ? rim : top, k));
  return p.png();
}

// ---------- items and field effects ----------

/** An item icon (32×32): a token in the item's colour with a highlight and a rim, or a capture orb. */
export function itemIcon(colour: Rgb, orb: boolean): Buffer {
  const p = new Pixels(32, 32);
  if (orb) {
    p.ellipse(16, 16, 11, 11, (x, y) => (y < 16 ? colour : [244, 240, 232]));
    p.rect(5, 15, 22, 2, INK);
    p.ellipse(16, 16, 3.5, 3.5, INK);
    p.ellipse(16, 16, 2, 2, WHITE);
    p.ellipse(12, 10, 2.5, 1.5, shade(colour, 1.5));
  } else {
    p.ellipse(16, 17, 10, 11, colour);
    p.rect(13, 3, 6, 5, shade(colour, 0.7));
    p.ellipse(12, 13, 3, 4, shade(colour, 1.4));
  }
  p.outline(INK);
  return p.png();
}

/** The field effects' atlas (4 frames of 32×32): a grass rustle (2 frames), footprints, a splash. */
export function effectAtlas(): Buffer {
  const p = new Pixels(128, 32);
  const blade = (ox: number, lean: number) => {
    for (let i = 0; i < 6; i++) {
      const x0 = ox + 6 + i * 4;
      for (let y = 0; y < 9; y++) p.set(x0 + Math.round((lean * (9 - y)) / 9), 22 + y, y < 3 ? [150, 214, 96] : [72, 160, 72]);
    }
  };
  blade(0, -3);
  blade(32, 3);
  for (const [x, y] of [[74, 26], [82, 22]]) p.ellipse(x!, y!, 2.5, 1.5, [120, 96, 70]);
  for (let i = 0; i < 8; i++) p.set(96 + 8 + i * 2, 20 + (i % 3), [210, 236, 255]);
  return p.png();
}
