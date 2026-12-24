/**
 * The Hall of Fame's confetti (behavioral reference: pret/pokeplatinum src/cutscenes/hall_of_fame.c
 * HallOfFame_InitConfettiTask and HallOfFame_DoConfettiAnimation; independent implementation): 48 tumbling quads from a
 * fixed seed, one step a tick. The induction never sends its camera to the 3D hardware, so the coordinates are the
 * screen itself: 4096 units from its centre to an edge.
 */
import { Lcrng } from '@opensinnoh/core';

const COUNT = 48;
const SEED = 13716;
const ONE = 4096;
/** Half a quad, and its fall per step. */
const HALF = { x: 156, y: 205 };
const FALL = 85;
/** RGB, 0-31. */
const COLORS = [[16, 28, 21], [31, 16, 29], [8, 8, 31], [6, 31, 31], [31, 31, 0], [9, 31, 0], [31, 18, 0], [22, 0, 31]] as const;

interface Fleck {
  /** The quad's centre before the first step. */
  x: number;
  y: number;
  /** Turns about X, Y and Z before the first step and at each one, in 65536ths. */
  turn: number[];
  speed: number[];
  color: readonly [number, number, number];
}

const FLECKS: Fleck[] = (() => {
  const rng = new Lcrng(SEED);
  return Array.from({ length: COUNT }, (_, i) => {
    const x = -ONE + (rng.next() % 8192) - HALF.x;
    const y = ONE + (rng.next() % 8192) - HALF.y;
    rng.next(); // its depth, which only sorts the quads
    let speed: number[] = [];
    // The speeds are drawn for each corner: the last corner's stay.
    for (let corner = 0; corner < 4; corner++) speed = [0, 1, 2].map(() => 512 + (rng.next() % 512));
    const spins = rng.next() & 7;
    return { x, y, turn: speed.map((s) => s * spins), speed, color: COLORS[i % COLORS.length]! };
  });
})();

export interface Quad {
  /** The four corners in 256x192 pixels. */
  corners: [number, number][];
  /** RGB, 0-31. */
  color: number[];
}

/** The quads `step` steps after the confetti began. */
export function confettiQuads(step: number): Quad[] {
  return FLECKS.map((f) => {
    // A quad whose top edge reaches the bottom of the screen starts again a screen higher.
    let top = f.y + 2 * HALF.y - FALL * step;
    if (top <= -ONE) top += 2 * ONE * Math.ceil((-ONE - top + 1) / (2 * ONE));
    const y = top - 2 * HALF.y;
    const [ax, ay, az] = f.turn.map((t, i) => ((t + f.speed[i]! * step) * Math.PI) / 32768) as [number, number, number];
    // About Z, then Y, then X.
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([cx, cy]): [number, number] => {
      const [px, py] = [cx! * HALF.x, cy! * HALF.y];
      const [zx, zy] = [px * Math.cos(az) - py * Math.sin(az), px * Math.sin(az) + py * Math.cos(az)];
      const [yx, yz] = [zx * Math.cos(ay), -zx * Math.sin(ay)];
      return [128 + ((f.x + yx) / ONE) * 128, 96 - ((y + zy * Math.cos(ax) - yz * Math.sin(ax)) / ONE) * 96];
    });
    // The quad glows in its own colour. A grey light and one of that colour, from opposite sides, brighten it as it turns
    // (diffuse 20/31, and the specular's half vector against the view).
    const [ny, nz] = [Math.sin(ax) * Math.cos(ay), -Math.cos(ax) * Math.cos(ay)];
    const side = (nz - ny) * Math.SQRT1_2;
    const lit = (toward: number, half: number) => (toward > 0 ? (toward * 20) / 31 + Math.max(0, half) ** 2 : 0);
    const grey = 11 * lit(side, (nz * (1 + Math.SQRT1_2) - ny * Math.SQRT1_2) / 2);
    const own = lit(-side, (nz * (1 - Math.SQRT1_2) + ny * Math.SQRT1_2) / 2);
    return { corners, color: f.color.map((c) => Math.min(31, c * (1 + own) + grey)) };
  });
}

export function drawConfetti(g: CanvasRenderingContext2D, step: number): void {
  for (const { corners, color } of confettiQuads(step)) {
    g.fillStyle = `rgb(${color.map((c) => Math.round((c * 255) / 31)).join(' ')})`;
    g.beginPath();
    for (const [x, y] of corners) g.lineTo(x, y);
    g.fill();
  }
}
