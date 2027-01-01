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
/** What a tile on the way out costs the way they went and sideways, and a turn beside it; the most a way out may cost. */
const ONWARD = 1;
const ASIDE = 2;
const TURN = 4;
const LONGEST = 40;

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
  /** The tile that way leads to another map: a door, stairs, a cave's mouth, the mat at an exit. */
  exit(a: Actor, x: number, z: number, y: number, dir: Facing): boolean;
  /** Someone who looks the same is as near as this (tiles): another grunt, or the same person where the script wants them next. */
  twin(a: Actor, near: number): boolean;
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

/**
 * How far (tiles) the longest pictures reach, 21:9 and an upright phone: the camera looks north and sees furthest there.
 * Someone beside the DS's tiles is in the one, someone above or below them in the other.
 */
const DS = { side: 8, north: 6, south: 6 };
const WIDE = { side: 16, north: 10, south: 8 };
const UPRIGHT = { side: 11, north: 30, south: 17 };

interface Step {
  x: number;
  z: number;
  y: number;
  dir: Facing;
  /** The steps up to this one. */
  path: Facing[];
  exit?: true;
}

/**
 * The way out of the picture for one whose straight way is blocked: to where nobody sees them or to the next map, with few
 * turns, never back the way they came nor through the DS's own picture. Empty when there is none, or when nobody should
 * look at them for so long (`twin`).
 */
function wayOut(host: EdgeHost, a: Actor, way: Way): Facing[] {
  if (host.twin(a, TWICE)) return [];
  const p = host.player();
  const beyond = (x: number, z: number, { side, north, south }: typeof DS) => Math.abs(x - p.x) > side || p.z - z > north || z - p.z > south;
  const view = Math.abs(a.x - p.x) > DS.side ? WIDE : UPRIGHT;
  // By cost: the first that arrives is the best.
  const open: Step[][] = [[{ x: a.x, z: a.z, y: a.y, dir: a.facing, path: [] }]];
  const seen = new Set<string>();
  const key = (x: number, z: number, dir: Facing) => `${x},${z},${dir}`;
  for (let cost = 0; cost < open.length; cost++) {
    for (const s of open[cost] ?? []) {
      if (s.exit || beyond(s.x, s.z, view)) return s.path;
      if (seen.has(key(s.x, s.z, s.dir))) continue;
      seen.add(key(s.x, s.z, s.dir));
      for (const dir of [s.dir, ...(Object.keys(DELTA) as Facing[]).filter((d) => d !== s.dir)]) {
        if (dir === OPPOSITE[way.dir] || dir === OPPOSITE[s.dir]) continue;
        const then = cost + (dir === way.dir ? ONWARD : ASIDE) + (dir === s.dir ? 0 : TURN);
        const [x, z] = [s.x + DELTA[dir][0], s.z + DELTA[dir][1]];
        if (then > LONGEST || !beyond(x, z, DS) || seen.has(key(x, z, dir))) continue;
        const exit = host.exit(a, s.x, s.z, s.y, dir);
        const y = exit ? s.y : host.walkable(a, s.x, s.z, s.y, dir);
        if (y !== null) (open[then] ??= []).push({ x, z, y, dir, path: [...s.path, dir], ...(exit ? { exit } : {}) });
      }
    }
  }
  return [];
}

interface Leaver {
  key: number;
  actor: Actor;
  way: Way | null;
  /** The steps of their way out (`wayOut`) still to walk, after which they go straight on; looked for once. */
  route: Facing[] | null;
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
    this.list.push({ key: ++this.last, actor: a, way, route: null, fading: 0 });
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

  /** How many of its next tiles, up to `most`, a leaver can still walk: its way out, then straight on. */
  private free({ actor: a, route }: Leaver, most: number): number {
    let { x, z, y, facing: dir } = a;
    for (let n = 0; n < most; n++) {
      dir = route?.[n] ?? dir;
      const next = this.host.walkable(a, x, z, y, dir);
      if (next === null) return n + 1 === route?.length && this.host.exit(a, x, z, y, dir) ? n + 1 : n;
      x += DELTA[dir][0];
      z += DELTA[dir][1];
      y = next;
    }
    return most;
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
      const soon = way ? Math.ceil(LEAVE_TICKS / way.ticks) : 0;
      if (way && !a.motion && !l.fading && !l.route && this.free(l, soon + 1) <= soon) l.route = wayOut(this.host, a, way);
      if (way && !a.motion && this.free(l, 1)) {
        walk(a, l.route?.shift() ?? a.facing, way.ticks, way.anim, 'auto');
        during(l.key, () => this.host.stepStarted(a, a.motion!));
      }
      const left = (a.motion ? a.motion.ticks - a.motion.elapsed : 0) + (way ? this.free(l, soon) * way.ticks : 0);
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
