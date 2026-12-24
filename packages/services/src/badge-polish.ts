/**
 * How bright the badges in the trainer card's case are (decomp trainer_case main.c: a polish of 0–199 each, five levels):
 * rubbing one with the stylus raises it, every day takes 10 off. A badge starts at 140, as it comes.
 */
import type { Id } from '@opensinnoh/core';
import { newGameRecord, type GameState, type Registries } from '@opensinnoh/contracts';

export const BADGE_POLISH = { start: 140, max: 199, day: 10 } as const;
/** BADGE_POLISH_THRESHOLD_*: the polish each level after the first starts at (filthy, dirty, as it comes, two sparkles, four). */
const LEVELS = [100, 140, 170, 190];
/** sPolishThresholds: the strokes a point takes, by level. */
const STROKES = [1, 3, 4, 15, 15];

export const polishOf = (state: GameState, badge: Id): number => state.badgePolish?.[badge] ?? BADGE_POLISH.start;
/** 0 filthy, 1 dirty, 2 as it comes, 3 two sparkles, 4 four sparkles. */
export const polishLevel = (polish: number): number => LEVELS.filter((from) => polish >= from).length;

/** TrainerCase_PolishBadge: `strokes` so far towards the next point; returns what is left of them. */
export function polishBadge(state: GameState, badge: Id, strokes: number): number {
  const polish = polishOf(state, badge);
  if (polish >= BADGE_POLISH.max) return strokes;
  if (strokes < STROKES[polishLevel(polish)]!) return strokes;
  (state.badgePolish ??= {})[badge] = polish + 1;
  return 0;
}

/** The days that passed dull the badges got. HeartGold's case has no polish. */
export function tarnishBadges(registries: Registries, state: GameState, days: number): void {
  if (newGameRecord(registries).badges) return;
  for (const badge of state.badges) (state.badgePolish ??= {})[badge] = Math.max(0, polishOf(state, badge) - BADGE_POLISH.day * days);
}
