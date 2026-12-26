import { Vector2 } from 'three';

/**
 * What water a map material is, by its texture's name in the ROMs. The field's second target carries it to the enhanced
 * visuals (composite.ts `FieldOutput.water`); the DS look does not read it. Banks and foam (`seaside3`, `searock`,
 * `pond_line`) are none; a see-through surface (`lake`, `pond_on`) leaves the mark of the bed under it.
 */
export const WATER = { none: 0, sea: 1, river: 2, still: 3, bed: 4 } as const;
export type Water = (typeof WATER)[keyof typeof WATER];

const NAMES: readonly [RegExp, Water][] = [
  [/^(sea|asasea|sea_un|sea_on|swave_un)$/, WATER.sea],
  [/^river(1|_r)?$/, WATER.river],
  [/^(lake|bf_lake|l_lake|pond_on|numa_[a-e]2?)$/, WATER.still],
  [/^(puddle_b|puddleb_x|puddle_un|pond_un)$/, WATER.bed],
];

/** `material`: its name, less what the importers add (an `im:` prefix, an `_lmN` suffix). */
export function waterOf(material: string): Water {
  const name = material.replace(/^(im:)+/, '').replace(/_lm\d+$/, '');
  return NAMES.find(([names]) => names.test(name))?.[1] ?? WATER.none;
}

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
