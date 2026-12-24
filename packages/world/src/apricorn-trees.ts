import type { ActorView, GameTables, ObjectEvent } from '@opensinnoh/contracts';

/**
 * HeartGold's Apricorn trees (pokeheartgold src/field/apricorn_tree_anim.c): the tree objects (`GameTables.apricorns.tree`,
 * their first data value the tree's number) are drawn with their Apricorn until it is picked; picking one shakes the
 * tree, which bounces as the Apricorn hops out to the player.
 */
type Apricorns = NonNullable<GameTables['apricorns']>;

/** Ticks: two wiggles of 16, the bounce's start, and the hop. */
const WIGGLE = 32;
const EXPEL = 8;
/** World units the Apricorn goes up each tick of its hop, from 12 above the tree's tile; it moves 1 a tick to the player. */
const HOP = [4, 3, 3, 2, 2, 1, 1, 0, 0, -1, -2, -3, -4, -5, -6, -7];
const HOP_START = 12;
const TREE_POSES = { wiggle: { name: 'apricorn-tree-1', ticks: 15 }, bounce: { name: 'apricorn-tree-2', ticks: 10 } } as const;
/** constants/map_objects.h obj_apricorn's stand-in. */
const APRICORN_ACTOR = 0xfc;

/** SEQ_SE_GS_KI_YURERU (the tree) and SEQ_SE_GS_FW255E (the Apricorn), HeartGold's numbers. */
export const APRICORN_SE = { shake: 2303, hop: 2277 } as const;

/** The type an Apricorn tree object bears: null when picked. */
export function apricornOn(t: Apricorns, picked: readonly number[], ev: ObjectEvent): number | null {
  const tree = ev.data[0]!;
  if (t.trees[tree] === undefined) throw new Error(`world: no Apricorn tree ${tree}`);
  return picked.includes(tree) ? null : t.trees[tree]!;
}

/** A tree being picked. */
export class ApricornPick {
  private tick = 0;
  constructor(
    readonly localId: number,
    private readonly type: number,
    private readonly toPlayer: readonly [dx: number, dz: number],
    private readonly play: (se: number) => void,
  ) {
    play(APRICORN_SE.shake);
  }

  get done(): boolean {
    return this.tick >= WIGGLE + EXPEL + HOP.length;
  }

  step(): void {
    if (this.done) return;
    if (++this.tick === WIGGLE + EXPEL) this.play(APRICORN_SE.hop);
  }

  /** The tree as it shakes, and the Apricorn in the air. */
  views(t: Apricorns, tree: ActorView): ActorView[] {
    const bounce = this.tick - WIGGLE;
    const pose = bounce < 0 ? TREE_POSES.wiggle : TREE_POSES.bounce;
    const view = { ...tree, sprite: bounce < 0 ? t.types[this.type]!.bearing : t.tree, pose: pose.name, animTick: bounce < 0 ? this.tick % pose.ticks : Math.min(bounce, pose.ticks - 1) };
    const hop = bounce - EXPEL;
    if (hop < 0 || hop >= HOP.length) return [view];
    const at = (n: number): ActorView['cur'] => {
      const y = HOP.slice(0, n).reduce((a, b) => a + b, HOP_START);
      return [tree.cur[0] + this.toPlayer[0] * n, tree.cur[1] + y, tree.cur[2] + this.toPlayer[1] * n];
    };
    return [view, { ...tree, localId: APRICORN_ACTOR, sprite: t.types[this.type]!.fruit, anim: 'stand', animTick: 0, prev: at(Math.max(0, hop - 1)), cur: at(hop) }];
  }
}
