import type { FeatureModelView, Gondola } from '@opensinnoh/contracts';
import { nsOf, type Id } from '@opensinnoh/core';
import { TILE } from '../tiles.ts';
import { slotOf, type FeatureHost, type MapFeature } from './feature.ts';

/**
 * HeartGold's Blackthorn Gym (pokeheartgold's gymmick 6, asm overlay_04): three gondolas over lava. The player walks on
 * their decks; a step onto a gondola's middle turns it a quarter clockwise, and one onto the plate right or left of it
 * drives it that way. What meets the rock goes back to where it began. The saved slot (`MapFeatures` blackthorn-gym)
 * holds each one's tile and quarter turn.
 */

type Spot = readonly [x: number, z: number];

/** The lava: walls for the player off a deck, and the only ground a gondola moves over. */
const LAVA = 'MAGMA';
/** SEQ_SE_GS_GONDORA_IDOU and _KABEHIT, HeartGold's numbers. */
const SE_MOVE = 2306;
const SE_HIT = 2324;
/** World units and ticks a tile, a quarter turn's ticks, and how high the models stand. */
const SPEED = 8;
const TURN_TICKS = 16;
const DECK_Y = 48;

/** A column or row of tiles about the middle, as the gondola stands without a turn. */
const line = (n: number, x: (i: number) => number, z: (i: number) => number): Spot[] => Array.from({ length: n }, (_, i) => [x(i), z(i)] as const);
const COLUMN = -2;

interface Kind {
  prop: number;
  /** How far one run takes it. */
  run: number;
  /** The tiles beside it that must be lava for a tile's way right and left. */
  right: Spot[];
  left: Spot[];
  /** The tiles about it that must be lava before it turns at all. */
  round: Spot[];
  /** The tiles its ends sweep over, each with the 64ths of a quarter turn at which it is met (64: never). */
  sweep: { tile: Spot; at: number }[][];
}
const swept = (tiles: Spot[], at: number[]) => tiles.map((tile, i) => ({ tile, at: at[i]! }));

/** The one of the first and third hall, six tiles long, and the second hall's, seven tiles long. */
const SMALL: Kind = {
  prop: 120,
  run: 5,
  right: line(7, () => 3, (i) => COLUMN + i),
  left: line(7, () => -3, (i) => COLUMN + i),
  round: [...line(4, (i) => i - 2, () => 5), ...line(5, (i) => i - 2, () => -3), ...line(7, () => -3, (i) => COLUMN + i), ...line(4, () => 3, (i) => COLUMN + i)],
  sweep: [
    swept(line(14, (i) => -4 - Math.floor(i / 7), (i) => 4 - (i % 7)), [0x0a, 0x0a, 0x0d, 0x12, 0x19, 0x26, 0x33, 0x40, 0x40, 0x17, 0x1c, 0x23, 0x2d, 0x37]),
    swept(line(5, () => 3, (i) => COLUMN + i), [0x40, 0x40, 0x40, 0x40, 0x2a]),
  ],
};
const LARGE: Kind = {
  prop: 121,
  run: 4,
  right: line(8, () => 2, (i) => COLUMN + i),
  left: line(8, () => -3, (i) => COLUMN + i),
  round: [...line(3, (i) => i - 2, () => 6), ...line(4, (i) => i - 2, () => -3), ...line(8, () => -3, (i) => COLUMN + i), ...line(3, () => 2, (i) => COLUMN + i)],
  sweep: [
    swept(line(24, (i) => -4 - Math.floor(i / 8), (i) => 5 - (i % 8)), [0x08, 0x09, 0x0a, 0x0e, 0x13, 0x1a, 0x25, 0x33, 0x40, 0x11, 0x13, 0x17, 0x1c, 0x23, 0x2e, 0x37, 0x40, 0x40, 0x40, 0x1e, 0x23, 0x29, 0x31, 0x39]),
    swept(line(4, () => 3, (i) => COLUMN + i), [0x40, 0x14, 0x1e, 0x2e]),
  ],
};
const KINDS = [SMALL, LARGE, SMALL];
/** InitBlackthornGym (gymmick_init.c): where the gondolas wait. */
export const BLACKTHORN_START: [Gondola, Gondola, Gondola] = [{ x: 13, z: 75, turn: 0 }, { x: 9, z: 58, turn: 1 }, { x: 14, z: 32, turn: 0 }];
/** The deck: three tiles wide, from one behind the middle to four before it. */
const onDeck = ([x, z]: Spot) => Math.abs(x) <= 1 && z >= -1 && z <= 4;

/** A tile about the middle after `turn` quarter turns clockwise. */
function turned([x, z]: Spot, turn: number): Spot {
  for (let i = 0; i < turn; i++) [x, z] = [-z, x];
  return [x + 0, z + 0];
}

type Task =
  | { kind: 'run'; gondola: number; dir: Spot; tiles: number; ticks: number; back: boolean }
  | { kind: 'turn'; gondola: number; to: number; at: number; back: boolean };

export class BlackthornGym implements MapFeature {
  private task: Task | null = null;
  /** The gondola that ran last and its way so far (world units), now and last tick. */
  private last = -1;
  private way = { cur: [0, 0] as Spot, prev: [0, 0] as Spot };
  private readonly ns: string;

  constructor(private readonly h: FeatureHost) {
    this.ns = nsOf(h.zone().id);
  }

  private get gondolas() {
    return slotOf(this.h.state, 'blackthorn-gym').gondolas;
  }

  /** x/z about gondola `i`'s middle, as it stands without a turn. */
  private local(i: number, x: number, z: number): Spot {
    const g = this.gondolas[i]!;
    return turned([x - g.x, z - g.z], (4 - g.turn) % 4);
  }

  collides(x: number, z: number): boolean {
    if (this.gondolas.some((_, i) => onDeck(this.local(i, x, z)))) return false;
    return this.h.behaviour(x, z) === LAVA || this.h.blocked(x, z);
  }

  /** Every tile of `tiles` (about gondola `i`, moved by `dx`, `dz`) is open lava. */
  private clear(i: number, tiles: Spot[], dx = 0, dz = 0): boolean {
    return tiles.every((t) => this.free(i, t, dx, dz));
  }

  private free(i: number, tile: Spot, dx = 0, dz = 0): boolean {
    const g = this.gondolas[i]!;
    const [x, z] = turned(tile, g.turn);
    return this.h.behaviour(g.x + x + dx, g.z + z + dz) === LAVA && !this.h.blocked(g.x + x + dx, g.z + z + dz);
  }

  stepped(): boolean {
    const hero = this.h.hero();
    for (const [i, g] of this.gondolas.entries()) {
      const [x, z] = this.local(i, hero.x, hero.z);
      if (z !== 0 || Math.abs(x) > 1) continue;
      this.last = i;
      this.way = { cur: [0, 0], prev: [0, 0] };
      if (x !== 0) {
        this.h.sound.playNative(SE_MOVE, this.ns);
        this.task = { kind: 'run', gondola: i, dir: turned([x, 0], g.turn), tiles: 0, ticks: 0, back: false };
        this.drive(this.task);
      } else {
        const kind = KINDS[i]!;
        if (!this.clear(i, kind.round)) return true;
        const met = kind.sweep.map((s) => s.find(({ tile, at }) => at < 64 && !this.free(i, tile))?.at ?? 64);
        const to = Math.min(...met);
        this.h.sound.playNative(to < 64 ? SE_HIT : SE_MOVE, this.ns);
        this.task = { kind: 'turn', gondola: i, to, at: 0, back: false };
      }
      return true;
    }
    return false;
  }

  /** The player stands on a deck's tile while it moves: no room for the Pokémon behind them. */
  carries(): boolean {
    const { x, z } = this.h.hero();
    return this.gondolas.some((_, i) => onDeck(this.local(i, x, z)));
  }

  busy(): boolean {
    return this.task !== null;
  }

  /** Before each tile: the lava beside it must go on, else it turns back (or stays, at its first tile). */
  private drive(t: Extract<Task, { kind: 'run' }>): void {
    const kind = KINDS[t.gondola]!;
    const g = this.gondolas[t.gondola]!;
    const [side] = turned(t.dir, (4 - g.turn) % 4);
    if (this.clear(t.gondola, side > 0 ? kind.right : kind.left, t.dir[0] * t.tiles, t.dir[1] * t.tiles)) return;
    this.h.sound.playNative(SE_HIT, this.ns);
    t.back = true;
    if (t.tiles === 0) this.end();
  }

  step(): void {
    this.way.prev = this.way.cur;
    const t = this.task;
    if (!t) return;
    if (t.kind === 'turn') {
      t.at += t.back ? -64 / TURN_TICKS : 64 / TURN_TICKS;
      if (t.back) return t.at <= 0 ? this.end() : undefined;
      if (t.at < t.to) return;
      t.at = t.to;
      if (t.to < 64) t.back = true;
      else {
        const g = this.gondolas[t.gondola]!;
        g.turn = (g.turn + 1) % 4;
        this.end();
      }
      return;
    }
    const s = t.back ? -SPEED : SPEED;
    this.way.cur = [this.way.cur[0] + t.dir[0] * s, this.way.cur[1] + t.dir[1] * s];
    this.h.carryPlayer(...this.way.cur);
    if (++t.ticks % (TILE / SPEED)) return;
    t.tiles += t.back ? -1 : 1;
    if (t.back) return t.tiles === 0 ? this.end() : undefined;
    if (t.tiles < KINDS[t.gondola]!.run) return this.drive(t);
    const g = this.gondolas[t.gondola]!;
    const hero = this.h.hero();
    const [dx, dz] = [t.dir[0] * t.tiles, t.dir[1] * t.tiles];
    g.x += dx;
    g.z += dz;
    this.way = { cur: [0, 0], prev: [-t.dir[0] * SPEED, -t.dir[1] * SPEED] };
    this.h.placePlayer(hero.x + dx, hero.z + dz, { x: hero.x + dx, z: hero.z + dz });
    this.task = null;
    this.h.sound.stopNative(SE_MOVE, this.ns);
  }

  private end(): void {
    this.task = null;
    this.h.sound.stopNative(SE_MOVE, this.ns);
  }

  view(): ReturnType<MapFeature['view']> {
    const models = this.gondolas.map((g, i): FeatureModelView => {
      const [x, z] = [(g.x + 0.5) * TILE, (g.z + 0.5) * TILE];
      const { cur, prev } = i === this.last ? this.way : { cur: [0, 0] as Spot, prev: [0, 0] as Spot };
      const turn = this.task?.kind === 'turn' && this.task.gondola === i ? this.task.at / 64 : 0;
      return {
        key: `blackthorn-gondola-${i}`,
        prop: `${this.ns}:prop/room/${KINDS[i]!.prop}` as Id,
        position: [x + cur[0], DECK_Y, z + cur[1]],
        prev: [x + prev[0], DECK_Y, z + prev[1]],
        rotation: [0, -90 * (g.turn + turn), 0],
      };
    });
    return { effects: [], features: { models } };
  }
}
