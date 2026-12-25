import type { FeatureModelView } from '@opensinnoh/contracts';
import { nsOf, type Id } from '@opensinnoh/core';
import { TILE } from '../tiles.ts';
import { slotOf, type FeatureHost, type MapFeature } from './feature.ts';

/**
 * HeartGold's Azalea Gym (pokeheartgold src/field/gymmick/azalea.c): four Spinarak on ropes carry the player between
 * the platforms, and two switches pick the ropes of the second room. The saved slot (`MapFeatures` azalea-gym) holds
 * the stop each Spinarak hangs at and the switches. A coord event before a stop starts the ride: the player steps on,
 * the Spinarak runs its rope at two units a tick, the camera shakes where it arrives and the player steps off. A
 * Spinarak is two tiles long; the following Pokémon rides behind the player.
 */

type Spot = readonly [x: number, z: number];

/** The stops (tiles), as the scripts number them: three to a row, from the entrance. */
const STOPS: readonly Spot[] = [31, 24, 16, 9].flatMap((z) => [3, 9, 15].map((x): Spot => [x, z]));
/** From these stops (the far end of a rope) the Spinarak goes back: the player steps on and off southwards. */
const FAR = new Set([3, 4, 5, 9, 10, 11]);
/** The ropes, near end to far end, by the corners they turn at. */
const ROPES: { near: number; far: number; via: Spot[] }[] = [
  { near: 0, far: 4, via: [[3, 29], [9, 29], [9, 27], [15, 28], [15, 25], [9, 25]] },
  { near: 1, far: 5, via: [[9, 29], [3, 29], [3, 27], [9, 26], [9, 25], [15, 25]] },
  { near: 2, far: 3, via: [[15, 28], [9, 27], [9, 26], [3, 27]] },
  { near: 6, far: 9, via: [[3, 12], [9, 13], [9, 10], [3, 10]] },
  { near: 6, far: 10, via: [[3, 12], [9, 13]] },
  { near: 7, far: 9, via: [[9, 14], [15, 14], [15, 11], [9, 12], [9, 10], [3, 10]] },
  { near: 7, far: 11, via: [[9, 14], [15, 14]] },
  { near: 7, far: 10, via: [[9, 14], [15, 14], [15, 11], [9, 12]] },
];
const FIRST_ROOM = [0, 1, 2];
/** The second room's ropes (indexes of ROPES) by the switches' value: the ones a Spinarak can run along. */
const SECOND_ROOM = [[5], [3, 6], [7], [4, 6]];

const PROP = { rope: 115, ropeLeft: 116, leverLeft: 117, spinarak: 118, leverRight: 122 } as const;
/** SEQ_SE_GS_ITOMARU_ROBO (the ride) and SEQ_SE_DP_KI_GASYAN (a switch), HeartGold's numbers. */
const SE_RIDE = 2171;
const SE_SWITCH = 1561;
/** World units a tick. */
const SPEED = 2;
const WAIT_ON = 4;
const WAIT_OFF = 8;
/** The arrival's camera shake: a unit there and back twice, two ticks each. */
const SHAKE_TICKS = 7;

interface Ride {
  spinarak: number;
  south: boolean;
  to: number;
  /** The corners from the start to the end, in world units, the one it runs from and how far along it is. */
  path: Spot[];
  leg: number;
  along: number;
  state: 'on' | 'wait' | 'run' | 'shake' | 'rest' | 'off';
  ticks: number;
}

export class AzaleaGym implements MapFeature {
  /** Where each Spinarak is (world units of its front tile's corner), now and last tick. */
  private readonly at: { cur: Spot; prev: Spot }[];
  private ride: Ride | null = null;
  private turning = false;
  private readonly ns: string;

  constructor(private readonly h: FeatureHost) {
    this.ns = nsOf(h.zone().id);
    this.at = this.slot.spinarak.map((stop) => {
      const [x, z] = STOPS[stop]!;
      return { cur: [x * TILE, z * TILE], prev: [x * TILE, z * TILE] };
    });
  }

  private get slot() {
    return slotOf(this.h.state, 'azalea-gym');
  }

  /** BeginAzaleaGymSpinarakRide: the Spinarak at `stop` runs its rope for the switches as they are. */
  start(stop: number): void {
    if (this.ride) throw new Error('world: a Spinarak runs already');
    const spinarak = this.slot.spinarak.indexOf(stop);
    const rope = [...FIRST_ROOM, ...SECOND_ROOM[this.slot.switches]!].map((i) => ROPES[i]!).find((r) => r.near === stop || r.far === stop);
    if (spinarak < 0 || !rope) throw new Error(`world: no Spinarak runs from stop ${stop} (${JSON.stringify(this.slot)})`);
    const south = FAR.has(stop);
    const corners = [STOPS[rope.near]!, ...rope.via, STOPS[rope.far]!].map(([x, z]): Spot => [x * TILE, z * TILE]);
    this.ride = { spinarak, south, to: south ? rope.near : rope.far, path: south ? corners.reverse() : corners, leg: 0, along: 0, state: 'on', ticks: 0 };
    this.step1();
  }

  /** One step on or off the Spinarak. */
  private step1(): void {
    this.h.applySteps(this.h.hero(), [{ op: this.ride!.south ? 'walk_normal_south' : 'walk_normal_north', count: 1 }]);
  }

  /** FlipAzaleaGymSwitch: it turns at once; the script waits for its sound. */
  flip(index: number): void {
    if (index !== 0 && index !== 1) throw new Error(`world: no Azalea Gym switch ${index}`);
    this.slot.switches ^= 1 << index;
    this.h.sound.playNative(SE_SWITCH, this.ns);
    this.turning = true;
  }

  busy(): boolean {
    return this.ride !== null || this.turning;
  }

  step(): void {
    for (const s of this.at) s.prev = s.cur;
    if (this.turning && !this.h.sound.playingNative(SE_SWITCH, this.ns)) this.turning = false;
    const r = this.ride;
    if (!r) return;
    const hero = this.h.hero();
    const walked = !hero.script && !hero.motion;
    switch (r.state) {
      case 'on':
        if (walked) this.next(r, 'wait');
        return;
      case 'wait':
        if (r.ticks++ < WAIT_ON) return;
        this.h.sound.playNative(SE_RIDE, this.ns);
        return this.next(r, 'run');
      case 'run':
        return this.run(r);
      case 'shake': {
        const t = r.ticks++;
        this.h.shiftCamera(0, t < SHAKE_TICKS && t % 4 < 2 ? (r.south ? 1 : -1) : 0);
        if (t === SHAKE_TICKS) this.next(r, 'rest');
        return;
      }
      case 'rest':
        if (r.ticks++ < WAIT_OFF) return;
        this.step1();
        return this.next(r, 'off');
      case 'off':
        if (walked) this.ride = null;
    }
  }

  private next(r: Ride, state: Ride['state']): void {
    r.state = state;
    r.ticks = 0;
  }

  /** A tick along the rope: a corner ends the tick's run, and the last one the ride. */
  private run(r: Ride): void {
    const [ax, az] = r.path[r.leg]!;
    const [bx, bz] = r.path[r.leg + 1]!;
    const length = Math.hypot(bx - ax, bz - az);
    r.along += SPEED;
    const f = Math.min(1, r.along / length);
    const pos: Spot = [ax + (bx - ax) * f, az + (bz - az) * f];
    this.at[r.spinarak]!.cur = pos;
    if (f === 1) {
      r.leg++;
      r.along = 0;
    }
    if (r.leg < r.path.length - 1) return this.h.carryPlayer(pos[0] - r.path[0]![0], pos[1] - r.path[0]![1]);
    this.h.sound.stopNative(SE_RIDE, this.ns);
    this.slot.spinarak[r.spinarak] = r.to;
    const [x, z] = STOPS[r.to]!;
    this.h.placePlayer(x, z + (r.south ? 1 : 0), { x, z: z + (r.south ? 0 : 1) });
    this.next(r, 'shake');
  }

  view(): ReturnType<MapFeature['view']> {
    const { tick } = this.h.state;
    const prop = (n: number) => `${this.ns}:prop/room/${n}` as Id;
    const models = this.at.map(({ cur, prev }, i): FeatureModelView => ({
      key: `azalea-spinarak-${i}`,
      prop: prop(PROP.spinarak),
      position: [cur[0] + TILE / 2, 0, cur[1]],
      prev: [prev[0] + TILE / 2, 0, prev[1]],
      rotation: [0, 0, 0],
      ...(this.ride?.spinarak === i && this.ride.state === 'run' ? { clip: { name: 'pose-0', tick: tick % 30 } } : {}),
    }));
    // A switch's lever (its second picture from tick 2) and its ropes (the second clip) turn together.
    const { switches } = this.slot;
    const pose = (n: number, on: boolean) => ({ prop: prop(n), clip: on ? 'pose-1' : 'pose-0', tick: tick % 3 });
    const lever = (n: number, on: boolean) => ({ prop: prop(n), tick: on ? 2 : 0 });
    const [left, right] = [(switches & 1) !== 0, (switches & 2) !== 0];
    return { effects: [], features: { models, propPoses: [pose(PROP.ropeLeft, left), lever(PROP.leverLeft, left), pose(PROP.rope, right), lever(PROP.leverRight, right)] } };
  }
}
