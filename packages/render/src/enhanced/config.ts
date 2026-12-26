/**
 * Enhanced visuals (opt-in, off by default): effects the DS never drew. The default draws the DS look with no extra
 * cost; the pipeline (pipeline.ts) is a lazy chunk loaded only once a config turns something on. The app sets one
 * from the Options' VISUAL STYLE and ANGLED CAMERA (`visualStyleConfig`); replays and tests never do.
 *
 * Dev and test builds also take a list of a preset (`subtle`, `cinematic`) and switches through `parseEnhanced`:
 * `camera` (angled), `follow` (angled with lag and lookahead), `dof`, `particles`, `bloom`, `grade`, `ao`, `lamps`, `sun`,
 * `pools`, `woods`, `clouds`, `casts`, `caves`, `battles`, `glints` (water without its mirror), `water` (with it).
 */
export interface EnhancedConfig {
  /** `angled`: lower pitch, wider FOV. `follow`: the same with a lagging, looking-ahead target. */
  camera: 'off' | 'angled' | 'follow';
  /** Tilt-shift depth of field: the far and near parts of the frame blur, the player's band stays sharp. */
  dof: boolean;
  /** Ambient particles by map type and time of day (pollen and leaves, fireflies, dust). */
  particles: boolean;
  /** Bloom on bright pixels (lit windows, lamps, water glints), stronger at night. */
  bloom: boolean;
  /** Colour grading by the hour: warm mornings and evenings, cool nights, a vignette. */
  grade: boolean;
  /** Ambient occlusion from the depth buffer (contact darkening in corners and under props). */
  ao: boolean;
  /** Night glows on lamp props and lit windows. */
  lamps: boolean;
  /** Golden-hour light shafts, a lens flare and a stronger sunset tint. */
  sun: boolean;
  /** How strongly lamps and windows light the street, the walls and the people around them at night (0: not at all). */
  pools: number;
  /** Woods: light falls through the leaves, in place of the DS's flat leaf shade. */
  woods: boolean;
  /** Clouds' shadows drift over the ground by day in fair weather. */
  clouds: boolean;
  /** Characters cast shadows in their own shape, away from the sun, the moon or the nearest lamps. */
  casts: boolean;
  /** Caves are dark but for a pool of light around the player, daylight at the ways out, and lamps and crystals. */
  caves: boolean;
  /** Battles are lit to match where and when they are met (the app's battle/light.ts). */
  battles: boolean;
  /** `glints`: sun and sky on water, puddles in the rain. `mirror`: water also mirrors its banks and people. */
  water: 'off' | 'glints' | 'mirror';
  /** A phone (coarse pointer): cheaper passes, and no mirror on water. */
  lowPower: boolean;
}

export const ENHANCED_OFF: EnhancedConfig = { camera: 'off', dof: false, particles: false, bloom: false, grade: false, ao: false, lamps: false, sun: false, pools: 0, woods: false, clouds: false, casts: false, caves: false, battles: false, water: 'off', lowPower: false };

/** The Options' visual styles past the DS look (the camera is its own switch). */
export const ENHANCED_PRESETS = {
  /** The DS's picture in better light: soft lamplight, shaped shadows and glints, nothing that hides or veils the map. */
  subtle: { camera: 'off', dof: false, particles: true, bloom: true, grade: true, ao: false, lamps: true, sun: false, pools: 0.6, woods: false, clouds: false, casts: true, caves: false, battles: false, water: 'glints', lowPower: false },
  cinematic: { camera: 'off', dof: true, particles: true, bloom: true, grade: true, ao: true, lamps: true, sun: true, pools: 1, woods: true, clouds: true, casts: true, caves: true, battles: true, water: 'mirror', lowPower: false },
} as const satisfies Record<string, EnhancedConfig>;

export type VisualStyle = 'ds' | keyof typeof ENHANCED_PRESETS;

/**
 * What the automatic quality step takes from a style, stage by stage (app auto-quality.ts), the costliest first: the
 * mirror and the blur; then the shading, the sun and the clouds, with the rest at a phone's grain; then every pass that
 * fills the screen but the colour. The particles and the characters' shadows cost little and stay.
 */
const EASE: readonly ((c: EnhancedConfig) => Partial<EnhancedConfig>)[] = [
  (c) => ({ dof: false, water: c.water === 'mirror' && !c.lowPower ? 'glints' : c.water }),
  () => ({ lowPower: true, ao: false, sun: false, clouds: false }),
  () => ({ lowPower: true, bloom: false, lamps: false, pools: 0, woods: false, caves: false, battles: false, water: 'off' }),
];

/** A style's config, then with each stage that changes something on this device taken from it. */
function easedStages(style: keyof typeof ENHANCED_PRESETS, lowPower: boolean): EnhancedConfig[] {
  const out: EnhancedConfig[] = [{ ...ENHANCED_PRESETS[style], lowPower }];
  for (const less of EASE) {
    const last = out.at(-1)!;
    const next = { ...last, ...less(last) };
    if ((Object.keys(next) as (keyof EnhancedConfig)[]).some((k) => next[k] !== last[k])) out.push(next);
  }
  return out;
}

/** How many stages the automatic quality step has for a style; the DS look's one is the field's sharpness (the app's). */
export function easeSteps(style: VisualStyle, lowPower: boolean): number {
  return style === 'ds' ? 1 : easedStages(style, lowPower).length - 1;
}

/**
 * The config for the Options' visual style and angled camera (the follow camera), `eased` by so many stages; null is the
 * DS look.
 */
export function visualStyleConfig(style: VisualStyle, angledCamera: boolean, lowPower: boolean, eased = 0): EnhancedConfig | null {
  const stages = style === 'ds' ? [{ ...ENHANCED_OFF, lowPower }] : easedStages(style, lowPower);
  // A tablet that loses its mouse has fewer stages than it was eased by.
  const base = stages[Math.min(eased, stages.length - 1)]!;
  const config: EnhancedConfig = { ...base, camera: angledCamera ? 'follow' : 'off' };
  return enhancedActive(config) ? config : null;
}

const SWITCHES = ['dof', 'particles', 'bloom', 'grade', 'ao', 'lamps', 'sun', 'woods', 'clouds', 'casts', 'caves', 'battles'] as const;

/** A preset or switch list (see above); null for none or an empty list. Throws on an unknown switch. */
export function parseEnhanced(value: string | null): EnhancedConfig | null {
  if (!value) return null;
  let out: EnhancedConfig = { ...ENHANCED_OFF };
  for (const s of value.split(',').filter(Boolean)) {
    if (s in ENHANCED_PRESETS) out = { ...ENHANCED_PRESETS[s as keyof typeof ENHANCED_PRESETS], camera: out.camera };
    else if (s === 'camera') out.camera = 'angled';
    else if (s === 'follow') out.camera = 'follow';
    else if (s === 'pools') out.pools = 1;
    else if (s === 'glints') out.water = 'glints';
    else if (s === 'water') out.water = 'mirror';
    else if ((SWITCHES as readonly string[]).includes(s)) out[s as (typeof SWITCHES)[number]] = true;
    else throw new Error(`enhanced visuals: unknown switch "${s}"`);
  }
  return enhancedActive(out) ? out : null;
}

export function enhancedActive(c: EnhancedConfig | null): c is EnhancedConfig {
  return !!c && (c.camera !== 'off' || needsPost(c) || c.casts || c.battles);
}

/** Whether a config needs the post chain (an intermediate buffer and full-screen passes). */
export function needsPost(c: EnhancedConfig): boolean {
  return c.dof || c.bloom || c.grade || c.ao || c.sun || c.particles || c.lamps || c.pools > 0 || c.woods || c.clouds || c.caves || c.water !== 'off';
}

/** Whether a config reads the map's light sources: glows on them, or their light around them. */
export function lightsLamps(c: EnhancedConfig | null): boolean {
  return !!c && (c.lamps || c.pools > 0 || c.caves);
}

/** The angled camera's pitch: the DS pitch less this, but no lower than `MIN_PITCH` (degrees). */
const PITCH_DROP = 21;
const MIN_PITCH = 30;
export const angledPitch = (ds: number): number => (Math.sign(ds) || -1) * Math.max(MIN_PITCH, Math.abs(ds) - PITCH_DROP);

/** What the angled camera does to the DS preset: the FOV's tangent grows by this, the distance shrinks by it. */
export const FOV_SCALE = 1.37;

let current: EnhancedConfig | null = null;

/**
 * The enhanced config every field renderer draws with (module state: a load or reset mounts a new renderer). Null:
 * the DS look.
 */
export function setEnhancedVisuals(config: EnhancedConfig | null): void {
  current = enhancedActive(config) ? { ...config } : null;
}

export function enhancedVisuals(): EnhancedConfig | null {
  return current;
}
