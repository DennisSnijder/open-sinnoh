import { Vector2 } from 'three';

export { WATER, waterOf, type Water } from './water-kind.ts';

/**
 * A see-through pond (Solaceon's, Lake Verity's banks) is a hole in the ground with a sheet of water in it and a painted
 * bed lying 24 to 32 units under that, cut to the hole as the DS camera sees it. The enhanced visuals' angled camera looks
 * in lower, past the bed's north edge into the void, and photo mode's from a side: the bed moves (x, z) to where that
 * camera sees it as the DS camera does. One shared uniform; 0 with the DS camera.
 */
export const BED_SHIFT = { value: new Vector2() };

/** How deep a bed lies where nothing says better, units: Pastoria City's and Route 212's lie 16 deep, the others 32. */
export const BED_DEPTH = 28;

/** A character's mirrored sprite (actors.ts REFLECTS) hangs this far behind it, so that it starts at the feet for the DS camera. */
const BEHIND = 7;

/** Where the drawing camera sees that sprite start at the feet too: the way back (x, z) and what its depth changes by. */
export const REFLECTION = { x: 0, z: -BEHIND, lower: 0 };

/** Vertex code after `begin_vertex`. */
export const BED_GLSL = /* glsl */ `
  transformed.xz += uBedShift;`;

/** Sets both for a frame. `drawn` and `ds`: the pitches (degrees below the horizon) of the drawing camera and the DS camera; `turn`: how far the drawing one is turned. */
export function setBedShift(drawn: number, ds: number, turn = 0): void {
  const across = (pitch: number) => BED_DEPTH / Math.tan((Math.abs(pitch) * Math.PI) / 180);
  const yaw = (turn * Math.PI) / 180;
  BED_SHIFT.value.set(-across(drawn) * Math.sin(yaw), across(ds) - across(drawn) * Math.cos(yaw));
  REFLECTION.x = -BEHIND * Math.sin(yaw);
  REFLECTION.z = -BEHIND * Math.cos(yaw);
  REFLECTION.lower = BEHIND * (BED_DEPTH / across(drawn) - BED_DEPTH / across(ds));
}
