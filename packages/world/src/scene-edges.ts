import type { Facing } from '@opensinnoh/contracts';
import { advance, walk, type Actor, type Motion } from './npc.ts';
import { DELTA, OPPOSITE, parseAction } from './movement.ts';

/**
 * People a scene takes away or brings in at the edge of the DS's 16×12 tiles, which a bigger view sees happen
 * (FieldView.leaving, ActorView.arrival). Presentation only: a leaver is no longer among the world's objects, and an
 * arriving object is where its script has it.
 */

/** How long a leaver takes to fade out. */
export const LEAVE_TICKS = 12;
/** One who has not walked for so long (ticks) stands still: they fade out where they are. */
const STOOD = 90;
/** A leaver this near to the player (tiles) is gone before they meet. */
const MEET = 3;
/** One who is there again this near to where they left (tiles) is not to be seen twice. */
const TWICE = 16;
/** The renderer draws none as far away as this (tiles). */
const FAR = 32;

/** The last steps of an actor: which way, how fast, and when the latest started (`World.stepCount`). */
export interface Way {
  dir: Facing;
  ticks: number;
  anim: 'walk' | 'run';
  at: number;
}

/** The way of a walk of one tile; null for jumps and steps that are none. */
export function wayOf(a: Actor, m: Motion, at: number): Way | null {
  const dir = (Object.keys(DELTA) as Facing[]).find((d) => a.x - m.fromX === DELTA[d][0] && a.z - m.fromZ === DELTA[d][1]);
  return dir && !m.jump && m.anim !== 'stand' ? { dir, ticks: m.ticks, anim: m.anim, at } : null;
}

export interface EdgeHost {
  /** Someone could walk from tile x/z (at height y) one tile on: the height there, or null. */
  walkable(a: Actor, x: number, z: number, y: number, dir: Facing): number | null;
  /** The ground under it, its place and what a step stirs up, as for any other object. */
  moved(a: Actor, ended: Motion | null): void;
  stepStarted(a: Actor, m: Motion): void;
  player(): { x: number; z: number };
}

/** How many tiles someone at x/z can walk that way, up to `most`. */
function room(host: EdgeHost, a: Actor, x: number, z: number, y: number, dir: Facing, most: number): number {
  const [dx, dz] = DELTA[dir];
  for (let n = 0; n < most; n++) {
    const next = host.walkable(a, x, z, y, dir);
    if (next === null) return n;
    x += dx;
    z += dz;
    y = next;
  }
  return most;
}

interface Leaver {
  key: number;
  actor: Actor;
  way: Way | null;
  /** Ticks of its fade so far; 0 before it. */
  fading: number;
}

/** The objects scripts removed, on their way out of a bigger view. */
export class Leavers {
  private list: Leaver[] = [];
  private last = 0;

  constructor(private readonly host: EdgeHost) {}

  /** `a` was just removed; `now`: the world's tick. Its key. */
  add(a: Actor, now: number): number {
    const way = a.way && now - a.way.at <= STOOD && a.facing === a.way.dir ? a.way : null;
    a.script = null;
    this.list.push({ key: ++this.last, actor: a, way, fading: 0 });
    return this.last;
  }

  /** The object is there again: whoever of it is still on the way out nearby fades at once. */
  back(a: Actor): void {
    for (const l of this.list) {
      const { localId, zone, x, z } = l.actor;
      if (localId === a.localId && zone === a.zone && Math.max(Math.abs(x - a.x), Math.abs(z - a.z)) <= TWICE) l.fading ||= 1;
    }
  }

  clear(): void {
    this.list = [];
  }

  actors(): Actor[] {
    return this.list.map((l) => l.actor);
  }

  view(): { key: number; actor: Actor; fade: number }[] {
    return this.list.map(({ key, actor, fading }) => ({ key, actor, fade: 1 - fading / LEAVE_TICKS }));
  }

  /** One tick: they walk on the way they went for as long as they can, and are faded out by the end of it. */
  step(during: (key: number, step: () => void) => void): void {
    const p = this.host.player();
    for (const l of this.list) {
      const a = l.actor;
      a.prev = [...a.cur];
      a.airPrev = a.air;
      a.jumpPrev = a.jump;
      if (l.fading) l.fading++;
      const { way } = l;
      const ahead = (most: number) => (way ? room(this.host, a, a.x, a.z, a.y, way.dir, most) : 0);
      if (way && !a.motion && ahead(1)) {
        walk(a, way.dir, way.ticks, way.anim, 'auto');
        during(l.key, () => this.host.stepStarted(a, a.motion!));
      }
      const left = (a.motion ? a.motion.ticks - a.motion.elapsed : 0) + (way ? ahead(Math.ceil(LEAVE_TICKS / way.ticks)) * way.ticks : 0);
      if (left <= LEAVE_TICKS) l.fading ||= 1;
      if (Math.max(Math.abs(a.x - p.x), Math.abs(a.z - p.z)) <= MEET) l.fading ||= 1;
      const ended = advance(a);
      during(l.key, () => this.host.moved(a, ended));
    }
    this.list = this.list.filter(({ fading, actor: a }) => fading < LEAVE_TICKS && Math.max(Math.abs(a.x - p.x), Math.abs(a.z - p.z)) < FAR);
  }
}

/** How long an object just added may take to start walking (ticks): later it comes standing. */
export const ARRIVAL_WAIT = 4;
/** How long one that comes standing counts as arriving (ticks since it was added). */
const ARRIVAL_TICKS = ARRIVAL_WAIT + LEAVE_TICKS;

/** An object a script added: how long ago, and its first walk in one direction (ActorView.arrival). */
export interface Arrival {
  ticks: number;
  walk?: { dir: Facing; tiles: number; ticks: number; done: number; behind: number };
}

/** One tick of an arrival, once the tick's steps have started; null when it is over. */
export function stepArrival(a: Actor, now: Arrival, host: EdgeHost): Arrival | null {
  const ticks = now.ticks + 1;
  if (now.walk) {
    const done = now.walk.done + 1;
    return done > now.walk.ticks ? null : { ticks, walk: { ...now.walk, done } };
  }
  const m = a.motion;
  const way = m?.kind === 'walk' && m.elapsed === 0 ? wayOf(a, m, 0) : null;
  if (way && ticks <= ARRIVAL_WAIT) {
    const tiles = 1 + straightOn(a, way);
    const back = OPPOSITE[way.dir];
    return { ticks, walk: { dir: way.dir, tiles, ticks: tiles * way.ticks, done: 1, behind: room(host, a, m!.fromX, m!.fromZ, a.y, back, tiles) } };
  }
  return ticks > ARRIVAL_TICKS ? null : { ticks };
}

/** How many more steps of its script go on the same way at the same pace. */
function straightOn(a: Actor, way: Way): number {
  const s = a.script;
  if (!s) return 0;
  let n = 0;
  for (let i = s.index; i < s.steps.length; i++) {
    const step = s.steps[i]!;
    const action = parseAction(step.op);
    if (action?.kind !== 'walk' || action.dir !== way.dir || action.ticks !== way.ticks) break;
    n += step.count - (i === s.index ? s.done : 0);
  }
  return n;
}
