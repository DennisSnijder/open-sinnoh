/**
 * The encounter cut-ins over the field at a battle's start: which one a battle gets (decomp enc_effects.c
 * EncEffects_GetEffectPair and its table, encounter_effect.c CutInEffects_ForBattle) and when its parts begin and end
 * (encounter_effect_core.c), a tick a DS frame. The app draws them (packages/app/src/battle/cut-ins.ts).
 */
import type { EncounterCutIn } from '@opensinnoh/contracts';

/** What the choice reads. Classes, species and terrains by their decomp names. */
export interface CutInInput {
  /** The first enemy trainer's class; null in a wild battle. */
  trainerClass: string | null;
  /** The first wild Pokémon; null in a trainer battle. */
  species: string | null;
  terrain: string | null;
  doubles: boolean;
  frontier: boolean;
  /** The foe's first Pokémon has a higher level than the player's. */
  higher: boolean;
  /** The pack has the cut-ins' art (`ui2d/cut_in/*`); without it a battle gets a wild one, which needs none. */
  art: boolean;
}

/** EncounterEffect_FlashTask: an init frame; per flash an init frame, 0 → 16 in 4, an init frame, 16 → 0 in 4; a last frame. */
const FLASH = [0, 0, 5, 10, 16, 16, 16, 11, 6, 0];
const flashes = (n: number): number[] => [0, ...Array.from({ length: n }, () => FLASH).flat(), 0].map((v) => v / 16);
/** The opening flash by tick (0–1): two for most cut-ins, one for the ones that end in white. */
export const CUT_IN_FLASH = { two: flashes(2), one: flashes(1) } as const;
const F1 = CUT_IN_FLASH.one.length;
const F2 = CUT_IN_FLASH.two.length;

/**
 * Each cut-in's parts by the tick they begin at, and its length (`ticks`): its last tick is one colour, black or white. An interpolation
 * over `n` steps set up at tick `t` shows its step 0 at `t + 1` and its last at `t + 1 + n`. `art`: the first tick that
 * draws pictures (`ui2d/cut_in/*`).
 */
export const CUT_INS = {
  /** The screen cut into bands that slide apart. */
  grass: { slice: F2, ticks: 36 },
  /** The screen in waves, then black down each third. */
  water: { shake: 11, fade: 25, ticks: 36 },
  /** A circle closing. */
  cave: { circle: F2, ticks: 36 },
  /** A ball grows, spinning, and splits with the screen. */
  'trainer-grass-lower': { art: F2, slice: F2 + 12, ticks: 43 },
  /** Two balls cross; the screen leaves to two corners. */
  'trainer-grass-higher': { art: F2, split: F2 + 10, ticks: 43 },
  /** The screen in waves; a ball appears, then shrinks into black. */
  'trainer-water-lower': { shake: 12, art: F2, close: F2 + 10, ticks: 43 },
  /** The screen in waves; three balls each pull a column of black up. */
  'trainer-water-higher': { shake: 14, art: F2, columns: [28, 33, 36], ticks: 44 },
  /** A ball falls toward the view, then black from the top. */
  'trainer-cave-lower': { art: F2, circle: F2 + 14, ticks: 46 },
  /** Three balls fall, then blocks of black pile up. */
  'trainer-cave-higher': { art: F2, balls: [22, 23, 26], blocks: 33, ticks: 83 },
  /** A banner opens over the field, the VS lands on it, the Leader's shadow comes in; in a white flash it gets its colours and name. */
  leader: { art: F1, banner: F1, vs: 31, mugshot: 47, colour: 64, fade: 100, ticks: 117 },
  /** The player's and the foe's shadows meet at the VS; in a white flash they get their colours, tremble, and fly apart. */
  league: { art: F1, faces: F1 + 1, burst: 16, vs: 17, colour: 50, tremble: 71, apart: 105, ticks: 116 },
  'league-cynthia': { art: F1, faces: F1 + 1, burst: 16, vs: 17, colour: 50, tremble: 71, apart: 82, ticks: 93 },
  /** Four balls leave the centre and black opens from the two axes. */
  double: { art: F2, wedges: F2 + 6, ticks: 38 },
  /** Six balls fly in, shrinking to one spot; then as `double`. */
  'galactic-grunt': { art: 26, balls: [26, 30, 35, 38, 42, 46], wedges: 55, ticks: 70 },
  /** Team Galactic's emblem comes up and breaks into blocks under eight rays of black. */
  'galactic-boss': { art: F2, rays: 54, ticks: 73 },
  /** A ball comes up, then shrinks as a circle closes on it. */
  frontier: { art: F2, close: F2 + 14, ticks: 44 },
  /** The camera jumps around the field, over-exposed, into white. */
  mythical: { cuts: F1, fade: 70, ticks: 83 },
  /** The view widens, then rushes in, over-exposed, into white. */
  legendary: { widen: F1, rush: 59, fade: 69, ticks: 132 },
} as const;

type Local = 'grass' | 'water' | 'cave';
const LOCAL: Record<string, Local> = { TERRAIN_WATER: 'water', TERRAIN_CAVE: 'cave' };

/** CutInEffects_ForBattle: by the terrain, trainer or wild, and the higher level. */
function localCutIn(c: CutInInput): EncounterCutIn {
  const place = LOCAL[c.terrain ?? ''] ?? 'grass';
  const level = c.higher ? 'higher' : 'lower';
  return c.trainerClass && c.art ? `trainer-${place}-${level}` : `${place}-${level}`;
}

/** EncEffects_TrainerClassEffect: the classes with a cut-in of their own. The rival has none. */
const CLASSES: Record<string, EncounterCutIn> = Object.fromEntries([
  ...(['roark', 'gardenia', 'wake', 'maylene', 'fantina', 'candice', 'byron', 'volkner'] as const).map((n) => [`TRAINER_CLASS_LEADER_${n.toUpperCase()}`, `leader-${n}`]),
  ...(['aaron', 'bertha', 'flint', 'lucian'] as const).map((n) => [`TRAINER_CLASS_ELITE_FOUR_${n.toUpperCase()}`, `league-${n}`]),
  ['TRAINER_CLASS_CHAMPION_CYNTHIA', 'league-cynthia'],
]);
const GALACTIC: Record<string, EncounterCutIn> = {
  TRAINER_CLASS_GALACTIC_GRUNT_MALE: 'galactic-grunt',
  TRAINER_CLASS_GALACTIC_GRUNT_FEMALE: 'galactic-grunt',
  TRAINER_CLASS_COMMANDER_MARS: 'galactic-boss',
  TRAINER_CLASS_COMMANDER_JUPITER: 'galactic-boss',
  TRAINER_CLASS_COMMANDER_SATURN: 'galactic-boss',
  TRAINER_CLASS_GALACTIC_BOSS: 'galactic-boss',
};
const FRONTIER_BRAINS = ['TOWER_TYCOON', 'HALL_MATRON', 'FACTORY_HEAD', 'ARCADE_STAR', 'CASTLE_VALET'].map((n) => `TRAINER_CLASS_${n}`);

/**
 * EncEffects_WildPokemonEffect: the rare Pokémon's; `null` has the place's even in doubles (Mesprit, Cresselia, the
 * three birds). There is no Pal Park, whose exceptions are left out.
 */
const SPECIES: Record<string, EncounterCutIn | null> = Object.fromEntries([
  ...['SHAYMIN', 'GIRATINA', 'REGIROCK', 'REGICE', 'REGISTEEL', 'REGIGIGAS', 'HEATRAN', 'DARKRAI', 'ROTOM'].map((n) => [`SPECIES_${n}`, 'mythical']),
  ...['DIALGA', 'PALKIA', 'UXIE', 'AZELF', 'ARCEUS'].map((n) => [`SPECIES_${n}`, 'legendary']),
  ...['MESPRIT', 'CRESSELIA', 'MOLTRES', 'ARTICUNO', 'ZAPDOS'].map((n) => [`SPECIES_${n}`, null]),
]);

/** EncEffects_CutInEffect. */
export function chooseCutIn(c: CutInInput): EncounterCutIn {
  if (!c.art) return localCutIn(c);
  if (c.trainerClass) {
    if (c.frontier) return c.doubles && !FRONTIER_BRAINS.includes(c.trainerClass) ? 'double' : 'frontier';
    return GALACTIC[c.trainerClass] ?? (c.doubles ? 'double' : (CLASSES[c.trainerClass] ?? localCutIn(c)));
  }
  const rare = c.species ? SPECIES[c.species] : undefined;
  if (rare !== undefined) return rare ?? localCutIn(c);
  return c.doubles ? 'double' : localCutIn(c);
}

/** A wild cut-in's timing does not depend on the level, a Leader's or an Elite Four member's not on who it is. */
export type CutInKind = keyof typeof CUT_INS;

/** The row of `CUT_INS` of a cut-in. */
export function cutInKind(cutIn: EncounterCutIn): CutInKind {
  if (cutIn in CUT_INS) return cutIn as CutInKind;
  return cutIn.slice(0, cutIn.indexOf('-')) as CutInKind;
}

/** LinearInterpolationTaskS32 and FX32: the value at step `k` (held at the ends). */
export const linear = (k: number, from: number, to: number, n: number): number => from + ((to - from) * Math.max(0, Math.min(k, n))) / n;

/** QuadraticInterpolationTaskFX32: the same, starting at `rate` a step. */
export function quadratic(k: number, from: number, to: number, rate: number, n: number): number {
  const s = Math.max(0, Math.min(k, n));
  return from + rate * s + (((to - from - rate * n) * s * s) / (n * n));
}

export const cutInTicks = (cutIn: EncounterCutIn): number => CUT_INS[cutInKind(cutIn)].ticks;
