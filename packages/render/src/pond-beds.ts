/**
 * A see-through pond (Solaceon's, Lake Verity's banks) is a hole in the ground with a sheet of water in it and a painted
 * bed lying 24 to 32 units under that, cut to the hole as the DS camera sees it. The enhanced visuals' angled camera looks
 * in lower, past the bed's north edge into the void: the bed moves north by what that camera sees farther. One shared
 * uniform; 0 with the DS camera.
 */
export const BED_SHIFT = { value: 0 };

const BED = /^(puddle_b|puddle_un|pond_un)$/;
/** How deep a bed lies, units (its two depths' middle). */
const DEPTH = 28;

export const isPondBed = (texture: string): boolean => BED.test(texture);

/** Vertex code after `begin_vertex`. */
export const BED_GLSL = /* glsl */ `
  transformed.z -= uBedShift;`;

/** `drawn` and `ds`: the pitches (degrees below the horizon) of the drawing camera and the DS camera. */
export function setBedShift(drawn: number, ds: number): void {
  const across = (pitch: number) => 1 / Math.tan((Math.abs(pitch) * Math.PI) / 180);
  BED_SHIFT.value = DEPTH * (across(drawn) - across(ds));
}
