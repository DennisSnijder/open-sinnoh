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
 * Each cut-in's parts by the tick they begin at, and its length (`ticks`): its last tick is all black. An interpolation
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

/** EncEffects_CutInEffect. */
export function chooseCutIn(c: CutInInput): EncounterCutIn {
  const own = c.art && c.trainerClass ? CLASSES[c.trainerClass] : undefined;
  if (own && !c.doubles && !c.frontier) return own;
  return localCutIn(c);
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
