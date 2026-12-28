/** What a light source glows as: a lamp, sign or beacon in its own texel colour, a window in warm light, or lava. */
export type GlowKind = 'lamp' | 'window' | 'lava';

/** What lights a cave besides its lamps: day through its way out, the glimmer of the next room at a passage, a crystal. */
export type CaveLight = 'daylight' | 'passage' | 'crystal';

/**
 * A cave's own light sources, which the DS paints and a dark cave (scene-light.ts) needs lit: the white fan before a way out
 * (`dun_light`; Johto's `d_light`, `chole_light`), the bright patch of floor in a passage (`dun_ent`) and crystals. No cave of
 * the games has lava or a lamp; one a mod makes says so itself (`extras.lantern.glow`).
 */
export function caveLight(material: string, texture: string): CaveLight | null {
  const name = material.replace(/_lm\d+$/, '');
  if (/(^|_)light$/.test(name) || texture === 'dun_light') return 'daylight';
  if (/^dun_ent/.test(texture)) return 'passage';
  return /crystal/i.test(name) ? 'crystal' : null;
}

/**
 * The map's light sources, by the material names the map models give them (an `_lmN` suffix is the importer's): the
 * buildings' `light` parts (porch lamps, street lamp props), street lamps and beacons on the land (`c1_lamp01`,
 * `lamp03`, `c2_light_a`), and windows (`h_mado`, `gingamado`, `window01_mat`; under other names by `PANE_LIGHT`). Only
 * their bright texels glow
 * (lamps.ts), so the dark frame of a lamp or a window stays as drawn. The ROM's glows draw outdoors only
 * (renderer.ts `lightSources`): a cave's `dun_light` never does, it only lights (`caveLight`); what a mod's model says itself also draws in caves.
 */
const LIGHT = /^(light|lamp)|_(lamp|light)/i;
const WINDOW = /mado|^window/i;
/** Stark Mountain's pools. */
export const LAVA = /^magma$/;
/** The DS lights window panes, and nothing else outdoors, by the area light's third light alone: blue by day, yellow at night. */
const PANE_LIGHT = 0b0100;

/** A lit pane at night: a dim and a bright texel's colour (its streaks stay), and the texel brightness from which it is glass. */
export const PANE = { dim: [1.02, 0.7, 0.3], bright: [1.14, 0.95, 0.6], glass: [0.5, 0.75] } as const;

/**
 * Lamps whose material names do not say so, as `material|texture`: Jubilife's plaza lamps (`c1_o02`, an atlas of the
 * whole lamp, with white panes in it and in `c1_o02b`), the lamp heads over Route 206's cycling road (`lambert14`),
 * Veilstone's neon bulbs, and Johto's street lamps (`ko_pole`, atlases of the whole lamp) and lighthouse. Only the pair
 * is a lamp: the road's centre dashes share `r206_cy6`, and `lambert14` names unrelated parts elsewhere.
 */
const LAMPS = new Set(['c1_o02|c1_o02', 'c1_o02b|c1_o02b', 'lambert14|r206_cy6', 'lambert4|neon3', 'lambert8|neon3', 'ko_pole|ko_pole', 'ko_pole_|ko_pole', 'ko_pole|en_pole', 'ko_pole_|en_pole', 'hikari|as_mado']);

/**
 * Parts named as lights that are none, as material → texture: the Poké Mart's `light2` and the Pokémon Center's
 * `light_a` (their roofs' textures, `fsloof` and `pcloof`) are the white trim bands around their whole roofs, the
 * logos with them, and lit every town's Mart and Center roofs like lamps.
 */
const NOT_LIGHTS = new Map([
  ['light2', 'fsloof'],
  ['light_a', 'pcloof'],
]);

/**
 * `lights`: the material's light mask (POLYGON_ATTR bits 0-3), 0 when it is unlit. `said`: what the model itself calls the
 * material (`extras.lantern.glow`, a mod's; game mod-files.ts checks it), which goes before its names.
 */
export function glowKind(material: string, texture: string, lights = 0, said?: GlowKind): GlowKind | null {
  if (said) return said;
  if (lights === PANE_LIGHT) return 'window';
  const name = material.replace(/_lm\d+$/, '');
  if (NOT_LIGHTS.get(name) === texture) return null;
  if (LAVA.test(name)) return 'lava';
  return WINDOW.test(name) ? 'window' : LIGHT.test(name) || LAMPS.has(`${name}|${texture}`) ? 'lamp' : null;
}
