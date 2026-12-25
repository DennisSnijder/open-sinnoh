/** What a drag, a pinch, a key and a stick do to photo mode's camera. The renderer keeps the result inside its limits (photo.ts). */
import type { PhotoView } from '@opensinnoh/render';
import type { PadLike } from '../controls.ts';

export type CameraMove = 'in' | 'out' | `${'turn' | 'move'}-${'up' | 'down' | 'left' | 'right'}`;

/** Degrees to a dragged px. */
const DRAG = 0.2;
/** A second of a held key or a full stick: degrees, tiles at zoom 1, and times closer. */
const TURN = 60;
const MOVE = 8;
const ZOOM = 2.5;

/** The world turns under the finger: to the right takes the camera to the left, and down lifts it. */
export function dragged(v: PhotoView, dx: number, dy: number): PhotoView {
  return { ...v, turn: v.turn - dx * DRAG, tilt: v.tilt + dy * DRAG };
}

export function pinched(v: PhotoView, times: number): PhotoView {
  return { ...v, zoom: v.zoom * times };
}

/** The ground goes with the finger. `tile`: px to a tile at zoom 1. */
export function moved(v: PhotoView, dx: number, dy: number, tile: number): PhotoView {
  const px = tile * v.zoom;
  // The ground is foreshortened up the picture.
  return { ...v, right: v.right - dx / px, away: v.away + dy / px / Math.sin((v.tilt * Math.PI) / 180) };
}

const steer = (v: PhotoView, right: number, up: number, seconds: number): PhotoView => ({ ...v, turn: v.turn + right * TURN * seconds, tilt: v.tilt + up * TURN * seconds });
const glide = (v: PhotoView, right: number, up: number, seconds: number): PhotoView => ({ ...v, right: v.right + (right * MOVE * seconds) / v.zoom, away: v.away + (up * MOVE * seconds) / v.zoom });

/** A key held for `seconds`. */
export function cameraStep(v: PhotoView, move: CameraMove, seconds: number): PhotoView {
  if (move === 'in' || move === 'out') return pinched(v, ZOOM ** (move === 'in' ? seconds : -seconds));
  const [what, way] = move.split('-') as ['turn' | 'move', 'up' | 'down' | 'left' | 'right'];
  const right = way === 'right' ? 1 : way === 'left' ? -1 : 0;
  const up = way === 'up' ? 1 : way === 'down' ? -1 : 0;
  return (what === 'turn' ? steer : glide)(v, right, up, seconds);
}

/** A standard gamepad for `seconds`: the right stick looks around, the left one moves, the triggers zoom. */
export function padStep(v: PhotoView, pad: PadLike, deadZone: number, seconds: number): PhotoView {
  const axis = (i: number) => (Math.abs(pad.axes[i] ?? 0) < deadZone ? 0 : pad.axes[i]!);
  const trigger = (i: number) => (pad.buttons[i]?.pressed ? 1 : 0);
  const [mx, my, tx, ty, zoom] = [axis(0), axis(1), axis(2), axis(3), trigger(7) - trigger(6)];
  if (!mx && !my && !tx && !ty && !zoom) return v;
  return pinched(steer(glide(v, mx, -my, seconds), tx, -ty, seconds), ZOOM ** (zoom * seconds));
}
