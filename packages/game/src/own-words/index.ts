/** Our own words in the game's screens by the game's language (NewGame `language`). */
import { ENGLISH, FRENCH, GERMAN, ITALIAN, JAPANESE, KOREAN, orEnglish, SPANISH, type Partly } from '@opensinnoh/core';
import { DE } from './de.ts';
import { EN, type OwnWords } from './en.ts';
import { ES } from './es.ts';
import { FR } from './fr.ts';
import { IT } from './it.ts';
import { JA } from './ja.ts';

export type { OwnWords };

/** What each language's file has, complete or not; Korean has no file yet. */
export const WRITTEN = { en: EN, de: DE, fr: FR, es: ES, it: IT, ja: JA, ko: {} } satisfies Record<string, Partly<OwnWords>>;

export const OWN_WORDS: Readonly<Record<number, OwnWords>> = {
  [ENGLISH]: EN,
  [GERMAN]: DE,
  [FRENCH]: orEnglish(EN, FR),
  [SPANISH]: orEnglish(EN, ES),
  [ITALIAN]: orEnglish(EN, IT),
  [JAPANESE]: JA,
  [KOREAN]: orEnglish(EN, WRITTEN.ko),
};
