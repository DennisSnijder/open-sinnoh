import * as THREE from 'three';
import { TILE } from '@opensinnoh/world';
import { cutAt, cutPlanes, type Hole, holeOver, type Plane, spritePlanes, type Standing } from './cutaway.ts';
import { landBetween } from './land-between.ts';

/**
 * Whom the angled camera's cutaway opens for besides the player: a person, an item or a sign that land hides from the
 * angled camera and not from the DS's. What the DS hides too stays hidden, but beside the player: their own hole shows part of
 * whoever is next to them under a bridge, so it opens for all of them. What the DS's picture of the place does not reach is
 * left alone.
 */

/** The DS's picture around the player (world units, to the sides and north or south), and how far past it a hole starts to open. */
const PICTURE = [8.5 * TILE, 6.5 * TILE] as const;
const NEAR = 1.4;
/** A hole that comes or goes because someone walks opens or closes over so many ticks. */
const TICKS = 10;
/** The points of a figure that are looked at: the parts of its width from its middle, and of its height. */
const ACROSS = [-0.6, 0, 0.6] as const;
const UPWARD = [0.15, 0.5, 0.85] as const;
/** So many of the nine points more hidden than on the DS open the hole: a leaf over a shoulder does not. */
const HIDDEN = 2;

/** Where the ray from `eye` through `through` first meets a sprite's planes, or comes to where a hole's end the cut. */
function firstMet(eye: THREE.Vector3, through: THREE.Vector3, planes: [Plane, Plane] | [Plane, Plane, Plane, Plane]): THREE.Vector3 {
  const along = through.clone().sub(eye);
  const [lean, upright, head = Infinity, deck = Infinity] = planes.map(([normal, point]) => normal.dot(point.clone().sub(eye)) / normal.dot(along)) as [number, number, number?, number?];
  return eye.clone().addScaledVector(along, cutAt([lean, upright, head, deck]));
}

type ChunkAt = Parameters<typeof landBetween>[2];

/** How many of a figure's points land hides from a camera; `planes`: where its sprite is, or up to where the hole cuts. */
function hidden({ feet, figure }: Standing, { at: eye, up }: Eye, planes: Parameters<typeof firstMet>[2], chunkAt: ChunkAt): number {
  let n = 0;
  for (const u of UPWARD)
    for (const x of ACROSS) {
      const at = feet.clone().addScaledVector(up, figure.low + (figure.top - figure.low) * u);
      at.x += figure.half * x;
      if (landBetween(firstMet(eye, at, planes), eye, chunkAt)) n++;
    }
  return n;
}

/** Whether the holes over two characters meet in a camera's picture. */
function meet(a: Standing, b: Standing, { up, facing }: Eye): boolean {
  const [one, other] = [holeOver(a.figure), holeOver(b.figure)];
  const apart = a.feet.clone().addScaledVector(up, one.middle).sub(b.feet).addScaledVector(up, -other.middle);
  return apart.addScaledVector(facing, -apart.dot(facing)).length() < one.radius + other.radius;
}

/** A camera as it looks at the field: where it is, its picture's up, and the way back to it. */
export interface Eye {
  at: THREE.Vector3;
  up: THREE.Vector3;
  facing: THREE.Vector3;
}

export interface Seen {
  /** The camera's target. */
  middle: THREE.Vector3;
  /** The player, for whom the cutaway is always open. */
  player: Standing | null;
  ds: Eye;
  angled: Eye;
  chunkAt: ChunkAt;
}

/** The holes over everyone but the player. */
export class Sight {
  /** By character: whether it wants a hole, and how open that is, at the last tick. */
  private readonly by = new Map<string, { tick: number; wants: boolean; open: number }>();

  holes(others: ReadonlyMap<string, Standing>, tick: number, { middle, player, ds, angled, chunkAt }: Seen): Hole[] {
    const out: Hole[] = [];
    for (const key of this.by.keys()) if (!others.has(key)) this.by.delete(key);
    for (const [key, standing] of others) {
      const { feet } = standing;
      const far = Math.max(Math.abs(feet.x - middle.x) / PICTURE[0], Math.abs(feet.z - middle.z) / PICTURE[1]);
      if (far >= NEAR) {
        this.by.delete(key);
        continue;
      }
      let s = this.by.get(key);
      if (!s || s.tick !== tick) {
        const now = hidden(standing, angled, cutPlanes(standing, angled.facing), chunkAt);
        // Under the DS's camera no sprite is lifted over a stair (actors.ts).
        const wants = now >= HIDDEN && ((player && meet(player, standing, angled)) || now - hidden(standing, ds, spritePlanes({ ...standing, lift: new THREE.Vector3() }), chunkAt) >= HIDDEN);
        const step = s ? Math.max(0, tick - s.tick) / TICKS : 1;
        s = { tick, wants, open: THREE.MathUtils.clamp((s?.open ?? 0) + (wants ? step : -step), 0, 1) };
        this.by.set(key, s);
      }
      const open = THREE.MathUtils.smoothstep(s.open, 0, 1) * (1 - THREE.MathUtils.smoothstep(far, 1, NEAR));
      if (open > 0) out.push({ ...standing, open });
    }
    return out;
  }

  clear(): void {
    this.by.clear();
  }
}
