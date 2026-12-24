import type { FeaturesView } from '@opensinnoh/contracts';
import { nsOf, type Id } from '@opensinnoh/core';
import { slotOf, type FeatureHost, type MapFeature } from './feature.ts';

/**
 * HeartGold's Cianwood Gym (pokeheartgold src/field/gymmick/cianwood.c): Chuck trains under a waterfall, and the winch at
 * the back shuts it off. The camera looks over, the wheel turns while the water runs dry, and the camera comes back.
 */

/** Room build models: the waterfall (which takes the drying one's animations, `pose-0`) and the winch. */
const WATERFALL = 173;
const WINCH = 175;
/** The animations' length, and the camera's way there and back in ticks. */
const FRAMES = 120;
const PAN = 24;
/** Where the camera looks, in world units off the player. */
const LOOK: [number, number] = [50, 58];

export class CianwoodGym implements MapFeature {
  private readonly ns: string;
  private ticks: number | null = null;

  constructor(private readonly h: FeatureHost) {
    this.ns = nsOf(h.zone().id);
  }

  private get slot() {
    return slotOf(this.h.state, 'cianwood-gym');
  }

  /** CianwoodGymmick_ActivateWinch. */
  turn(): boolean {
    if (this.slot.winch) return false;
    this.slot.winch = true;
    this.ticks = 0;
    return true;
  }

  busy(): boolean {
    return this.ticks !== null;
  }

  step(): void {
    if (this.ticks === null) return;
    const t = ++this.ticks;
    const back = t - PAN - FRAMES;
    const at = back > 0 ? 1 - back / PAN : Math.min(1, t / PAN);
    this.h.shiftCamera(LOOK[0] * at, LOOK[1] * at);
    if (back === PAN) this.ticks = null;
  }

  view(): ReturnType<MapFeature['view']> {
    const { winch } = this.slot;
    const tick = this.ticks === null ? FRAMES - 1 : Math.min(FRAMES - 1, this.ticks - PAN);
    // Until the winch turns nothing poses them: the water falls on the map's clock.
    const propPoses: FeaturesView['propPoses'] = winch && tick >= 0 ? [WATERFALL, WINCH].map((n) => ({ prop: `${this.ns}:prop/room/${n}` as Id, tick, clip: 'pose-0' })) : [];
    return { effects: [], features: { models: [], propPoses } };
  }
}
