/** Every language's table at once, for tests (the app loads the one it speaks: index.ts). */
import { orEnglish, type Partly } from '@opensinnoh/core';
import { DE } from './de.ts';
import { EN } from './en.ts';
import { ES } from './es.ts';
import { FR } from './fr.ts';
import { useStrings, type Language, type Strings } from './index.ts';
import { IT } from './it.ts';
import { JA } from './ja.ts';
import { KO } from './ko.ts';

/** What each language's file has, complete or not. */
export const WRITTEN: Readonly<Record<Language, Partly<Strings>>> = { en: EN, de: DE, fr: FR, es: ES, it: IT, ja: JA, ko: KO };

const TABLES = Object.fromEntries(Object.entries(WRITTEN).map(([language, words]) => [language, orEnglish(EN, words)])) as Record<Language, Strings>;

/** A table by language, as the app shows it. */
export const strings = (language: Language): Strings => TABLES[language];

/** `loadLanguage` without the wait. */
export const setLanguage = (language: Language): void => useStrings(language, TABLES[language]);
