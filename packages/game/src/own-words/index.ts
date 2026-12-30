/** Our own words in the game's screens by the game's language (NewGame `language`). */
import { ENGLISH, FRENCH, GERMAN, ITALIAN, JAPANESE, KOREAN, orEnglish, SPANISH, type Partly } from '@opensinnoh/core';
import { DE } from './de.ts';
import { EN, type OwnWords } from './en.ts';
import { ES } from './es.ts';
import { FR } from './fr.ts';
import { IT } from './it.ts';
import { KO } from './ko.ts';

export type { OwnWords };

/** What each language's file has, complete or not; Japanese has no file yet. */
export const WRITTEN = { en: EN, de: DE, fr: FR, es: ES, it: IT, ja: {}, ko: KO } satisfies Record<string, Partly<OwnWords>>;

export const OWN_WORDS: Readonly<Record<number, OwnWords>> = {
  [ENGLISH]: EN,
  [GERMAN]: DE,
  [FRENCH]: orEnglish(EN, FR),
  [SPANISH]: orEnglish(EN, ES),
  [ITALIAN]: orEnglish(EN, IT),
  [JAPANESE]: orEnglish(EN, WRITTEN.ja),
  [KOREAN]: orEnglish(EN, KO),
};
