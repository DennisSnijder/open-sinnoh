import type { FadeShape, Facing, FieldView, Zone } from '@opensinnoh/contracts';

/**
 * The camera's zoom at a door or an entrance (decomp ov5_021D4798 in, ov5_021D47DC out): the field of view narrows by 12
 * units a frame for 9 frames going in, and on the map behind it starts 96 units narrow and widens by 16 a frame for 6.
 * The field's task waits for a shaped fade (FieldTask_InitCall runs it alone), so the zoom takes its first step beside
 * one and the rest once the fade is over; the white fade out of a cave is no child task and runs with it.
 */
const IN = { step: 12, ticks: 9 };
const OUT = { from: 96, step: 16, ticks: 6 };
/** A unit of the DS camera's half angle (65536 to a turn) in degrees of the whole angle (Camera.fovY). */
const DEGREES = (2 * 360) / 65536;

export class EntranceZoom {
  private tick = 0;
  /** `held`: the ticks from the start on which the zoom has only taken its first step (a shaped fade's length). */
  constructor(readonly kind: 'in' | 'out', private readonly held = 1) {}

  step(): void {
    this.tick++;
  }

  /** The view is the camera's own again; a zoom in stays until the map changes. */
  done(): boolean {
    return this.kind === 'out' && this.steps(this.tick) > OUT.ticks;
  }

  view(): NonNullable<FieldView['cameraFov']> {
    return { cur: this.at(this.tick), prev: this.at(Math.max(0, this.tick - 1)) };
  }

  private steps(tick: number): number {
    return Math.max(Math.min(tick, 1), tick - this.held + 1);
  }

  private at(tick: number): number {
    const n = this.steps(tick);
    return DEGREES * (this.kind === 'in' ? -IN.step * Math.min(n, IN.ticks) : OUT.step * Math.min(n, OUT.ticks) - OUT.from);
  }
}

const place = (zone: Zone): 'cave' | 'building' | 'outdoors' =>
  zone.mapType === 'cave' ? 'cave' : zone.mapType === 'indoors' || zone.mapType === 'other' ? 'building' : 'outdoors';

/**
 * How a warp that is no door, stairs or escalator leaves and arrives, by the maps' kinds (decomp sub_02056C18's transition
 * types): into a cave from outdoors (4) a circle closes; out of a cave to outdoors (5) everything goes white; out of a
 * building (0) the next map opens from the side the player faces; the rest (6) only darkens.
 */
export type Passage = 'plain' | 'into-cave' | 'out-of-cave' | 'out-of-building';

export function passage(from: Zone, to: Zone): Passage {
  const [a, b] = [place(from), place(to)];
  if (a === 'outdoors' && b === 'cave') return 'into-cave';
  if (a === 'cave' && b === 'outdoors') return 'out-of-cave';
  return a === 'building' && b !== 'building' ? 'out-of-building' : 'plain';
}

/** ov5_021D5020: FADE_TYPE_UNK_3, _5, _7 and _39 for a player facing up, down, left and right. */
export const OPENS_FROM: Record<Facing, FadeShape> = { up: 'top', down: 'bottom', left: 'left', right: 'right' };
