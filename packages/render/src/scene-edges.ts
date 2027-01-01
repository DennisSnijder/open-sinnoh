import { ARRIVAL_WAIT, DELTA, LEAVE_TICKS, TILE, type ActorView, type Vec3 } from '@opensinnoh/world';

/**
 * How an object a script adds outside the DS's 16×12 tiles, but in a bigger view, comes into the picture
 * (ActorView.arrival): it walks in from further out over its first walk, or fades in. Its place in the world is
 * its script's all the while.
 */

/** Nobody hurries in faster than this (ticks a tile), nor at more than twice their pace. */
const FASTEST = 3;

/** An object on its way in: how many tiles further out it starts, and whether it is in the picture there already. */
export interface WayIn {
  behind: number;
  fades: boolean;
}

/** The way in for a first walk; `seen` tells whether the view shows the object that many tiles behind its place. */
export function wayIn(walk: NonNullable<NonNullable<ActorView['arrival']>['walk']>, seen: (behind: number) => boolean): WayIn {
  const most = Math.max(0, Math.min(walk.behind, walk.tiles, Math.floor(walk.ticks / FASTEST) - walk.tiles));
  for (let behind = 0; behind <= most; behind++) if (!seen(behind)) return { behind, fades: false };
  return { behind: most, fades: true };
}

/** How much of an arriving object shows, 0–1. */
export function arrived({ ticks, walk }: NonNullable<ActorView['arrival']>, way: WayIn | null): number {
  if (!walk) return Math.max(0, Math.min(1, (ticks - ARRIVAL_WAIT) / LEAVE_TICKS));
  return way?.fades ? Math.min(1, walk.done / Math.min(walk.ticks, LEAVE_TICKS)) : 1;
}

/** The object `behind` tiles further out, catching up over its walk; its legs keep up with what it is drawn to walk. */
export function onTheWayIn(v: ActorView, behind: number, heightAt: (x: number, z: number, y: number) => number): ActorView {
  const { walk } = v.arrival!;
  if (!walk || !behind) return v;
  const [dx, dz] = DELTA[walk.dir];
  const at = (p: Vec3, done: number): Vec3 => {
    const back = behind * TILE * (1 - done / walk.ticks);
    const [x, z] = [p[0] - dx * back, p[2] - dz * back];
    return [x, back ? heightAt(x, z, p[1]) : p[1], z];
  };
  const walked = ((walk.tiles + behind) * TILE * walk.done) / walk.ticks;
  // A walked tile is half the 16-frame loop, a run one a quarter (world sprite-anim.ts).
  return { ...v, cur: at(v.cur, walk.done), prev: at(v.prev, walk.done - 1), animTick: Math.floor(walked / (v.anim === 'run' ? 4 : 2)) % 16 };
}
