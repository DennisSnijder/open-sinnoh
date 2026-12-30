/**
 * What OpenSinnoh wrote for Johto, in the language of the player's HeartGold or SoulSilver ROM (`GameTables.language`;
 * docs/decisions.md): `texts` are the `johto` pack's, which is English itself; `steps` are the start menu's, with the names
 * that ROM gives. The steps stand among Platinum's words, so they are for a Platinum of the same language: beside
 * another one Platinum's own table (own-words/) stays, with the English names. A language without a file here has the
 * pack's English and that table.
 */
import { GERMAN, ITALIAN, SPANISH } from '@opensinnoh/core';
import type { OwnWords } from '../own-words/index.ts';
import { DE } from './de.ts';
import { ES } from './es.ts';
import { IT } from './it.ts';

export interface JohtoWords {
  steps: Readonly<Pick<OwnWords, Extract<keyof OwnWords, `OpenSinnoh_Objective_Johto_${string}`>>>;
  texts: Readonly<Record<string, string>>;
}

export const JOHTO_WORDS: Readonly<Record<number, JohtoWords>> = { [GERMAN]: DE, [SPANISH]: ES, [ITALIAN]: IT };
