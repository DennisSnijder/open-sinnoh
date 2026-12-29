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
