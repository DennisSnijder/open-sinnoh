import type { FieldView, Zone } from '@opensinnoh/contracts';

/**
 * The camera's zoom at a door or an entrance (decomp ov5_021D4798 in, ov5_021D47DC out): the field of view narrows by 12
 * units a frame for 9 frames going in, and on the map behind it starts 96 units narrow and widens by 16 a frame for 6.
 */
const IN = { step: 12, ticks: 9 };
const OUT = { from: 96, step: 16, ticks: 6 };
/** A unit of the DS camera's half angle (65536 to a turn) in degrees of the whole angle (Camera.fovY). */
const DEGREES = (2 * 360) / 65536;

export class EntranceZoom {
  private tick = 0;
  constructor(readonly kind: 'in' | 'out') {}

  step(): void {
    this.tick++;
  }

  /** The view is the camera's own again; a zoom in stays until the map changes. */
  done(): boolean {
    return this.kind === 'out' && this.tick > OUT.ticks;
  }

  view(): NonNullable<FieldView['cameraFov']> {
    return { cur: this.at(this.tick), prev: this.at(Math.max(0, this.tick - 1)) };
  }

  private at(tick: number): number {
    return DEGREES * (this.kind === 'in' ? -IN.step * Math.min(tick, IN.ticks) : OUT.step * Math.min(tick, OUT.ticks) - OUT.from);
  }
}

const place = (zone: Zone): 'cave' | 'building' | 'outdoors' =>
  zone.mapType === 'cave' ? 'cave' : zone.mapType === 'indoors' || zone.mapType === 'other' ? 'building' : 'outdoors';

/**
 * Which ways a warp without a door zooms (decomp sub_02056C18's transition types 0, 4, 5 and 6): into a cave from
 * outdoors as it fades out; out of a building as the next map fades in; out of a cave to outdoors, both.
 */
export function entranceZooms(from: Zone, to: Zone): { in: boolean; out: boolean } {
  const [a, b] = [place(from), place(to)];
  return {
    in: (a === 'outdoors' && b === 'cave') || (a === 'cave' && b === 'outdoors'),
    out: (a === 'building' && b !== 'building') || (a === 'cave' && b === 'outdoors'),
  };
}
