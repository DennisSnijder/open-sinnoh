/**
 * The Pokédex size page's weight check (decomp applications/pokedex/ov21_021E737C.c, ov21_021E68F4.c): the scale's
 * whole motion, a frame a game tick, worked out as the check opens. Close weights rock the beam twice first, then it
 * tips (faster the larger the difference), and past 75 kg of it the lighter side is thrown up and lands with a shake.
 */
import type { DexScaleFrame } from '@opensinnoh/contracts';

/** The player's weight on the scale in hectograms: what the page's own text says in words, in Platinum and in HeartGold. */
export const trainerWeight = (ns: string, gender: 'male' | 'female'): number => (ns === 'heartgold' ? { male: 400, female: 410 } : { male: 380, female: 340 })[gender];

/** By the difference in hectograms (the first row whose `max` holds it): the rock, the beam's speed and angle (65536 a turn), the throw's speed in px a tick (null: none). */
const MOTIONS: readonly { max: number; rock?: true; speed: number; angle: number; throw: number | null }[] = [
  { max: 0, rock: true, speed: 0x80, angle: 0, throw: null },
  { max: 10, rock: true, speed: 0x80, angle: 0x2d8, throw: null },
  { max: 20, rock: true, speed: 0x80, angle: 0x222, throw: null },
  { max: 30, rock: true, speed: 0x80, angle: 0x2d8, throw: null },
  { max: 40, rock: true, speed: 0x80, angle: 0x38e, throw: null },
  { max: 50, speed: 0x80, angle: 0x444, throw: null },
  { max: 60, speed: 0x80, angle: 0x4fa, throw: null },
  { max: 70, speed: 0x80, angle: 0x5b0, throw: null },
  { max: 150, speed: 0x80, angle: 0xaaa, throw: null },
  { max: 300, speed: 0x100, angle: 0xaaa, throw: null },
  { max: 500, speed: 0x180, angle: 0xaaa, throw: null },
  { max: 750, speed: 0x200, angle: 0xaaa, throw: null },
  { max: 1050, speed: 0x280, angle: 0xaaa, throw: 0 },
  { max: 1550, speed: 0x300, angle: 0xaaa, throw: -2 },
  { max: 2350, speed: 0x380, angle: 0xaaa, throw: -4 },
  { max: 3500, speed: 0x400, angle: 0xaaa, throw: -8 },
  { max: 0xffff, speed: 0x480, angle: 0xaaa, throw: -16 },
];
/** One degree, and the rock's three. */
const DEGREE = 182;
const ROCK = 546;
/** The beam's half length and its middle (DS px). */
const ARM = 56;
const CENTRE = [128, 64] as const;

export function scaleFrames(pokemon: number, trainer: number): DexScaleFrame[] {
  const motion = MOTIONS.find((m) => m.max >= Math.abs(pokemon - trainer))!;
  const trainerHeavier = pokemon < trainer;
  const out: DexScaleFrame[] = [];
  let angle = 0;
  const push = (offset: readonly [number, number] = [0, 0]) => {
    const a = (angle / 65536) * 2 * Math.PI;
    const [x, y] = [ARM * Math.cos(a), ARM * Math.sin(a)];
    const thrown = (on: boolean): [number, number] => (on ? [offset[0], offset[1]] : [0, 0]);
    const side = (sign: 1 | -1, off: [number, number]): DexScaleFrame['trainer'] => {
      const tray: [number, number] = [Math.floor(CENTRE[0] + sign * x), Math.floor(CENTRE[1] + sign * y)];
      return { x: tray[0] + off[0], y: tray[1] + off[1], tray };
    };
    out.push({ angle: a, trainer: side(1, thrown(!trainerHeavier)), pokemon: side(-1, thrown(trainerHeavier)) });
  };
  /** Turns the beam by `speed` a tick to `to`; the tick it would pass it settles there. */
  const turn = (to: number, speed: number) => {
    for (;;) {
      const next = angle + speed;
      const past = speed < 0 ? next < to : next > to;
      angle = past ? to : next;
      push();
      if (past) return;
    }
  };
  push();
  if (motion.rock) {
    const dir = trainerHeavier ? -1 : 1;
    for (let round = 0; round < 2; round++) {
      turn(-ROCK * dir, -DEGREE * dir);
      turn(ROCK * dir, DEGREE * dir);
      turn(0, -DEGREE * dir);
    }
  }
  const down = trainerHeavier ? 1 : -1;
  turn(motion.angle * down, motion.speed * down);
  if (motion.throw !== null) {
    for (let t = 1; t <= Math.max(1, -2 * motion.throw); t++) push([0, motion.throw * t + Math.floor((t * t) / 2)]);
    for (const x of [2, 2, -2, -2, 0]) push([x, 0]);
  }
  return out;
}
